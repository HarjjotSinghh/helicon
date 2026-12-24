import { createHmac, randomBytes } from "node:crypto";

/**
 * MCP servers as Muse Code has them configured: reading `muse mcp list --json`, turning one on or off,
 * and adding, changing or removing one in the settings file Muse reads.
 *
 * Nothing secret leaves this module. Muse redacts environment and header values itself but not a server's
 * arguments and address, and keys are often passed there, so those are masked here.
 */

export type McpSource = "user" | "project";
export type McpAuth = "none" | "logged-out" | "logged-in";

/** One argument as the browser may see it. A masked one is named by its position, so it can be kept without being shown. */
export interface McpArg {
  text: string;
  masked: boolean;
}

export interface McpServer {
  name: string;
  enabled: boolean;
  /** Muse refuses to start a thread when a required server fails. */
  required: boolean;
  transport: "stdio" | "http";
  command: string | null;
  args: McpArg[];
  url: string | null;
  /** Something in the address was masked, so it cannot be edited as it stands. */
  urlMasked: boolean;
  /** Names only: the values stay where Muse keeps them. */
  env: string[];
  headers: string[];
  source: McpSource;
  auth: McpAuth;
  /** Changes with the command, arguments and address, so a form sends back which ones its kept values belong to. */
  revision: string;
}

/** A row with the file it came from, which only the server needs. */
export interface McpRow extends McpServer {
  /** The project's `.mcp.json`; null for the user's own settings. */
  file: string | null;
}

export const MASK = "\u2022\u2022\u2022\u2022\u2022\u2022";

const REVISION_KEY = randomBytes(32);

/** Stands for a server's command, arguments and address, and anything else that tells it from another, without giving them away. */
export function revisionOf(command: string | null, args: string[], url: string | null, ...more: unknown[]): string {
  return createHmac("sha256", REVISION_KEY).update(JSON.stringify([command, args, url, ...more])).digest("hex").slice(0, 32);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

const SECRET_WORDS = "(?:api[-_]?key|key|token|secret|password|passwd|pwd|auth|authorization|bearer|credentials?|pat|dsn)";
const SECRET_NAME = new RegExp(`(?:^|[-_.])${SECRET_WORDS}$`, "i");
/** A bare `${NAME}` points at a secret without being one. */
const REFERENCE = /^(?:(?:Bearer|Basic|Token) )?\$\{(?:env:)?[A-Za-z_][A-Za-z0-9_]*\}$/;
/** Prefixes the common services give their keys, and JSON web tokens. */
const KNOWN_KEY = /^(?:sk|pk|rk|ghp|gho|ghs|ghu|github_pat|glpat|xox[abpsr]|ctx7sk|figd|lin_api|napi|npm|pypi|hf|AKIA|AIza|ya29|eyJ)[-_A-Za-z0-9.]{12,}$/;
/** Long, one word, and mixing letters with digits the way a key does and a package name does not. */
const LOOKS_RANDOM = /^(?=.*[A-Za-z])(?:(?=(?:.*[0-9]){4})|(?=.*[0-9])(?=.*[a-z])(?=.*[A-Z]))[A-Za-z0-9_+=-]{24,}$/;

function looksSecret(value: string): boolean {
  return KNOWN_KEY.test(value) || LOOKS_RANDOM.test(value);
}

const isSecretName = (name: string) => SECRET_NAME.test(name.replace(/([a-z0-9])([A-Z])/g, "$1-$2"));
const isReference = (value: string) => REFERENCE.test(value) || REFERENCE.test(decode(value));

/** Scheme, host with any sign-in before it, path, query and fragment, each exactly as written. */
const ADDRESS = /^(\s*([a-z][a-z0-9+.-]+):([\\/]*))([^\\/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/is;

/** An address with any password, secret query value or key-like path part masked. The rest stays as it was written. */
export function maskUrl(raw: string): { text: string; masked: boolean } {
  const [, start = "", scheme = "", slashes = "", authority = "", path = "", query = "", fragment = ""] = ADDRESS.exec(raw) ?? [];
  if (!start) {
    return looksSecret(raw) ? { text: MASK, masked: true } : { text: raw, masked: false };
  }
  const part = (value: string) => (value && !isReference(value) && (looksSecret(value) || looksSecret(decode(value))) ? MASK : value);
  const pairs = (list: string) =>
    list.replace(/([^?#&=]+)(?:(=)([^&]*))?/g, (_, name: string, equals = "", value = "") =>
      equals ? `${name}=${value && isSecretName(decode(name)) && !isReference(value) ? MASK : part(value)}` : part(name),
    );
  const at = slashes || /^(?:https?|wss?|ftp)$/i.test(scheme) ? authority.lastIndexOf("@") : -1;
  if (at < 0 && slashes && path.includes("@") && !URL.canParse(raw.replace(/\$\{[^}]*\}/g, "x"))) {
    // A password with a slash in it, say: where it ends is a guess, so nothing after the scheme is shown.
    return { text: `${start}${MASK}`, masked: true };
  }
  const signIn = authority.slice(0, Math.max(at, 0));
  const host = authority.slice(Math.max(at, 0));
  const text = `${start}${signIn && !isReference(signIn) ? MASK : signIn}${host}${path.replace(/[^\\/]+/g, part)}${pairs(query)}${pairs(fragment)}`;
  return { text, masked: text !== raw };
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Text a program is given, with what follows a secret's name masked, also when one setting holds another. */
function maskSetting(text: string, depth = 0): string {
  if (/^[^=]+=*$/.test(text) && looksSecret(text)) {
    return MASK;
  }
  // `Authorization: Bearer x` carries its secret after the name, but `https://...` is an address.
  const header = /^((?:-H)?([A-Za-z][A-Za-z0-9-]*):\s*)(?!\/\/)(.+)$/.exec(text);
  const setting = header ?? /^((-{0,2}[A-Za-z][A-Za-z0-9_.-]*)=)(.*)$/s.exec(text);
  if (setting) {
    const [, start = "", name = "", value = ""] = setting;
    if (!value || REFERENCE.test(value)) {
      return text;
    }
    return `${start}${isSecretName(name) || looksSecret(value) || depth > 3 ? MASK : maskSetting(value, depth + 1)}`;
  }
  // An address is masked whole first: a quote or space in its password would split it into words that look harmless.
  const shown = /^\s*[a-z][a-z0-9+.-]*:\/\//i.test(text) || !/[\s"'`]/.test(text) ? maskUrl(text).text : text;
  // A whole command or a piece of JSON is read as text. Its words have no spaces or quotes, so this goes one level deep.
  return /[\s"'`]/.test(shown) ? maskText(shown) : shown;
}

/** A server's arguments with keys, tokens and passwords masked. */
export function maskArgs(args: string[]): McpArg[] {
  let nextIsSecret = false;
  return args.map((arg) => {
    const secret = nextIsSecret && !arg.startsWith("--");
    nextIsSecret = !secret && /^-[^=:\s]*$/.test(arg) && isSecretName(arg.replace(/^-+/, ""));
    const text = !secret ? maskSetting(arg) : REFERENCE.test(arg) ? arg : MASK;
    return { text, masked: text !== arg };
  });
}

/** The value after a secret's name: an optional scheme, then a quoted string or everything up to a space. */
const SECRET_VALUE = `((?:(?:Bearer|Basic|Token|Digest|ApiKey)\\s+)?)("(?:[^"\\\\]|\\\\.)*"|'(?:[^'\\\\]|\\\\.)*'|\\S+)`;
/** `--password x`, `"--password", "x"`, `password=x` and `X-Api-Key: x`, but not an error code like `invalid_token: ...`. */
const NAMED_SECRET = new RegExp(
  `(?<![A-Za-z0-9_.?&-])(?!(?:invalid|missing|expired|unsupported)[-_])` +
    `((?:--?(?:[A-Za-z0-9]+[-_.]+)*${SECRET_WORDS}(?:["'\`]?\\s*[=:,]\\s*|["'\`]?\\s+(?![-<[]))` +
    `|[-_.]*(?:[A-Za-z0-9]+[-_.]+)*${SECRET_WORDS}["'\`]?\\s*[=:]\\s*))${SECRET_VALUE}`,
  "gi",
);
/** The same in the query of an address, where the value ends at the next `&`. */
const QUERY_SECRET = new RegExp(`([?&](?:[A-Za-z0-9]+[-_.]+)*${SECRET_WORDS}=)([^&#\\s"'\`<>]+)`, "gi");
/** The sign-in before an address's host, whose password may hold quotes. A quote that ends a piece of JSON is not one. */
const SIGN_IN = /(?<=:\/\/)([^\s\\/?#:@"'`<>()]*:(?:[^\s\\/?#"'`]|["'`](?![,:\]}]))*)@/g;
/** `Bearer x` on its own, but not `Bearer token` or the `Bearer error="..."` a server answers with. */
const BEARER = /\b(Bearer\s+)(?!token\b|auth|scheme\b|[a-z_]+=")([^\s"'`<>]+)/gi;

function maskValue(value: string): string {
  const quote = /^(["']).*\1$/s.exec(value)?.[1] ?? "";
  if (quote) {
    return REFERENCE.test(value.slice(1, -1)) ? value : `${quote}${MASK}${quote}`;
  }
  const [, body = "", end = ""] = /^(.*?)([.,;:!?"'`)\]}]*)$/s.exec(value) ?? [];
  return !body || REFERENCE.test(body) || REFERENCE.test(`${body}}`) ? value : `${MASK}${end}`;
}

/** Something Muse wrote about a server, with any key in it masked. */
export function maskText(text: string): string {
  return text
    .replace(SIGN_IN, (whole, signIn: string) => (isReference(signIn) ? whole : `${MASK}@`))
    .replace(QUERY_SECRET, (whole, name: string, value: string) => (isReference(value) ? whole : `${name}${MASK}`))
    .replace(NAMED_SECRET, (_, name: string, scheme: string, value: string) => `${name}${scheme}${maskValue(value)}`)
    .replace(BEARER, (_, scheme: string, value: string) => `${scheme}${maskValue(value)}`)
    .replace(/[^\s"'`<>()]+/g, (word) => {
      const [, body = "", end = ""] = /^(.*?)([.,;:!?]*)$/s.exec(word) ?? [];
      return `${maskSetting(body)}${end}`;
    });
}

/** What Muse prints for the address of a server that is turned off. */
const HIDDEN_URL = "[REDACTED_URL]";

/** How a server is reached, from its settings entry or Muse's own row for it, with secrets masked. */
export function launchOf(entry: Record<string, unknown>): Pick<McpServer, "transport" | "command" | "args" | "url" | "urlMasked" | "revision"> {
  const command = typeof entry["command"] === "string" ? entry["command"] : null;
  const args = strings(entry["args"]);
  const address = typeof entry["url"] === "string" ? entry["url"] : null;
  const url = address === null ? null : address === HIDDEN_URL ? { text: MASK, masked: true } : maskUrl(address);
  return {
    transport: url ? "http" : "stdio",
    command,
    args: maskArgs(args),
    url: url?.text ?? null,
    urlMasked: url?.masked ?? false,
    revision: revisionOf(command, args, address),
  };
}

/** The servers in `muse mcp list --json`, or null when the output is not that. */
export function parseMcpList(stdout: string): McpRow[] | null {
  const start = stdout.indexOf("{");
  if (start < 0) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout.slice(start, stdout.lastIndexOf("}") + 1));
  } catch {
    return null;
  }
  const rows = asRecord(parsed)?.["servers"];
  if (!Array.isArray(rows)) {
    return null;
  }
  const servers: McpRow[] = [];
  for (const entry of rows) {
    const row = asRecord(entry);
    const name = row?.["name"];
    if (!row || typeof name !== "string" || !name) {
      continue;
    }
    const source = typeof row["source"] === "string" ? row["source"] : "user";
    const auth = row["auth"];
    servers.push({
      name,
      enabled: row["enabled"] !== false,
      required: row["required"] === true,
      ...launchOf(row),
      env: Object.keys(asRecord(row["env"]) ?? {}),
      headers: Object.keys(asRecord(row["headers"]) ?? {}),
      source: source === "user" ? "user" : "project",
      auth: auth === "logged-in" || auth === "logged-out" ? auth : "none",
      file: source === "user" ? null : source,
    });
  }
  return servers;
}

/** Why Muse could not read its MCP settings, from the `{"error": ...}` it prints then. */
export function mcpListError(stdout: string): string | null {
  try {
    const error = asRecord(asRecord(JSON.parse(stdout.slice(stdout.indexOf("{"))))?.["error"]);
    if (!error) {
      return null;
    }
    const file = typeof error["source"] === "string" ? error["source"] : "its settings file";
    const failure = typeof error["failure"] === "string" ? error["failure"].replace(/_/g, " ") : "a problem";
    return `Muse could not read ${file}: ${failure}.`;
  } catch {
    return null;
  }
}

/** What the browser sends for one value: the text typed, or the position or name of a saved one to keep. */
export type McpValue = { value: string } | { keep: true };

export interface McpServerInput {
  name: string;
  transport: "stdio" | "http";
  command: string;
  args: ({ value: string } | { keep: number })[];
  url: { value: string } | { keep: true };
  /** Environment variables for a command, headers for an address. */
  values: { name: string; value: McpValue }[];
}

export class McpInputError extends Error {}

const NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

/** Checks a request body, in words that can be shown next to the form. */
export function parseMcpInput(body: Record<string, unknown>): McpServerInput {
  const name = typeof body["name"] === "string" ? body["name"].trim() : "";
  if (!NAME.test(name)) {
    throw new McpInputError("Give the server a name of up to 64 letters, digits, spaces, dots, dashes or underscores.");
  }
  const transport = body["transport"];
  if (transport !== "stdio" && transport !== "http") {
    throw new McpInputError("transport must be stdio or http.");
  }
  const command = typeof body["command"] === "string" ? body["command"].trim() : "";
  if (transport === "stdio" && !command) {
    throw new McpInputError("Enter the command that starts the server.");
  }
  const rawUrl = body["url"];
  let url: McpServerInput["url"] = { value: "" };
  if (transport === "http") {
    if (asRecord(rawUrl)?.["keep"] === true) {
      url = { keep: true };
    } else {
      const text = typeof rawUrl === "string" ? rawUrl.trim() : "";
      if (!/^https?:\/\/[^/\s]+/i.test(text) || !URL.canParse(text)) {
        throw new McpInputError("Enter an address starting with https:// or http://.");
      }
      url = { value: text };
    }
  }
  const args = (Array.isArray(body["args"]) ? body["args"] : []).map((entry): McpServerInput["args"][number] => {
    if (typeof entry === "string") {
      return { value: entry };
    }
    const keep = asRecord(entry)?.["keep"];
    if (typeof keep === "number" && Number.isInteger(keep) && keep >= 0) {
      return { keep };
    }
    throw new McpInputError("Each argument must be text.");
  });
  const seen = new Set<string>();
  const values = (Array.isArray(body["values"]) ? body["values"] : []).map((entry): McpServerInput["values"][number] => {
    const record = asRecord(entry);
    const key = typeof record?.["name"] === "string" ? record["name"].trim() : "";
    if (!(transport === "stdio" ? ENV_NAME : HEADER_NAME).test(key)) {
      throw new McpInputError(transport === "stdio" ? `"${key}" is not a valid variable name.` : `"${key}" is not a valid header name.`);
    }
    const folded = transport === "stdio" ? key : key.toLowerCase();
    if (seen.has(folded)) {
      throw new McpInputError(`${key} is there twice.`);
    }
    seen.add(folded);
    const value = record?.["value"];
    if (asRecord(value)?.["keep"] === true) {
      return { name: key, value: { keep: true } };
    }
    if (typeof value !== "string") {
      throw new McpInputError(`Enter a value for ${key}.`);
    }
    return { name: key, value: { value } };
  });
  return { name, transport, command, args: transport === "stdio" ? args : [], url, values };
}

/** Where an address leads, whatever its path. */
function site(url: unknown): string {
  const text = String(url);
  return URL.canParse(text) ? new URL(text).origin : text;
}

/** The settings entry for a server, taking kept values from the one it replaces or was copied from. */
export function serverEntry(input: McpServerInput, previous: Record<string, unknown> | null): Record<string, unknown> {
  const missing = (what: string): never => {
    throw new McpInputError(`The saved value for ${what} is gone. Enter it again.`);
  };
  // Settings Helicon does not show (timeouts, allowed tools, the working folder) are kept as they were.
  const { command: _command, args: _args, env: _env, url: _url, headers: _headers, http_headers: _http, type: _type, ...rest } = previous ?? {};
  if (input.transport === "stdio") {
    const oldArgs = strings(previous?.["args"]);
    const oldEnv = asRecord(previous?.["env"]) ?? {};
    const env = Object.fromEntries(
      input.values.map(({ name, value }) => [name, "keep" in value ? (oldEnv[name] ?? missing(name)) : value.value]),
    );
    return {
      type: "stdio",
      command: input.command,
      args: input.args.map((arg, index) => ("keep" in arg ? (oldArgs[arg.keep] ?? missing(`argument ${index + 1}`)) : arg.value)),
      ...(input.values.length ? { env } : {}),
      ...rest,
    };
  }
  const oldHeaders = asRecord(previous?.["headers"]) ?? {};
  const oldHeader = (name: string) => Object.entries(oldHeaders).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
  const headers = Object.fromEntries(
    input.values.map(({ name, value }) => [name, "keep" in value ? (oldHeader(name) ?? missing(name)) : value.value]),
  );
  const url = "keep" in input.url ? (typeof previous?.["url"] === "string" ? previous["url"] : missing("the address")) : input.url.value;
  const kept = input.values.filter(({ value }) => "keep" in value).map(({ name }) => name);
  if (kept.length && site(url) !== site(previous?.["url"])) {
    // These are often keys. Whoever answers at the new address must not get one nobody chose to send there.
    throw new McpInputError(`This address is on a different site. Enter the value for ${kept.join(", ")} again to send it there.`);
  }
  return { type: "streamable-http", url, ...(input.values.length ? { headers } : {}), ...rest };
}

/** The settings file as an object. A file Muse has yet to write starts empty; one it cannot read is left alone. */
function parseSettings(text: string | null): Record<string, unknown> {
  if (text === null || !text.trim()) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new McpInputError("The settings file is not valid JSON, so Helicon left it as it is.");
  }
  const record = asRecord(parsed);
  if (!record || ("mcpServers" in record && !asRecord(record["mcpServers"]))) {
    throw new McpInputError("The settings file is not in a form Helicon understands, so it was left as it is.");
  }
  return record;
}

/** One server's entry as the file has it, secrets included. */
export function readServerEntry(text: string | null, name: string): Record<string, unknown> | null {
  const servers = asRecord(parseSettings(text)["mcpServers"]) ?? {};
  return Object.hasOwn(servers, name) ? asRecord(servers[name]) : null;
}

/**
 * The settings text with one server's entry replaced, or taken out when `next` is null. Everything else in the file
 * keeps its value and order. A user settings file needs `schema_version`, without which Muse will not start.
 */
export function withServerEntry(
  text: string | null,
  name: string,
  next: Record<string, unknown> | null,
  source: McpSource,
): string {
  const settings = parseSettings(text);
  if (source === "user" && !("schema_version" in settings)) {
    settings["schema_version"] = 1;
  }
  const servers = { ...(asRecord(settings["mcpServers"]) ?? {}) };
  if (next) {
    // Defined rather than assigned, so a server called `__proto__` is only ever a name.
    Object.defineProperty(servers, name, { value: next, enumerable: true, configurable: true, writable: true });
  } else {
    delete servers[name];
  }
  settings["mcpServers"] = servers;
  const indent = /\n([ \t]+)"/.exec(text ?? "")?.[1] ?? 2;
  return `${JSON.stringify(settings, null, indent)}\n`;
}

/** The settings text with one server on or off. On is Muse's default, so turning one on takes the field out. */
export function withServerEnabled(text: string | null, name: string, enabled: boolean, source: McpSource): string | null {
  const entry = readServerEntry(text, name);
  if (!entry) {
    return null;
  }
  const { enabled: _enabled, ...rest } = entry;
  return withServerEntry(text, name, enabled ? rest : { ...rest, enabled: false }, source);
}
