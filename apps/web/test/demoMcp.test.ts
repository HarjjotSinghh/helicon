import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { McpServerInput } from "@helicon/ui";
import { DemoMcp } from "../src/demo/mcp.js";

const input = (name: string): McpServerInput => ({ name, transport: "stdio", command: "npx", args: [], url: "", values: [] });

describe("demo MCP servers", () => {
  it("keeps the switch and the sign-in of a server that is edited", async () => {
    const mcp = new DemoMcp();
    const user = { cwd: "", account: null };
    await mcp.setEnabled(user, "notion", false);
    const { servers } = await mcp.update(user, "notion", { ...input("notion"), transport: "http", url: "https://mcp.notion.com/v2" });
    const notion = servers.find((server) => server.name === "notion")!;
    assert.deepEqual([notion.url, notion.enabled, notion.auth], ["https://mcp.notion.com/v2", false, "logged-in"]);
  });

  it("changes only the server the page shows when a project has one of the same name", async () => {
    const mcp = new DemoMcp();
    const user = { cwd: "", account: null };
    const project = { cwd: "/work/app", account: null };
    await mcp.add(user, input("repo-tools"));
    await mcp.remove(user, "repo-tools");
    assert.ok((await mcp.list(project)).servers.some((server) => server.name === "repo-tools"));
    await mcp.add(user, input("repo-tools"));
    await mcp.setEnabled(project, "repo-tools", false);
    const rows = async (scope: typeof project | typeof user) =>
      (await mcp.list(scope)).servers.filter((server) => server.name === "repo-tools").map(({ source, enabled }) => [source, enabled]);
    assert.deepEqual(await rows(project), [["project", false]]);
    assert.deepEqual(await rows(user), [["user", true]]);
  });
});
