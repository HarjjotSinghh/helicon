import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse as parseToml } from "smol-toml";
import { maskArgs, maskUrl, revisionOf, type McpArg } from "./mcp.js";

/**
 * MCP servers other coding agents on this machine have in their own config files, so one can be copied to Muse.
 * The files are only ever read. What was written out in an environment variable or header does not come along:
 * those names are listed, and the person adding the server enters the values again.
 */

export type AgentId = "claude" | "codex" | "cursor" | "opencode" | "gemini";

export interface AgentMcpServer {
  agent: AgentId;
  name: string;
  /** The folder a server was set up for, when the agent keeps servers per project. */
  project: string | null;
  transport: "stdio" | "http";
  /** Muse speaks stdio and streamable HTTP. A server that needs the older SSE transport cannot be copied. */
  supported: boolean;
  enabled: boolean;
  command: string | null;
  args: McpArg[];
  url: string | null;
  urlMasked: boolean;
  /** Variables or headers the server takes. `text` is a plain `${NAME}` reference, or empty for a value to enter. */
  values: { name: string; text: string }[];
  /** Tells this one from another of the same name, and from what it was before its config changed. */
  revision: string;
}

/** A found server with what the browser never sees: its real arguments and address. */
export interface AgentMcpRow extends AgentMcpServer {
  rawArgs: string[];
  rawUrl: string | null;
}

export interface AgentMcpContext {
  home: string;
  env: Record<string, string | undefined>;
  read?: (path: string) => Promise<string>;
}

const REFERENCE = /^((?:Bearer|Basic|Token) )?\$\{(?:env:)?([A-Za-z_][A-Za-z0-9_]*)\}$/;
/** OpenCode's own form of the same. */
const OPENCODE_REFERENCE = /^((?:Bearer|Basic|Token) )?\{env:([A-Za-z_][A-Za-z0-9_]*)\}$/;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function list(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

/** JSON with comments and trailing commas, as OpenCode allows, turned into plain JSON. */
export function stripJsonComments(source: string): string {
  const out: string[] = [];
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (char === '"') {
      const start = i;
      for (i++; i < source.length && source[i] !== '"'; i++) {
        if (source[i] === "\\") {
          i++;
        }
      }
      out.push(source.slice(start, i + 1));
    } else if (char === "/" && source[i + 1] === "/") {
      const end = source.indexOf("\n", i);
      i = end < 0 ? source.length : end - 1;
    } else if (char === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end < 0 ? source.length : end + 1;
    } else if (!/\s/.test(char)) {
      if ((char === "}" || char === "]") && out[out.length - 1] === ",") {
        out.pop();
      }
      out.push(char);
    }
  }
  return out.join("");
}

function references(value: unknown, pattern = REFERENCE): { name: string; text: string }[] {
  return Object.entries(asRecord(value) ?? {}).map(([name, raw]) => {
    const match = typeof raw === "string" ? pattern.exec(raw) : null;
    return { name, text: match ? `${match[1] ?? ""}\${${match[2]}}` : "" };
  });
}

interface Found {
  type?: string | null;
  command: string | null;
  args: string[];
  url: string | null;
  enabled: boolean;
  values: { name: string; text: string }[];
}

function toRow(agent: AgentId, name: string, project: string | null, found: Found): AgentMcpRow[] {
  const { command, args, url } = found;
  // A websocket server, or an entry that is neither a command nor a web address, is nothing Muse could be given.
  if (found.type === "ws" || (!command && !(url && /^https?:/i.test(url)))) {
    return [];
  }
  const http = !command;
  const address = http ? maskUrl(url as string) : null;
  return [
    {
      agent,
      name,
      project,
      transport: http ? "http" : "stdio",
      supported: !(http && found.type === "sse"),
      enabled: found.enabled,
      command,
      args: http ? [] : maskArgs(args),
      url: address?.text ?? null,
      urlMasked: address?.masked ?? false,
      values: found.values,
      revision: revisionOf(command, http ? [] : args, http ? url : null, found.values),
      rawArgs: http ? [] : args,
      rawUrl: http ? url : null,
    },
  ];
}

function entries(value: unknown): [string, Record<string, unknown>][] {
  return Object.entries(asRecord(value) ?? {}).flatMap(([name, raw]) => {
    const entry = asRecord(raw);
    return entry ? [[name, entry] as [string, Record<string, unknown>]] : [];
  });
}

/** `mcpServers` as Claude Code, Cursor and Gemini CLI write it. */
function fromMcpServers(agent: AgentId, servers: unknown, project: string | null = null): AgentMcpRow[] {
  return entries(servers).flatMap(([name, entry]) => {
    const command = text(entry["command"]);
    // Gemini CLI's plain `url` is the older SSE transport, and `httpUrl` the current one.
    const http = text(entry["httpUrl"]);
    return toRow(agent, name, project, {
      type: text(entry["type"]) ?? (agent === "gemini" && !http ? "sse" : null),
      command,
      args: list(entry["args"]),
      url: http ?? text(entry["url"]) ?? text(entry["serverUrl"]),
      enabled: typeof entry["enabled"] === "boolean" ? entry["enabled"] : entry["disabled"] !== true,
      values: references(command ? entry["env"] : entry["headers"]),
    });
  });
}

function fromCodex(config: unknown): AgentMcpRow[] {
  return entries(asRecord(config)?.["mcp_servers"]).flatMap(([name, entry]) => {
    const command = text(entry["command"]);
    const token = text(entry["bearer_token_env_var"]);
    const values = command
      ? [...references(entry["env"]), ...list(entry["env_vars"]).map((variable) => ({ name: variable, text: `\${${variable}}` }))]
      : [
          ...references(entry["http_headers"]),
          ...Object.entries(asRecord(entry["env_http_headers"]) ?? {}).flatMap(([header, variable]) =>
            typeof variable === "string" ? [{ name: header, text: `\${${variable}}` }] : [],
          ),
          ...(token ? [{ name: "Authorization", text: `Bearer \${${token}}` }] : []),
        ];
    return toRow("codex", name, null, {
      command,
      args: list(entry["args"]),
      url: text(entry["url"]),
      enabled: entry["enabled"] !== false,
      values,
    });
  });
}

function fromOpenCode(config: unknown): AgentMcpRow[] {
  return entries(asRecord(config)?.["mcp"]).flatMap(([name, entry]) => {
    const [command, ...args] = list(entry["command"]);
    return toRow("opencode", name, null, {
      command: command ?? null,
      args,
      url: text(entry["url"]),
      enabled: entry["enabled"] !== false,
      values: references(command ? entry["environment"] : entry["headers"], OPENCODE_REFERENCE),
    });
  });
}

/**
 * Every server the known agents have. `failed` names config files that are there but could not be read, so an
 * empty list is never mistaken for "none".
 */
export async function readAgentMcpServers(context: AgentMcpContext): Promise<{ servers: AgentMcpRow[]; failed: string[] }> {
  const { home, env } = context;
  const read = context.read ?? ((path: string) => readFile(path, "utf8"));
  const config = env["XDG_CONFIG_HOME"] || join(home, ".config");
  const json = (source: string): Record<string, unknown> | null =>
    asRecord(JSON.parse(stripJsonComments(source.replace(/^\uFEFF/, ""))) as unknown);
  const openCode = (source: string) => fromOpenCode(json(source));
  const sources: [string, (source: string) => AgentMcpRow[]][] = [
    [
      join(env["CLAUDE_CONFIG_DIR"] || home, ".claude.json"),
      (source) => {
        const parsed = json(source);
        return [
          ...fromMcpServers("claude", parsed?.["mcpServers"]),
          ...entries(parsed?.["projects"]).flatMap(([folder, value]) => fromMcpServers("claude", value["mcpServers"], folder)),
        ];
      },
    ],
    [join(env["CODEX_HOME"] || join(home, ".codex"), "config.toml"), (source) => fromCodex(parseToml(source))],
    [join(home, ".cursor", "mcp.json"), (source) => fromMcpServers("cursor", json(source)?.["mcpServers"])],
    [join(config, "opencode", "opencode.json"), openCode],
    [join(config, "opencode", "opencode.jsonc"), openCode],
    [join(home, ".gemini", "settings.json"), (source) => fromMcpServers("gemini", json(source)?.["mcpServers"])],
  ];
  const failed: string[] = [];
  const found = await Promise.all(
    sources.map(async ([path, rows]) => {
      try {
        return rows(await read(path));
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "ENOENT" && code !== "ENOTDIR") {
          failed.push(path);
        }
        return [];
      }
    }),
  );
  // OpenCode reads two files, and the same server in both is one server.
  const servers = new Map(found.flat().map((row) => [JSON.stringify([row.agent, row.project, row.name, row.revision]), row]));
  return { servers: [...servers.values()], failed };
}
