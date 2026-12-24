/**
 * MCP servers as Muse Code has them configured: reading `muse mcp list --json`, turning one on or off,
 * and adding, changing or removing one in the settings file Muse reads.
 *
 * Nothing secret leaves this module. Muse redacts environment and header values itself but prints a server's
 * arguments and address as they are, and keys are often passed there, so those are masked here.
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
}

/** A row with the file it came from, which only the server needs. */
export interface McpRow extends McpServer {
  /** The project's `.mcp.json`; null for the user's own settings. */
  file: string | null;
}

export const MASK = "\u2022\u2022\u2022\u2022\u2022\u2022";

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

/** An address with any password, secret query value or key-like path part masked. */
export function maskUrl(raw: string): { text: string; masked: boolean } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return looksSecret(raw) ? { text: MASK, masked: true } : { text: raw, masked: false };
  }
  let masked = false;
  let text = raw;
  const hide = (value: string) => {
    if (value && !REFERENCE.test(value) && !REFERENCE.test(decode(value))) {
      text = text.split(value).join(MASK);
      masked = true;
    }
  };
  if (url.password || url.username) {
    const userinfo = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)@/i.exec(raw)?.[1];
    hide(userinfo ?? "");
  }
  const query = raw.split("#")[0]!.split("?").slice(1).join("?");
  for (const pair of query.split("&")) {
    const at = pair.indexOf("=");
    if (at > 0 && (SECRET_NAME.test(decode(pair.slice(0, at))) || looksSecret(decode(pair.slice(at + 1))))) {
      hide(pair.slice(at + 1));
    }
  }
  for (const part of url.pathname.split("/")) {
    if (looksSecret(part)) {
      hide(part);
    }
  }
  return { text, masked };
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** A server's arguments with keys, tokens and passwords masked. */
export function maskArgs(args: string[]): McpArg[] {
  let nextIsSecret = false;
  return args.map((arg) => {
    const secret = nextIsSecret && !arg.startsWith("--");
    nextIsSecret = false;
    if (secret) {
      return REFERENCE.test(arg) ? { text: arg, masked: false } : { text: MASK, masked: true };
    }
    // `--header "Authorization: Bearer x"` and the like carry their secret after the name.
    const header = /^([A-Za-z][A-Za-z0-9-]*):\s*(.+)$/.exec(arg);
    if (header && !/^\/\//.test(header[2]!) && (SECRET_NAME.test(header[1]!) || looksSecret(header[2]!))) {
      return REFERENCE.test(header[2]!) ? { text: arg, masked: false } : { text: `${header[1]}: ${MASK}`, masked: true };
    }
    const flag = /^(-{0,2}[A-Za-z][A-Za-z0-9_.-]*)=(.*)$/s.exec(arg);
    if (flag) {
      if (REFERENCE.test(flag[2]!) || !flag[2]) {
        return { text: arg, masked: false };
      }
      if (SECRET_NAME.test(flag[1]!) || looksSecret(flag[2]!)) {
        return { text: `${flag[1]}=${MASK}`, masked: true };
      }
      const inner = maskUrl(flag[2]!);
      return { text: `${flag[1]}=${inner.text}`, masked: inner.masked };
    }
    if (/^-{1,2}/.test(arg)) {
      nextIsSecret = SECRET_NAME.test(arg.replace(/^-+/, ""));
      return { text: arg, masked: false };
    }
    return maskUrl(arg);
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
    .replace(QUERY_SECRET, (whole, name: string, value: string) => (REFERENCE.test(decode(value)) ? whole : `${name}${MASK}`))
    .replace(NAMED_SECRET, (_, name: string, scheme: string, value: string) => `${name}${scheme}${maskValue(value)}`)
    .replace(BEARER, (_, scheme: string, value: string) => `${scheme}${maskValue(value)}`)
    .replace(/[^\s"'`<>()]+/g, (word) => {
      const [, body = "", end = ""] = /^(.*?)([.,;:!?]*)$/s.exec(word) ?? [];
      return `${maskArgs([body])[0]!.text}${end}`;
    });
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
    const url = typeof row["url"] === "string" ? maskUrl(row["url"]) : null;
    const source = typeof row["source"] === "string" ? row["source"] : "user";
    const auth = row["auth"];
    servers.push({
      name,
      enabled: row["enabled"] !== false,
      required: row["required"] === true,
      transport: url ? "http" : "stdio",
      command: typeof row["command"] === "string" ? row["command"] : null,
      args: maskArgs(strings(row["args"])),
      url: url?.text ?? null,
      urlMasked: url?.masked ?? false,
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
