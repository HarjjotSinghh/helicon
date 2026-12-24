import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { PassThrough } from "node:stream";
import type { AddressInfo } from "node:net";
import { McpService, loginAnswer, loginUrl, readStatuses, type McpDeps, type McpProbe } from "../src/mcpService.js";
import { McpFileChanged, type McpPlace, type RunResult } from "../src/mcpPlace.js";

const FAKE_KEY = "zq81Hd02Lm55Xc09Vb47Rt63";
const ok = (stdout: string): RunResult => ({ stdout, stderr: "", exitCode: 0, missing: false });

const gone = async (): Promise<string> => {
  throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
};

class LoginChild extends EventEmitter {
  stdin = new PassThrough();
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  kill(_signal?: string) {
    this.killed = true;
    setImmediate(() => this.emit("close", null));
  }
}

/** A Muse whose settings are held in memory, listed the way `muse mcp list --json` does. */
function fakeMuse(files: Record<string, string>, over: Partial<McpDeps> = {}) {
  const ran: string[][] = [];
  const changes: (string | null)[] = [];
  const logins: LoginChild[] = [];
  const state = { headless: false, loggedIn: [] as string[], beforeWrite: null as (() => void) | null, logoutFails: false, muse: null as RunResult | null };
  const place: McpPlace = {
    key: "local:",
    label: "this computer",
    direct: true,
    muse: async (args) => {
      ran.push(args);
      if (args[1] !== "list") {
        return { ...ok(""), exitCode: state.logoutFails && args[1] === "logout" ? 1 : 0 };
      }
      if (state.muse) {
        return state.muse;
      }
      const list = Object.entries(files).flatMap(([file, text]) =>
        Object.entries((JSON.parse(text) as { mcpServers?: Record<string, Record<string, unknown>> }).mcpServers ?? {}).map(([name, entry]) => ({
          name,
          enabled: entry["enabled"] !== false,
          type: entry["url"] ? "streamable-http" : "stdio",
          ...entry,
          ...(entry["url"] && entry["enabled"] === false ? { url: "[REDACTED_URL]" } : {}),
          source: file === "user" ? "user" : file,
          ...(entry["url"] ? { auth: state.loggedIn.includes(name) ? "logged-in" : "logged-out" } : {}),
        })),
      );
      return ok(JSON.stringify({ servers: list }));
    },
    read: async (file) => files[file ?? "user"] ?? null,
    write: async (file, previous, next) => {
      state.beforeWrite?.();
      if ((files[file ?? "user"] ?? null) !== previous) {
        throw new McpFileChanged();
      }
      await new Promise(setImmediate);
      files[file ?? "user"] = next;
    },
    login: () => {
      const child = new LoginChild();
      logins.push(child);
      return { child, headless: state.headless };
    },
  };
  const service = new McpService({
    place: async (_cwd, account) => ({ ...place, key: `local:${account ?? ""}` }),
    probe: async () => {
      throw new Error("no probe in this test");
    },
    changed: (_place, cwd) => changes.push(cwd),
    agents: { home: "/nowhere", env: {}, read: gone },
    pollMs: 1,
    ...over,
  });
  const saved = (file = "user") => (JSON.parse(files[file]!) as { mcpServers: Record<string, any> }).mcpServers;
  return { service, ran, changes, logins, state, saved, files };
}

const PROJECT_FILE = "/work/app/.mcp.json";
const npx = { transport: "stdio", command: "npx" };
const settings = (mcpServers: Record<string, unknown>) => JSON.stringify({ schema_version: 1, mcpServers });

describe("changing Muse's MCP servers", () => {
  it("adds, edits, turns off and removes one of the user's own servers", async () => {
    const muse = fakeMuse({});
    const added = await muse.service.add("", null, { ...npx, name: "docs", args: ["-y", "docs-mcp"], values: [{ name: "DOCS_KEY", value: FAKE_KEY }] }, null);
    assert.deepEqual(added.servers.map((server) => server.name), ["docs"]);
    assert.ok(!JSON.stringify(added).includes(FAKE_KEY));
    await assert.rejects(muse.service.add("", null, { ...npx, name: "docs" }, null), /already a server called docs/);

    await muse.service.update("", null, "docs", { ...npx, name: "library", args: ["-y", "docs-mcp@2"], values: [{ name: "DOCS_KEY", value: { keep: true } }] }, undefined);
    assert.deepEqual(Object.keys(muse.saved()), ["library"]);
    assert.equal(muse.saved()["library"].env.DOCS_KEY, FAKE_KEY);

    const off = await muse.service.setEnabled("", null, "library", false);
    assert.equal(off.servers[0]!.enabled, false);
    assert.equal((await muse.service.remove("", null, "library")).servers.length, 0);
    assert.deepEqual(muse.changes, [null, null, null, null]);
    await assert.rejects(muse.service.remove("", null, "library"), { status: 404 });
  });

  it("changes a project's server in the project's file and only tells that project", async () => {
    const muse = fakeMuse({ user: settings({}), [PROJECT_FILE]: JSON.stringify({ mcpServers: { shared: { command: "run" } } }) });
    await muse.service.setEnabled("/work/app", null, "shared", false);
    assert.equal(muse.saved(PROJECT_FILE)["shared"].enabled, false);
    assert.deepEqual(muse.changes, ["/work/app"]);
    await assert.rejects(muse.service.update("/work/app", null, "shared", { ...npx, name: "shared" }, undefined), /\.mcp\.json/);
  });

  it("starts over when the file changed under it, and gives up when it keeps changing", async () => {
    const muse = fakeMuse({ user: settings({ a: { command: "a" } }) });
    let writes = 0;
    muse.state.beforeWrite = () => {
      if (++writes === 1) {
        muse.files["user"] = settings({ a: { command: "a" }, theirs: { command: "t" } });
      }
    };
    await muse.service.setEnabled("", null, "a", false);
    assert.equal(muse.saved()["a"].enabled, false);
    assert.ok(muse.saved()["theirs"]);
    muse.state.beforeWrite = () => {
      muse.files["user"] = settings({ a: { command: "a" }, [`other${++writes}`]: { command: "t" } });
    };
    await assert.rejects(muse.service.remove("", null, "a"), { status: 409 });
  });

  it("tells the hosts about a change that may have been saved although its answer was lost", async () => {
    const muse = fakeMuse({ user: settings({ a: { command: "a" } }), [PROJECT_FILE]: JSON.stringify({ mcpServers: { shared: { command: "run" } } }) });
    muse.state.beforeWrite = () => {
      muse.files["user"] = settings({ a: { command: "a", enabled: false } });
      throw new Error("ssh: connection lost");
    };
    await assert.rejects(muse.service.setEnabled("", null, "a", false), /connection lost/);
    await assert.rejects(muse.service.setEnabled("/work/app", null, "shared", false), /connection lost/);
    assert.deepEqual(muse.changes, [null, "/work/app"]);
  });

  it("tells every project when removing one project's server also signs out of it", async () => {
    const muse = fakeMuse({ user: settings({}), [PROJECT_FILE]: JSON.stringify({ mcpServers: { shared: { url: "https://mcp.example.com/mcp" } } }) });
    muse.state.loggedIn = ["shared"];
    muse.state.beforeWrite = () => {
      throw new Error("disk full");
    };
    await assert.rejects(muse.service.remove("/work/app", null, "shared"), /disk full/);
    assert.deepEqual(muse.changes, [null, "/work/app"]);
  });

  it("does not lose one of two changes made at once", async () => {
    const muse = fakeMuse({ user: settings({}) });
    await Promise.all(["a", "b", "c"].map((name) => muse.service.add("", null, { ...npx, name }, null)));
    assert.deepEqual(Object.keys(muse.saved()).sort(), ["a", "b", "c"]);
  });

  it("does not lose a project's change made under another account at the same time", async () => {
    const muse = fakeMuse({ user: settings({}), [PROJECT_FILE]: settings({ a: { command: "a" }, b: { command: "b" } }) });
    await Promise.all([muse.service.setEnabled("/work/app", null, "a", false), muse.service.setEnabled("/work/app", "work", "b", false)]);
    assert.deepEqual([muse.saved(PROJECT_FILE)["a"].enabled, muse.saved(PROJECT_FILE)["b"].enabled], [false, false]);
  });

  it("keeps arguments only of the server the form was opened on", async () => {
    const muse = fakeMuse({ user: settings({ search: { command: "npx", args: ["search", "--api-key", FAKE_KEY] } }) });
    const { revision } = (await muse.service.list("", null)).servers[0]!;
    const input = { ...npx, name: "search", args: ["search@2", "--api-key", { keep: 2 }] };
    const theirs = settings({ search: { command: "npx", args: ["search", "--verbose", "--api-key", FAKE_KEY] } });

    muse.state.beforeWrite = () => {
      muse.files["user"] = theirs;
    };
    await assert.rejects(muse.service.update("", null, "search", input, revision), { status: 409 });
    muse.state.beforeWrite = null;
    await assert.rejects(muse.service.update("", null, "search", input, revision), { status: 409 });
    assert.equal(muse.files["user"], theirs);

    // Also when it moved after the first look at it, and the form's revision with it.
    muse.files["user"] = settings({ search: { command: "npx", args: ["search", "--api-key", FAKE_KEY] } });
    muse.state.beforeWrite = () => {
      muse.state.beforeWrite = null;
      muse.files["user"] = theirs;
    };
    await assert.rejects(muse.service.update("", null, "search", input, revision), { status: 409 });
    assert.equal(muse.files["user"], theirs);

    const now = (await muse.service.list("", null)).servers[0]!.revision;
    await muse.service.update("", null, "search", { ...input, args: ["search@2", { keep: 3 }] }, now);
    assert.deepEqual(muse.saved()["search"].args, ["search@2", FAKE_KEY]);
  });

  it("shows and keeps the address of a server that is off, which Muse hides", async () => {
    const url = "https://mcp.example.com/mcp";
    const muse = fakeMuse({ user: settings({ docs: { url }, keyed: { url: `${url}?api_key=${FAKE_KEY}` } }) });
    await muse.service.setEnabled("", null, "docs", false);
    const { servers } = await muse.service.setEnabled("", null, "keyed", false);
    assert.deepEqual(servers.map((server) => [server.enabled, server.url, server.urlMasked]), [
      [false, url, false],
      [false, `${url}?api_key=\u2022\u2022\u2022\u2022\u2022\u2022`, true],
    ]);
    const input = { transport: "http", name: "keyed", url: { keep: true }, values: [{ name: "X-Team", value: "blue" }] };
    await muse.service.update("", null, "keyed", input, servers[1]!.revision);
    assert.equal(muse.saved()["keyed"].url, `${url}?api_key=${FAKE_KEY}`);
  });

  it("copies the values it masked when adding another agent's server", async () => {
    const config = JSON.stringify({ mcpServers: { search: { command: "npx", args: ["search", "--api-key", FAKE_KEY], env: { MODE: "fast" } } } });
    const muse = fakeMuse({}, { agents: { home: "/h", env: {}, read: async (path: string) => (path.endsWith(".claude.json") ? config : gone()) } });
    const { servers } = await muse.service.agentServers("", null);
    assert.equal(servers.length, 1);
    assert.ok(!JSON.stringify(servers).includes(FAKE_KEY));
    const { agent, name, project, revision } = servers[0]!;
    await muse.service.add("", null, { ...npx, name: "search", args: ["search", "--api-key", { keep: 2 }] }, { agent, name, project, revision });
    assert.deepEqual(muse.saved()["search"].args, ["search", "--api-key", FAKE_KEY]);
    await assert.rejects(muse.service.add("", null, { ...npx, name: "x" }, { agent, name: "gone", project, revision }), { status: 409 });
    await assert.rejects(muse.service.add("", null, { ...npx, name: "x" }, { agent, name, project, revision: "older" }), { status: 409 });
  });

  it("explains a missing, an old and a misconfigured Muse", async () => {
    const muse = fakeMuse({});
    muse.state.muse = { stdout: "", stderr: "", exitCode: 127, missing: true };
    await assert.rejects(muse.service.list("", null), { status: 503 });
    muse.state.muse = { stdout: "", stderr: "error: unrecognized subcommand 'mcp'", exitCode: 2, missing: false };
    await assert.rejects(muse.service.list("", null), /Update Muse Code/);
    muse.state.muse = { stdout: "", stderr: `boom --token ${FAKE_KEY}`, exitCode: 1, missing: false };
    await assert.rejects(muse.service.list("", null), (error: Error) => /could not list/.test(error.message) && !error.message.includes(FAKE_KEY));
  });
});

const INVENTORY = {
  servers: [
    { name: "good", state: "connected" },
    { name: "broken", state: "failed", error: `spawn failed: --api-key ${FAKE_KEY}` },
    { name: "needs", state: "failed" },
    { name: "needs-more", state: "failed" },
  ],
};
const NOTICES = {
  settled: true,
  notices: [{ severity: "warning", text: "MCP server needs did not start: it requires an OAuth sign-in; run `muse mcp login needs` and restart." }],
};

describe("checking which servers start", () => {
  it("tells ready, failed and signed-out servers apart", () => {
    const { statuses, untrusted } = readStatuses(INVENTORY, NOTICES);
    assert.equal(untrusted, false);
    assert.equal(statuses["good"]!.state, "ready");
    assert.equal(statuses["broken"]!.state, "failed");
    assert.ok(!statuses["broken"]!.detail!.includes(FAKE_KEY));
    assert.equal(statuses["needs"]!.state, "needs-login");
    // A name that starts with another one is not that one.
    assert.deepEqual(statuses["needs-more"], { state: "failed", detail: null });
    const held = readStatuses(
      { servers: [{ name: "a", state: "withheld" }] },
      { notices: [{ text: "MCP startup withheld 1 servers: workspace is untrusted." }] },
    );
    assert.deepEqual(held, { untrusted: true, statuses: { a: { state: "withheld", detail: null } } });
  });

  function probing(cwds: { cwd: string; trusted: boolean }[], closed: { count: number }, fail = { on: false }) {
    return async (cwd: string, _account: string | null, trusted: boolean): Promise<McpProbe> => {
      cwds.push({ cwd, trusted });
      if (fail.on) {
        throw new Error("Muse went away");
      }
      let polls = 0;
      const answer = async (method: string, params?: Record<string, unknown>) => {
        if (method === "session/start") {
          assert.equal(params?.["workspaceRoot"], `/seen${cwd}`);
          return { session: { sessionId: "s1" } };
        }
        return method === "mcpServer/readStartupNotices" ? { ...NOTICES, settled: ++polls > 2 } : INVENTORY;
      };
      return {
        connection: { command: answer, request: answer, onNotification: () => () => undefined } as never,
        workspaceRoot: `/seen${cwd}`,
        close: async () => {
          closed.count += 1;
        },
      };
    };
  }

  it("shares one check, closes its host, and keeps the last result when a later check fails", async () => {
    const cwds: { cwd: string; trusted: boolean }[] = [];
    const closed = { count: 0 };
    const fail = { on: false };
    const muse = fakeMuse({ user: settings({ good: { command: "g" } }) }, { probe: probing(cwds, closed, fail) });
    const [one, two] = await Promise.all([muse.service.check("/work/app", null), muse.service.check("/work/app", null)]);
    assert.equal(one, two);
    assert.deepEqual(cwds, [{ cwd: "/work/app", trusted: false }]);
    assert.equal(closed.count, 1);
    assert.equal((await muse.service.list("/work/app", null)).check?.statuses["good"]?.state, "ready");
    assert.equal((await muse.service.list("/work/other", null)).check, null);

    fail.on = true;
    const failed = await muse.service.check("/work/app", null);
    assert.match(failed.error!, /went away/);
    assert.equal(failed.statuses["good"]!.state, "ready");

    const changed = await muse.service.setEnabled("/work/app", null, "good", false);
    assert.equal(changed.check!.statuses["good"], undefined);
  });

  it("does not keep what a check found out about a server that changed meanwhile", async () => {
    const probe = probing([], { count: 0 }, { on: false });
    let start = () => {};
    const waiting = new Promise<void>((done) => (start = done));
    const muse = fakeMuse(
      { user: settings({ good: { command: "g" } }) },
      { probe: async (...args) => waiting.then(() => probe(...args)) },
    );
    const checking = muse.service.check("/work/app", null);
    await tick();
    await muse.service.setEnabled("", null, "good", false);
    start();
    assert.equal(Object.hasOwn((await checking).statuses, "good"), false);
    assert.equal(Object.hasOwn((await muse.service.list("/work/app", null)).check!.statuses, "good"), false);
    assert.equal((await muse.service.check("/work/app", null)).statuses["good"]!.state, "ready");
  });

  it("gives up on a Muse that stops answering, and closes it", async () => {
    for (const silent of ["session/start", "mcpServer/readStartupNotices", "mcpServer/readInventory"]) {
      const closed = { count: 0 };
      const probe = probing([], closed);
      const muse = fakeMuse(
        {},
        {
          checkTimeoutMs: 20,
          probe: async (...args) => {
            const { connection, ...rest } = await probe(...args);
            const answer = (method: string, params?: Record<string, unknown>) =>
              method === silent ? new Promise<never>(() => undefined) : connection.command(method, params);
            return { ...rest, connection: { ...connection, command: answer, request: answer } as never };
          },
        },
      );
      assert.match((await muse.service.check("/work/app", null)).error!, /did not answer in time/, silent);
      assert.equal(closed.count, 1);
    }
  });

  it("uses an empty folder of its own without a project, and removes it", async () => {
    const cwds: { cwd: string; trusted: boolean }[] = [];
    const muse = fakeMuse({}, { probe: probing(cwds, { count: 0 }) });
    assert.equal((await muse.service.check("", null)).error, null);
    assert.equal(cwds[0]!.trusted, true);
    assert.notEqual(cwds[0]!.cwd, homedir());
    assert.equal(existsSync(cwds[0]!.cwd), false);
  });
});

const tick = () => new Promise((done) => setTimeout(done, 5));

describe("signing in to a server", () => {
  const authorize = (redirect: string) => `https://auth.example.com/authorize?client_id=x&redirect_uri=${encodeURIComponent(redirect)}&state=1`;
  const remote = settings({ remote: { url: "https://mcp.example.com/mcp" }, local: { command: "x" } });

  it("finds the address only once its whole line is there", () => {
    const url = authorize("http://127.0.0.1:5000/oauth/callback/a");
    const printed = `See https://docs.example.com for help.\nOpen this page to authorize MCP server \`remote\`: ${url}`;
    assert.equal(loginUrl(printed), null);
    assert.equal(loginUrl(`${printed}\nWaiting`), url);
  });

  it("only takes the address this sign-in ends on", () => {
    const url = authorize("http://127.0.0.1:5000/oauth/callback/a");
    assert.ok(loginAnswer(url, " http://127.0.0.1:5000/oauth/callback/a?code=1&state=1\n"));
    for (const wrong of [
      "http://127.0.0.1:5001/oauth/callback/a?code=1",
      "http://127.0.0.1:5000/other?code=1",
      "http://127.0.0.1:5000/oauth/callback/a",
      "http://user@127.0.0.1:5000/oauth/callback/a?code=1",
      "https://auth.example.com/?code=1",
      "code",
    ]) {
      assert.equal(loginAnswer(url, wrong), null, wrong);
    }
    // Even an authorize page that names another machine cannot make Helicon fetch from it.
    assert.equal(loginAnswer(authorize("http://10.0.0.1/cb"), "http://10.0.0.1/cb?code=1"), null);
  });

  it("follows a sign-in from its address to the end", async () => {
    const muse = fakeMuse({ user: remote });
    const starting = muse.service.login("", null, "remote");
    await tick();
    const child = muse.logins[0]!;
    child.stdout.write(`Open: ${authorize("http://127.0.0.1:1/cb")}\nWaiting for authorization\n`);
    const view = await starting;
    assert.deepEqual([view.state, view.paste], ["waiting", false]);
    child.emit("close", 0);
    assert.equal(muse.service.loginStatus(view.id).state, "done");
    assert.deepEqual(muse.changes, [null]);
    await assert.rejects(muse.service.login("", null, "local"), { status: 400 });
    assert.throws(() => muse.service.loginStatus("nope"), { status: 404 });
  });

  it("hands a pasted address to Muse: over stdin on another machine, by request on this one", async () => {
    const muse = fakeMuse({ user: remote });
    muse.state.headless = true;
    let starting = muse.service.login("", null, "remote");
    await tick();
    muse.logins[0]!.stdout.write(`${authorize("http://127.0.0.1:1/cb")}\n`);
    let view = await starting;
    assert.equal(view.paste, true);
    await assert.rejects(muse.service.finishLogin(view.id, "https://elsewhere.example.com/?code=1"), { status: 400 });
    await muse.service.finishLogin(view.id, "http://127.0.0.1:1/cb?code=1");
    assert.equal(String(muse.logins[0]!.stdin.read()), "http://127.0.0.1:1/cb?code=1\n");

    const asked: string[] = [];
    const listener = createServer((req, res) => {
      asked.push(req.url!);
      res.end("ok");
    });
    await new Promise<void>((done) => listener.listen(0, "127.0.0.1", done));
    const origin = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
    muse.state.headless = false;
    starting = muse.service.login("", null, "remote");
    await tick();
    assert.equal(muse.logins[0]!.killed, true, "a second sign-in replaces the first");
    muse.logins[1]!.stdout.write(`${authorize(`${origin}/cb`)}\n`);
    view = await starting;
    await muse.service.finishLogin(view.id, `${origin}/cb?code=2`);
    assert.deepEqual(asked, ["/cb?code=2"]);
    listener.close();
    await muse.service.close();
    assert.equal(muse.logins[1]!.killed, true);
  });

  it("answers a sign-in that is replaced or stopped before it had an address", async () => {
    const muse = fakeMuse({ user: remote });
    const first = assert.rejects(muse.service.login("", null, "remote"), /was cancelled/);
    await tick();
    const second = assert.rejects(muse.service.login("", null, "remote"), /was cancelled/);
    await first;
    await tick();
    assert.equal(muse.logins.length, 2);
    await muse.service.close();
    await second;
    assert.deepEqual(muse.logins.map((login) => login.killed), [true, true]);
    await assert.rejects(muse.service.login("", null, "remote"), { status: 503 });
  });

  it("stops a waiting sign-in when its server is changed, removed or signed out", async () => {
    const muse = fakeMuse({ user: remote, [PROJECT_FILE]: JSON.stringify({ mcpServers: { shared: { url: "https://mcp.example.com/mcp" } } }) });
    const waiting = async (name: string, cwd = "") => {
      const starting = muse.service.login(cwd, null, name);
      await tick();
      muse.logins.at(-1)!.stdout.write(`${authorize("http://127.0.0.1:1/cb")}\n`);
      return (await starting).id;
    };
    const ended = (id: string) => {
      const { state, message } = muse.service.loginStatus(id);
      return [state, message];
    };
    let id = await waiting("remote");
    await muse.service.logout("", null, "remote");
    assert.deepEqual(ended(id), ["failed", "remote was signed out, so this sign-in was stopped."]);
    id = await waiting("remote");
    await muse.service.update("", null, "remote", { transport: "http", name: "remote", url: "https://other.example.com/mcp" }, undefined);
    assert.deepEqual(ended(id), ["failed", "remote was changed, so its sign-in was stopped. Start it again."]);
    id = await waiting("remote");
    const elsewhere = await waiting("shared", "/work/app");
    await muse.service.remove("", null, "remote");
    assert.deepEqual(ended(id), ["failed", "remote was removed, so its sign-in was stopped."]);
    assert.equal(ended(elsewhere)[0], "waiting", "another server's sign-in goes on");
    assert.deepEqual(muse.logins.map((login) => login.killed), [true, true, true, false]);
    await muse.service.close();
  });

  it("stops the sign-in another project is waiting for when removing a server signs out of it", async () => {
    const shared = JSON.stringify({ mcpServers: { shared: { url: "https://mcp.example.com/mcp" } } });
    const muse = fakeMuse({ user: settings({}), [PROJECT_FILE]: shared });
    const starting = assert.rejects(muse.service.login("/work/other", null, "shared"), /was removed/);
    await tick();
    muse.state.loggedIn = ["shared"];
    await muse.service.remove("/work/app", null, "shared");
    await starting;
    assert.equal(muse.logins[0]!.killed, true);
    await muse.service.close();
  });

  it("signs out of a removed server whose sign-in saved itself while it was being stopped", async () => {
    const shared = settings({ shared: { url: "https://shared.example.com/mcp" } });
    const muse = fakeMuse({ user: settings({}), [PROJECT_FILE]: shared });
    const here = assert.rejects(muse.service.login("/work/app", null, "shared"), /was removed/);
    await tick();
    const child = muse.logins[0]!;
    child.kill = () => {
      muse.state.loggedIn = ["shared"];
      setImmediate(() => child.emit("close", 0));
    };
    await muse.service.remove("/work/app", null, "shared");
    await here;
    assert.ok(muse.ran.some((args) => args[1] === "logout"));
    await muse.service.close();
  });

  it("says so when a removed server's sign-in stays behind", async () => {
    const muse = fakeMuse({ user: settings({ one: { url: "https://one.example.com/mcp" }, two: { url: "https://two.example.com/mcp" } }) });
    muse.state.loggedIn = ["one", "two"];
    assert.equal((await muse.service.remove("", null, "one")).notice, undefined);
    muse.state.logoutFails = true;
    assert.match((await muse.service.remove("", null, "two")).notice ?? "", /could not sign out/);
    assert.deepEqual(muse.saved(), {});
  });

  it("keeps a server that was replaced by another of the same name while it was being removed", async () => {
    const muse = fakeMuse({ user: remote });
    const starting = assert.rejects(muse.service.login("", null, "remote"), /was removed/);
    await tick();
    const child = muse.logins[0]!;
    child.kill = () => void (child.killed = true);
    const leaving = assert.rejects(muse.service.remove("", null, "remote"), { status: 409 });
    await starting;
    muse.files["user"] = settings({ remote: { url: "https://new.example.com/mcp" } });
    child.emit("close", null);
    await leaving;
    assert.equal(muse.saved()["remote"].url, "https://new.example.com/mcp");
    await muse.service.close();
  });

  it("keeps a server whose other settings changed while it was being removed, still signed in", async () => {
    const muse = fakeMuse({ user: remote });
    const starting = assert.rejects(muse.service.login("", null, "remote"), /was removed/);
    await tick();
    const child = muse.logins[0]!;
    child.kill = () => void (child.killed = true);
    muse.state.loggedIn = ["remote"];
    const leaving = assert.rejects(muse.service.remove("", null, "remote"), { status: 409 });
    await starting;
    const changed = { ...muse.saved()["remote"], headers: { "X-Team": "two" } };
    muse.files["user"] = settings({ remote: changed });
    child.emit("close", null);
    await leaving;
    assert.deepEqual(muse.saved()["remote"], changed);
    assert.ok(!muse.ran.some((args) => args[1] === "logout"), "other projects may still use the sign-in");
    await muse.service.close();
  });

  it("says a kept server is signed out when it changed only after the sign-out", async () => {
    const muse = fakeMuse({ user: remote });
    muse.state.loggedIn = ["remote"];
    const changed = { ...muse.saved()["remote"], headers: { "X-Team": "two" } };
    muse.state.beforeWrite = () => void (muse.files["user"] = settings({ remote: changed }));
    await assert.rejects(muse.service.remove("", null, "remote"), { status: 409, message: /kept, but it is signed out now/ });
    assert.deepEqual(muse.saved()["remote"], changed);
    assert.ok(muse.ran.some((args) => args[1] === "logout"));
  });

  it("lets no sign-in start while its server is changed, and signs out only once a stopped one is gone", async () => {
    const muse = fakeMuse({ user: remote });
    const starting = assert.rejects(muse.service.login("", null, "remote"), /signed out/);
    await tick();
    const child = muse.logins[0]!;
    child.kill = () => void (child.killed = true);
    const leaving = muse.service.logout("", null, "remote");
    await starting;
    await tick();
    assert.ok(!muse.ran.some((args) => args[1] === "logout"), "the stopped sign-in could still save itself");
    await assert.rejects(muse.service.login("", null, "remote"), { status: 409 });
    child.emit("close", null);
    await leaving;
    assert.ok(muse.ran.some((args) => args[1] === "logout"));

    let during: Promise<void> | null = null;
    muse.state.beforeWrite = () => (during ??= assert.rejects(muse.service.login("", null, "remote"), { status: 409 }));
    await muse.service.update("", null, "remote", { transport: "http", name: "remote", url: "https://other.example.com/mcp" }, undefined);
    assert.ok(during);
    await during;
    muse.state.beforeWrite = null;
    const again = assert.rejects(muse.service.login("", null, "remote"), /was cancelled/);
    await tick();
    assert.equal(muse.logins.length, 2, "it can start again afterwards");
    await muse.service.close();
    await again;
  });

  it("forces a sign-in that will not stop, and changes nothing while one is still running", async () => {
    const muse = fakeMuse({ user: remote }, { loginStopMs: 20 });
    const starting = muse.service.login("", null, "remote");
    await tick();
    const child = muse.logins[0]!;
    const signals: (string | undefined)[] = [];
    child.kill = (signal?: string) => void signals.push(signal);
    child.stdout.write(`${authorize("http://127.0.0.1:1/cb")}\n`);
    await tick();
    await assert.rejects(muse.service.logout("", null, "remote"), { status: 409, message: /has not stopped yet/ });
    await starting;
    assert.deepEqual(signals, [undefined, "SIGKILL"]);
    await assert.rejects(muse.service.remove("", null, "remote"), { status: 409 });
    assert.ok(muse.saved()["remote"]);
    assert.ok(!muse.ran.some((args) => args[1] === "logout"));

    child.kill = (signal?: string) => void (signal && child.emit("close", null));
    await muse.service.logout("", null, "remote");
    assert.ok(muse.ran.some((args) => args[1] === "logout"));
    const again = assert.rejects(muse.service.login("", null, "remote"), /was cancelled/);
    await tick();
    assert.equal(muse.logins.length, 2, "it can start again afterwards");
    await muse.service.close();
    await again;
  });

  it("waits for a stopped sign-in it no longer lists, and for one a signal could not reach", async () => {
    const muse = fakeMuse({ user: remote }, { loginStopMs: 20 });
    const starting = assert.rejects(muse.service.login("", null, "remote"), /could not be signalled/);
    await tick();
    const child = Object.assign(muse.logins[0]!, { pid: 1 });
    child.kill = () => undefined;
    // Before it gave an address, so there is nothing left for the page to ask about.
    child.emit("error", new Error("could not be signalled"));
    await starting;
    await assert.rejects(muse.service.logout("", null, "remote"), { status: 409 });
    assert.ok(!muse.ran.some((args) => args[1] === "logout"));
    child.emit("close", null);
    await muse.service.logout("", null, "remote");

    const missing = assert.rejects(muse.service.login("", null, "remote"), /ENOENT/);
    await tick();
    muse.logins[1]!.kill = () => undefined;
    muse.logins[1]!.emit("error", new Error("spawn muse ENOENT"));
    await missing;
    await muse.service.logout("", null, "remote");
    await muse.service.close();
  });

  it("starts a new sign-in only once the one it replaces has ended", async () => {
    const muse = fakeMuse({ user: remote }, { loginStopMs: 20 });
    const first = assert.rejects(muse.service.login("", null, "remote"), /was cancelled/);
    await tick();
    const child = muse.logins[0]!;
    child.kill = () => undefined;
    await assert.rejects(muse.service.login("", null, "remote"), { status: 409, message: /has not stopped yet/ });
    await first;
    assert.equal(muse.logins.length, 1, "the older one could still save itself over it");

    child.kill = (signal?: string) => void (signal && child.emit("close", null));
    const both = [1, 2].map(() => assert.rejects(muse.service.login("", null, "remote"), /was cancelled/));
    await new Promise((done) => setTimeout(done, 60));
    assert.deepEqual(muse.logins.map((login) => login.killed), [false, true, false], "of two at once, the second replaces the first");
    await muse.service.close();
    await Promise.all(both);
  });

  it("closes only once every sign-in has ended, by force if needed", async () => {
    const muse = fakeMuse({ user: remote }, { loginStopMs: 20 });
    const starting = assert.rejects(muse.service.login("", null, "remote"), /was cancelled/);
    await tick();
    const child = muse.logins[0]!;
    let forced = false;
    child.kill = (signal?: string) => {
      if (signal === "SIGKILL") {
        forced = true;
        child.emit("close", null);
      }
    };
    await muse.service.close();
    await starting;
    assert.ok(forced);
  });

  it("reports why a sign-in could not start or finish", async () => {
    const muse = fakeMuse({ user: remote }, { loginTimeoutMs: 10 });
    const starting = muse.service.login("", null, "remote");
    await tick();
    muse.logins[0]!.stderr.write("error: no authorization server found\n");
    await tick();
    muse.logins[0]!.emit("close", 1);
    await assert.rejects(starting, /no authorization server found/);

    const second = muse.service.login("", null, "remote");
    await tick();
    muse.logins[1]!.stdout.write(`${authorize("http://127.0.0.1:1/cb")}\n`);
    const { id } = await second;
    await new Promise((done) => setTimeout(done, 40));
    assert.deepEqual([muse.service.loginStatus(id).state, muse.logins[1]!.killed], ["failed", true]);
  });
});
