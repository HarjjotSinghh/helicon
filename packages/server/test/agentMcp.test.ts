import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readAgentMcpServers, stripJsonComments } from "../src/agentMcp.js";
import { MASK } from "../src/mcp.js";

const HOME = join("/", "home", "me");

function reader(files: Record<string, string>) {
  return async (path: string) => {
    if (path in files) {
      return files[path]!;
    }
    throw Object.assign(new Error("missing"), { code: "ENOENT" });
  };
}

const scan = (files: Record<string, string>, env: Record<string, string> = {}) => readAgentMcpServers({ home: HOME, env, read: reader(files) });

describe("servers from other agents", () => {
  it("finds nothing where no agent is set up", async () => {
    assert.deepEqual(await scan({}), { servers: [], failed: [] });
  });

  it("reads Claude Code's servers for every project and for one", async () => {
    const { servers } = await scan({
      [join(HOME, ".claude.json")]: JSON.stringify({
        mcpServers: { docs: { type: "http", url: "https://docs.example.com/mcp", headers: { Authorization: "Bearer ${DOCS}", "X-Id": "written-out" } } },
        projects: { "/w/app": { mcpServers: { db: { command: "npx", args: ["db", "--password", "hunter2"], env: { HOST: "localhost" } } } } },
      }),
    });
    assert.deepEqual(servers.map(({ name, project, transport, supported }) => ({ name, project, transport, supported })), [
      { name: "docs", project: null, transport: "http", supported: true },
      { name: "db", project: "/w/app", transport: "stdio", supported: true },
    ]);
    assert.deepEqual(servers[0]!.values, [
      { name: "Authorization", text: "Bearer ${DOCS}" },
      { name: "X-Id", text: "" },
    ]);
    assert.equal(servers[1]!.args[2]!.text, MASK);
    assert.deepEqual(servers[1]!.rawArgs, ["db", "--password", "hunter2"]);
    assert.deepEqual(servers[1]!.values, [{ name: "HOST", text: "" }]);
  });

  it("reads Codex's TOML", async () => {
    const { servers } = await scan({
      [join(HOME, ".codex", "config.toml")]: [
        "[mcp_servers.files]",
        'command = "npx"',
        'args = ["-y", "files"]',
        'env_vars = ["ROOT"]',
        "enabled = false",
        "[mcp_servers.files.env]",
        'MODE = "fast"',
        "[mcp_servers.remote]",
        'url = "https://remote.example.com/mcp"',
        'bearer_token_env_var = "REMOTE_TOKEN"',
      ].join("\n"),
    });
    assert.equal(servers[0]!.enabled, false);
    assert.deepEqual(servers[0]!.values, [
      { name: "MODE", text: "" },
      { name: "ROOT", text: "${ROOT}" },
    ]);
    assert.deepEqual(servers[1]!.values, [{ name: "Authorization", text: "Bearer ${REMOTE_TOKEN}" }]);
  });

  it("reads OpenCode's config with comments, Cursor's and Gemini's", async () => {
    const { servers } = await scan({
      [join(HOME, ".config", "opencode", "opencode.jsonc")]:
        '{ // mine\n "mcp": { "a": { "type": "local", "command": ["bun", "x", "a"], "environment": { "K": "{env:MY_K}" }, }, } }',
      [join(HOME, ".cursor", "mcp.json")]: '{"mcpServers":{"b":{"url":"https://b.example.com/mcp"},"c":{"type":"ws","url":"wss://c"}}}',
      [join(HOME, ".gemini", "settings.json")]: '{"mcpServers":{"d":{"httpUrl":"https://d.example.com"},"e":{"url":"https://e.example.com/sse"}}}',
    });
    assert.deepEqual(servers.map(({ agent, name, supported }) => [agent, name, supported]), [
      ["cursor", "b", true],
      ["opencode", "a", true],
      ["gemini", "d", true],
      ["gemini", "e", false],
    ]);
    assert.equal(servers[1]!.command, "bun");
    assert.deepEqual(servers[1]!.rawArgs, ["x", "a"]);
    assert.deepEqual(servers[1]!.values, [{ name: "K", text: "${MY_K}" }]);
  });

  it("tells OpenCode's two files apart when they hold different servers of one name", async () => {
    const file = (name: string) => join(HOME, ".config", "opencode", name);
    const config = (key: string) => JSON.stringify({ mcp: { same: { type: "local", command: ["run"] }, search: { type: "local", command: ["run", "--api-key", key] } } });
    const { servers } = await scan({ [file("opencode.json")]: config("first"), [file("opencode.jsonc")]: config("second") });
    assert.deepEqual(servers.map(({ name }) => name), ["same", "search", "search"]);
    assert.deepEqual(servers[1]!.args, servers[2]!.args);
    assert.notEqual(servers[1]!.revision, servers[2]!.revision);
  });

  it("tells them apart when only the variables they read differ", async () => {
    const file = (name: string) => join(HOME, ".config", "opencode", name);
    const config = (variable: string) => JSON.stringify({ mcp: { search: { type: "local", command: ["run"], environment: { KEY: `{env:${variable}}` } } } });
    const { servers } = await scan({ [file("opencode.json")]: config("WORK_KEY"), [file("opencode.jsonc")]: config("HOME_KEY") });
    assert.deepEqual(servers.map(({ values }) => values[0]!.text), ["${WORK_KEY}", "${HOME_KEY}"]);
    assert.notEqual(servers[0]!.revision, servers[1]!.revision);
  });

  it("names a file it could not read and still lists the others", async () => {
    const { servers, failed } = await scan({
      [join(HOME, ".claude.json")]: "{ broken",
      [join(HOME, ".cursor", "mcp.json")]: '{"mcpServers":{"b":{"command":"b"}}}',
    });
    assert.deepEqual(failed, [join(HOME, ".claude.json")]);
    assert.equal(servers.length, 1);
  });

  it("follows the folders the agents' own variables point to", async () => {
    const { servers } = await scan(
      { [join("/", "codex", "config.toml")]: '[mcp_servers.x]\ncommand = "x"' },
      { CODEX_HOME: join("/", "codex") },
    );
    assert.equal(servers[0]!.name, "x");
  });
});

describe("JSON with comments", () => {
  it("leaves text that only looks like a comment alone", () => {
    const source = '{ "a": "https://x // y", /* gone */ "b": "\\" , }", "c": [1, 2,], } // end';
    assert.deepEqual(JSON.parse(stripJsonComments(source)), { a: "https://x // y", b: '" , }', c: [1, 2] });
  });
});
