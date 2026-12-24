import type { AgentMcpServer, McpAgentId, McpArg, McpCheck, McpListing, McpLogin, McpScope, McpServer, McpServerInput } from "../types.js";

/** How long a check stands before opening the page runs another. */
export const MCP_CHECK_FRESH_MS = 10 * 60_000;

/** What is known of one set of MCP servers. The last answer stays up while a newer one is on its way. */
export interface McpScopeState {
  scope: McpScope;
  listing: McpListing | null;
  loading: boolean;
  error: string | null;
  checking: boolean;
  /** Why the last check could not be asked for at all. */
  checkError: string | null;
  found: AgentMcpServer[] | null;
  foundError: string | null;
  /** Settings files of other agents that are there but could not be read. */
  foundFailed: string[];
}

/** The sign-in dialog. `login` is null until Muse has given the address to open. */
export interface McpLoginState {
  scope: McpScope;
  name: string;
  login: McpLogin | null;
  /** A pasted address is being handed over. */
  sending: boolean;
  /** What was wrong with the pasted address. */
  problem: string | null;
}

export function blankMcpScope(scope: McpScope): McpScopeState {
  return { scope, listing: null, loading: false, error: null, checking: false, checkError: null, found: null, foundError: null, foundFailed: [] };
}

export function mcpKey(scope: McpScope): string {
  return `${scope.account ?? ""}\n${scope.cwd}`;
}

/** The busy key for work on one server. */
export function mcpBusyKey(scope: McpScope, name: string): string {
  return `mcp:${mcpKey(scope)}\n${name}`;
}

export const AGENT_NAMES: Record<McpAgentId, string> = {
  claude: "Claude Code",
  codex: "Codex",
  cursor: "Cursor",
  opencode: "OpenCode",
  gemini: "Gemini CLI",
};

/** The command line or address, as shown in a row. */
export function mcpAddress(server: { transport: "stdio" | "http"; command: string | null; args: McpArg[]; url: string | null }): string {
  if (server.transport === "http") {
    return server.url ?? "";
  }
  return [server.command ?? "", ...server.args.map((arg) => (/\s/.test(arg.text) || arg.text === "" ? JSON.stringify(arg.text) : arg.text))].join(" ");
}

/** Rows whose name, address or command holds every word typed. */
export function mcpMatches(server: Parameters<typeof mcpAddress>[0] & { name: string }, query: string): boolean {
  const text = `${server.name} ${mcpAddress(server)}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

export type McpTone = "ready" | "muted" | "warning" | "error";

export interface McpNote {
  tone: McpTone;
  label: string;
  detail: string;
}

/** The dot next to a server: what the last check found out, or null when nothing is known. */
export function mcpNote(server: McpServer, check: McpCheck | null, checking: boolean): McpNote | null {
  if (!server.enabled) {
    return { tone: "muted", label: "Off", detail: "Muse Code does not start this server." };
  }
  const status = check && Object.hasOwn(check.statuses, server.name) ? check.statuses[server.name] : undefined;
  if (!status) {
    return checking ? { tone: "muted", label: "Checking", detail: "Starting this server to see if it works." } : null;
  }
  switch (status.state) {
    case "ready":
      return { tone: "ready", label: "Ready", detail: "This server started in the last check." };
    case "needs-login":
      return { tone: "warning", label: "Needs sign-in", detail: "Sign in before Muse Code can use this server." };
    case "withheld":
      return { tone: "muted", label: "Held back", detail: "Muse Code does not start servers in a folder you have not trusted." };
    case "failed":
      return {
        tone: "error",
        label: server.transport === "http" ? "Can't connect" : "Failed to start",
        detail: status.detail ?? "Muse Code gave no reason.",
      };
  }
}

/** Servers that are on but that Muse cannot use as they are. */
export function mcpAttention(listing: McpListing | null): McpServer[] {
  return (listing?.servers ?? []).filter((server) => {
    const tone = mcpNote(server, listing?.check ?? null, false)?.tone;
    return tone === "warning" || tone === "error";
  });
}

/** Whether opening the list should start a check: never checked, checked long ago, or a server it did not cover. */
export function mcpCheckDue(listing: McpListing, now: number): boolean {
  const on = listing.servers.filter((server) => server.enabled);
  const { check } = listing;
  return on.length > 0 && (!check || now - check.at > MCP_CHECK_FRESH_MS || on.some((server) => !Object.hasOwn(check.statuses, server.name)));
}

/** What the button on a found server does. Muse goes by name, so that is what makes one already there. */
export function foundState(found: AgentMcpServer, servers: McpServer[]): "unsupported" | "added" | "off" | "new" {
  const own = servers.find((server) => server.source === "user" && server.name === found.name);
  if (own) {
    return own.enabled ? "added" : "off";
  }
  return found.supported ? "new" : "unsupported";
}

// ---------------------------------------------------------------- the add and edit form

/** A row of the form. `saved` is a value Helicon keeps without showing: its placeholder, and its place for an argument. */
export interface McpDraftArg {
  id: number;
  text: string;
  saved: { index: number; hint: string } | null;
  /** Empty on purpose, as `''` in a pasted command line, unlike a row nobody has filled in. */
  empty: boolean;
}

export interface McpDraftValue {
  id: number;
  name: string;
  text: string;
  /** The name the saved value goes with; renaming the row lets go of it. */
  saved: string | null;
}

export interface McpDraft {
  name: string;
  transport: "stdio" | "http";
  command: string;
  args: McpDraftArg[];
  url: string;
  /** The hidden address that is kept while `url` stays empty. */
  savedUrl: string | null;
  env: McpDraftValue[];
  headers: McpDraftValue[];
}

let rowId = 0;
const nextId = () => ++rowId;

export const draftArg = (text = ""): McpDraftArg => ({ id: nextId(), text, saved: null, empty: false });
export const draftValue = (name = "", text = ""): McpDraftValue => ({ id: nextId(), name, text, saved: null });

export function emptyMcpDraft(): McpDraft {
  return { name: "", transport: "stdio", command: "", args: [], url: "", savedUrl: null, env: [], headers: [] };
}

// An argument can be empty on purpose, so one that is stays where it is too.
const draftArgs = (args: McpArg[]): McpDraftArg[] =>
  args.map((arg, index) => ({ id: nextId(), text: arg.masked ? "" : arg.text, saved: arg.masked || !arg.text ? { index, hint: arg.text || "Empty" } : null, empty: false }));

/** The form for a server that is there already. Its variables come by name only, so each keeps its value until retyped. */
export function draftOfServer(server: McpServer): McpDraft {
  const kept = (names: string[]): McpDraftValue[] => names.map((name) => ({ id: nextId(), name, text: "", saved: name }));
  return {
    name: server.name,
    transport: server.transport,
    command: server.command ?? "",
    args: draftArgs(server.args),
    url: server.urlMasked ? "" : (server.url ?? ""),
    savedUrl: server.urlMasked ? server.url : null,
    env: kept(server.env),
    headers: kept(server.headers),
  };
}

/** The form for copying another agent's server: hidden values are copied on the server, keys have to be typed. */
export function draftOfFound(found: AgentMcpServer): McpDraft {
  const values = found.values.map((value) => draftValue(value.name, value.text));
  return {
    name: found.name,
    transport: found.transport,
    command: found.command ?? "",
    args: draftArgs(found.args),
    url: found.urlMasked ? "" : (found.url ?? ""),
    savedUrl: found.urlMasked ? found.url : null,
    env: found.transport === "stdio" ? values : [],
    headers: found.transport === "http" ? values : [],
  };
}

/** The start of a Windows path, on its own or after `--flag=`. */
const WINDOWS_PATH = /^(?:[^\s=]*=)?(?:[A-Za-z]:|%[^%]+%|\.{0,2}\\)/;

/** Splits a command line the way a shell would, without expanding anything. Null when a quote is left open. */
export function splitCommandLine(line: string): string[] | null {
  const words: string[] = [];
  let word: string | null = null;
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote) {
      if (c === quote) {
        quote = null;
      } else if (c === "\\" && quote === '"' && (line[i + 1] === '"' || line[i + 1] === "\\")) {
        word += line[++i]!;
      } else {
        word += c;
      }
    } else if (c === '"' || c === "'") {
      quote = c;
      word ??= "";
    } else if (c === "\\" && /\s/.test(line[i + 1] ?? "") && !WINDOWS_PATH.test(word ?? "")) {
      // Any other backslash is taken for part of a Windows path, like the one `C:\work\` ends with.
      word = (word ?? "") + line[++i]!;
    } else if (/\s/.test(c)) {
      if (word !== null) {
        words.push(word);
        word = null;
      }
    } else {
      word = (word ?? "") + c;
    }
  }
  if (quote) {
    return null;
  }
  return word === null ? words : [...words, word];
}

/**
 * READMEs give a whole command line, and people paste it into the first box. It becomes a command and its arguments,
 * unless arguments were given already or it could be a path with a space in it.
 */
export function withSplitCommand(draft: McpDraft): McpDraft {
  const line = draft.command.trim();
  if (draft.transport !== "stdio" || !/\s/.test(line) || draft.args.some((arg) => arg.text || arg.saved) || /^(["'~./\\]|[A-Za-z]:[\\/])/.test(line)) {
    return draft;
  }
  const [command, ...args] = splitCommandLine(line) ?? [];
  return command ? { ...draft, command, args: args.map((text) => ({ ...draftArg(text), empty: text === "" })) } : draft;
}

export type McpDraftProblems = Partial<Record<"name" | "command" | "url", string>> & {
  /** What is wrong with the variables or headers, and the row and field to put right. */
  values?: { text: string; row: number; field: "name" | "value" };
};

const NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

/** What has to be put right before the form can be sent. `taken` are the names of the other servers. */
export function mcpDraftProblems(draft: McpDraft, taken: string[]): McpDraftProblems {
  const problems: McpDraftProblems = {};
  const name = draft.name.trim();
  if (!name) {
    problems.name = "Enter a name.";
  } else if (!NAME.test(name)) {
    problems.name = "Use up to 64 letters, digits, spaces, dots, dashes or underscores.";
  } else if (taken.includes(name)) {
    problems.name = "There is already a server with this name.";
  }
  if (draft.transport === "stdio" && !draft.command.trim()) {
    problems.command = "Enter the command that starts the server.";
  }
  if (draft.transport === "http") {
    const url = draft.url.trim();
    if (!url && !draft.savedUrl) {
      problems.url = "Enter the server's address.";
    } else if (url && !(/^https?:\/\//i.test(url) && URL.canParse(url))) {
      problems.url = "Enter an address that starts with https:// or http://.";
    }
  }
  const http = draft.transport === "http";
  const rows = (http ? draft.headers : draft.env).filter((row) => row.name.trim() || row.text);
  const names = rows.map((row) => (http ? row.name.trim().toLowerCase() : row.name.trim()));
  const wrong = rows.find((row) => !(http ? HEADER_NAME : ENV_NAME).test(row.name.trim()));
  const empty = rows.find((row) => !row.text && row.saved !== row.name.trim());
  const twice = rows.find((_, index) => names.indexOf(names[index]!) < index);
  if (wrong) {
    const text = wrong.name.trim() ? `${wrong.name.trim()} is not a name a ${http ? "header" : "variable"} can have.` : `Enter a name for every ${http ? "header" : "variable"}.`;
    problems.values = { text, row: wrong.id, field: "name" };
  } else if (twice) {
    problems.values = { text: `Two ${http ? "headers" : "variables"} have the same name.`, row: twice.id, field: "name" };
  } else if (empty) {
    problems.values = { text: `Enter a value for ${empty.name.trim()}.`, row: empty.id, field: "value" };
  }
  return problems;
}

export function mcpInputOf(draft: McpDraft): McpServerInput {
  const rows = draft.transport === "http" ? draft.headers : draft.env;
  return {
    name: draft.name.trim(),
    transport: draft.transport,
    command: draft.transport === "stdio" ? draft.command.trim() : "",
    args:
      draft.transport === "stdio"
        ? draft.args.flatMap((arg): McpServerInput["args"] => (arg.text || arg.empty ? [arg.text] : arg.saved ? [{ keep: arg.saved.index }] : []))
        : [],
    url: draft.transport === "http" ? draft.url.trim() || (draft.savedUrl ? { keep: true } : "") : "",
    values: rows.flatMap((row) => {
      const name = row.name.trim();
      if (!name) {
        return [];
      }
      return [{ name, value: row.text || row.saved !== name ? row.text : { keep: true as const } }];
    }),
  };
}
