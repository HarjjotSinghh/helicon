import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { HeliconError, type HeliconClient } from "../src/client.js";
import { hashToRoute, routeToHash } from "../src/model/controller.js";
import {
  draftArg,
  draftOfFound,
  draftOfServer,
  draftValue,
  emptyMcpDraft,
  foundState,
  mcpAddress,
  mcpAttention,
  mcpCheckDue,
  mcpDraftProblems,
  mcpInputOf,
  mcpKey,
  mcpMatches,
  mcpNote,
  splitCommandLine,
  withSplitCommand,
} from "../src/model/mcp.js";
import { McpManager } from "../src/model/mcpManager.js";
import type { AppState } from "../src/model/store.js";
import type { AgentMcpServer, McpCheck, McpListing, McpLogin, McpServer, McpStatus } from "../src/types.js";

const server = (name: string, more: Partial<McpServer> = {}): McpServer => ({
  name,
  enabled: true,
  required: false,
  transport: "stdio",
  command: "npx",
  args: [],
  url: null,
  urlMasked: false,
  env: [],
  headers: [],
  source: "user",
  auth: "none",
  revision: "1",
  ...more,
});

const check = (statuses: Record<string, McpStatus["state"]>, at = 1000): McpCheck => ({
  at,
  untrusted: false,
  error: null,
  statuses: Object.fromEntries(Object.entries(statuses).map(([name, state]) => [name, { state, detail: null }])),
});

const listing = (servers: McpServer[], last: McpCheck | null = null): McpListing => ({ servers, where: "this computer", agents: true, check: last });

const found: AgentMcpServer = {
  agent: "codex",
  name: "docs",
  project: null,
  transport: "stdio",
  supported: true,
  enabled: true,
  command: "npx",
  args: [
    { text: "-y", masked: false },
    { text: "--key=\u2022\u2022\u2022\u2022\u2022\u2022", masked: true },
  ],
  url: null,
  urlMasked: false,
  values: [
    { name: "HOME_DIR", text: "${HOME}" },
    { name: "TOKEN", text: "" },
  ],
  revision: "1",
};

describe("MCP servers in the list", () => {
  it("shows a command line or an address, and finds servers by either", () => {
    const local = server("files", { args: [{ text: "-y", masked: false }, { text: "my folder", masked: false }] });
    assert.equal(mcpAddress(local), 'npx -y "my folder"');
    const remote = server("linear", { transport: "http", command: null, url: "https://mcp.linear.app/mcp" });
    assert.equal(mcpAddress(remote), "https://mcp.linear.app/mcp");
    assert.ok(mcpMatches(remote, "Linear app"));
    assert.ok(!mcpMatches(remote, "npx"));
    assert.ok(mcpMatches(local, ""));
  });

  it("counts only servers that are on and cannot be used", () => {
    const servers = [server("ok"), server("broken"), server("off", { enabled: false }), server("login"), server("held"), server("new")];
    const list = listing(servers, check({ ok: "ready", broken: "failed", off: "failed", login: "needs-login", held: "withheld" }));
    assert.deepEqual(
      mcpAttention(list).map((entry) => entry.name),
      ["broken", "login"],
    );
    assert.deepEqual(mcpAttention(null), []);
  });

  it("says a server is being checked only while nothing is known about it", () => {
    assert.equal(mcpNote(server("a"), null, false), null);
    assert.equal(mcpNote(server("a"), null, true)?.label, "Checking");
    assert.equal(mcpNote(server("a"), check({ a: "failed" }), true)?.tone, "error");
    assert.equal(mcpNote(server("toString"), check({}), false), null);
  });

  it("asks for a check when there is none, it is old, or it missed a server", () => {
    const last = check({ a: "ready" }, 1000);
    assert.equal(mcpCheckDue(listing([server("a")], last), 2000), false);
    assert.equal(mcpCheckDue(listing([server("a")], null), 2000), true);
    assert.equal(mcpCheckDue(listing([server("a")], last), 1000 + 11 * 60_000), true);
    assert.equal(mcpCheckDue(listing([server("a"), server("b")], last), 2000), true);
    assert.equal(mcpCheckDue(listing([server("b", { enabled: false })], null), 2000), false);
  });

  it("knows which found servers Muse has already", () => {
    assert.equal(foundState(found, []), "new");
    assert.equal(foundState(found, [server("docs")]), "added");
    assert.equal(foundState(found, [server("docs", { enabled: false })]), "off");
    assert.equal(foundState(found, [server("docs", { source: "project" })]), "new");
    assert.equal(foundState({ ...found, supported: false }, []), "unsupported");
  });

  it("has an address of its own, with or without a project", () => {
    for (const route of [{ kind: "mcp", cwd: null } as const, { kind: "mcp", cwd: "C:\\work\\app" } as const]) {
      assert.deepEqual(hashToRoute(routeToHash(route)), route);
    }
  });
});

describe("the MCP server form", () => {
  it("splits a pasted command line", () => {
    assert.deepEqual(splitCommandLine(`npx -y 'a b' "c \\"d\\"" ''`), ["npx", "-y", "a b", 'c "d"', ""]);
    assert.equal(splitCommandLine("npx 'open"), null);
    assert.deepEqual(splitCommandLine("run my\\ folder C:\\tools\\mcp.exe"), ["run", "my folder", "C:\\tools\\mcp.exe"]);
    assert.deepEqual(splitCommandLine("run my\\\tfolder end\\"), ["run", "my\tfolder", "end\\"]);
    assert.deepEqual(splitCommandLine("npx --root C:\\work\\ --out=D:\\ .\\src\\ --verbose"), ["npx", "--root", "C:\\work\\", "--out=D:\\", ".\\src\\", "--verbose"]);
    const split = withSplitCommand({ ...emptyMcpDraft(), command: "npx -y @scope/server" });
    assert.equal(split.command, "npx");
    assert.deepEqual(split.args.map((arg) => arg.text), ["-y", "@scope/server"]);
    const blank = withSplitCommand({ ...emptyMcpDraft(), command: "run --prefix '' go" });
    assert.deepEqual(mcpInputOf({ ...blank, args: [...blank.args, draftArg()] }).args, ["--prefix", "", "go"]);
  });

  it("leaves a path with spaces and a command that has arguments as they are", () => {
    for (const command of ["/Applications/My App/bin/mcp", "C:\\Program Files\\mcp.exe", "npx 'open"]) {
      const draft = { ...emptyMcpDraft(), command };
      assert.equal(withSplitCommand(draft), draft);
    }
    const draft = { ...draftOfFound(found), command: "npx -y" };
    assert.equal(withSplitCommand(draft), draft);
  });

  it("keeps values it was never shown", () => {
    const draft = draftOfServer(
      server("docs", { args: [...found.args, { text: "", masked: false }], env: ["TOKEN"] }),
    );
    assert.deepEqual(mcpDraftProblems(draft, []), {});
    assert.deepEqual(mcpInputOf(draft), {
      name: "docs",
      transport: "stdio",
      command: "npx",
      args: ["-y", { keep: 1 }, { keep: 2 }],
      url: "",
      values: [{ name: "TOKEN", value: { keep: true } }],
    });
    const address = draftOfServer(server("api", { transport: "http", command: null, url: "https://x.test/\u2022\u2022", urlMasked: true }));
    assert.deepEqual(mcpDraftProblems(address, []), {});
    assert.deepEqual(mcpInputOf(address).url, { keep: true });
    assert.equal(mcpInputOf({ ...address, url: "https://y.test/mcp" }).url, "https://y.test/mcp");
  });

  it("asks for the value again when a variable is renamed", () => {
    const draft = draftOfServer(server("docs", { env: ["TOKEN"] }));
    const renamed = { ...draft, env: draft.env.map((row) => ({ ...row, name: "KEY" })) };
    assert.equal(mcpDraftProblems(renamed, []).values?.text, "Enter a value for KEY.");
  });

  it("asks for the keys another agent's settings hold", () => {
    const draft = draftOfFound(found);
    assert.equal(mcpDraftProblems(draft, []).values?.text, "Enter a value for TOKEN.");
    const filled = { ...draft, env: draft.env.map((row) => (row.name === "TOKEN" ? { ...row, text: "abc" } : row)) };
    assert.deepEqual(mcpDraftProblems(filled, []), {});
    assert.deepEqual(mcpInputOf(filled).args, ["-y", { keep: 1 }]);
    assert.deepEqual(mcpInputOf(filled).values, [
      { name: "HOME_DIR", value: "${HOME}" },
      { name: "TOKEN", value: "abc" },
    ]);
  });

  it("names what is missing or wrong", () => {
    assert.deepEqual(Object.keys(mcpDraftProblems(emptyMcpDraft(), [])), ["name", "command"]);
    const http = { ...emptyMcpDraft(), name: "docs", transport: "http" as const };
    assert.ok(mcpDraftProblems(http, []).url);
    assert.ok(mcpDraftProblems({ ...http, url: "mcp.example.com" }, []).url);
    assert.ok(mcpDraftProblems({ ...http, url: "https://x.test" }, ["docs"]).name);
    const headers = [draftValue("X-Key", "1"), draftValue("x-key", "2")];
    const about = (...rows: typeof headers) => mcpDraftProblems({ ...http, url: "https://x.test", headers: rows }, []).values;
    assert.deepEqual(about(...headers), { text: "Two headers have the same name.", row: headers[1]!.id, field: "name" });
    const [nameless, spaced, empty] = [draftValue("", "1"), draftValue("X Key", "1"), draftValue("X-Team", "")];
    assert.deepEqual(about(headers[0]!, nameless), { text: "Enter a name for every header.", row: nameless.id, field: "name" });
    assert.deepEqual(about(headers[0]!, spaced), { text: "X Key is not a name a header can have.", row: spaced.id, field: "name" });
    assert.deepEqual(about(headers[0]!, empty), { text: "Enter a value for X-Team.", row: empty.id, field: "value" });
    assert.deepEqual(mcpDraftProblems({ ...http, url: "https://x.test", headers: [draftValue()] }, []), {});
  });
});

describe("the MCP servers manager", () => {
  const scope = { cwd: "", account: null };
  const key = mcpKey(scope);

  function setup(client: Partial<HeliconClient>, now = 2000) {
    let state = { mcp: {}, mcpLogin: null, busy: {}, route: { kind: "mcp", cwd: null } } as unknown as AppState;
    const toasts: string[] = [];
    let timer: (() => void) | null = null;
    const manager = new McpManager({
      client: client as HeliconClient,
      state: () => state,
      update: (fn) => (state = fn(state)),
      toast: (tone, title) => toasts.push(`${tone}: ${title}`),
      setBusy: () => undefined,
      schedule: (fn) => (timer = fn),
      cancel: () => (timer = null),
      now: () => now,
    });
    return {
      manager,
      toasts,
      get scope() {
        return state.mcp[key]!;
      },
      get login() {
        return state.mcpLogin;
      },
      async tick() {
        const fn = timer;
        timer = null;
        fn?.();
        await new Promise((done) => setImmediate(done));
      },
    };
  }

  it("lists, then checks when the last check is missing", async () => {
    let checks = 0;
    const app = setup({
      listMcpServers: async () => listing([server("a")]),
      checkMcpServers: async () => (checks++, check({ a: "ready" })),
    });
    await app.manager.open(scope);
    assert.equal(checks, 1);
    assert.equal(app.scope.listing?.check?.statuses["a"]?.state, "ready");
    assert.equal(app.scope.checking, false);
  });

  it("keeps the last list when a newer one cannot be read", async () => {
    let fail = false;
    const app = setup({
      listMcpServers: async () => {
        if (fail) throw new Error("no answer");
        return listing([server("a")], check({ a: "ready" }));
      },
    });
    await app.manager.open(scope);
    fail = true;
    await app.manager.open(scope);
    assert.equal(app.scope.error, "no answer");
    assert.equal(app.scope.listing?.servers.length, 1);
  });

  it("moves a switch at once and puts it back when Muse's settings refuse", async () => {
    let refuse!: (error: Error) => void;
    const app = setup({
      listMcpServers: async () => listing([server("a")], check({ a: "ready" })),
      setMcpServerEnabled: () => new Promise((_done, reject) => (refuse = reject)),
    });
    await app.manager.open(scope);
    const work = app.manager.setEnabled(scope, "a", false);
    assert.equal(app.scope.listing?.servers[0]?.enabled, false);
    await new Promise((done) => setImmediate(done));
    refuse(new Error("read-only"));
    await work;
    assert.equal(app.scope.listing?.servers[0]?.enabled, true);
    assert.deepEqual(app.toasts, ["error: Couldn't turn off a"]);
  });

  it("lands quick flips in order and shows only the last answer", async () => {
    const sent: boolean[] = [];
    const app = setup({
      listMcpServers: async () => listing([server("a")], check({ a: "ready" })),
      setMcpServerEnabled: async (_scope, _name, enabled) => {
        await new Promise((done) => setImmediate(done));
        sent.push(enabled);
        return listing([server("a", { enabled })], check({ a: "ready" }));
      },
      checkMcpServers: async () => check({ a: "ready" }),
    });
    await app.manager.open(scope);
    const seen: (boolean | undefined)[] = [];
    const first = app.manager.setEnabled(scope, "a", false).then(() => seen.push(app.scope.listing?.servers[0]?.enabled));
    const second = app.manager.setEnabled(scope, "a", true);
    await Promise.all([first, second]);
    assert.deepEqual(sent, [false, true]);
    assert.deepEqual(seen, [true]);
  });

  it("checks again when servers change during a check, and drops the answer that missed them", async () => {
    const answers: ((value: McpCheck) => void)[] = [];
    const app = setup({
      listMcpServers: async () => listing([server("a")], check({})),
      checkMcpServers: () => new Promise((done) => answers.push(done)),
    });
    await app.manager.load(scope);
    const first = app.manager.check(scope);
    let settled = false;
    const second = app.manager.check(scope).then(() => (settled = true));
    answers[0]!(check({ a: "failed" }));
    await new Promise((done) => setImmediate(done));
    assert.equal(answers.length, 2);
    assert.equal(settled, false);
    assert.deepEqual(Object.keys(app.scope.listing?.check?.statuses ?? {}), []);
    assert.equal(app.scope.checking, true);
    answers[1]!(check({ a: "ready" }));
    await Promise.all([first, second]);
    assert.equal(app.scope.listing?.check?.statuses["a"]?.state, "ready");
    assert.equal(app.scope.checking, false);
  });

  it("reads the list only after a change that is still being saved", async () => {
    let enabled = true;
    let save!: () => void;
    const app = setup({
      listMcpServers: async () => listing([server("a", { enabled })], check({ a: "ready" })),
      setMcpServerEnabled: () =>
        new Promise((done) => {
          save = () => {
            enabled = false;
            done(listing([server("a", { enabled })], check({ a: "ready" })));
          };
        }),
    });
    await app.manager.open(scope);
    const flip = app.manager.setEnabled(scope, "a", false);
    const load = app.manager.load(scope);
    await new Promise((done) => setImmediate(done));
    assert.equal(app.scope.listing?.servers[0]?.enabled, false);
    save();
    await Promise.all([flip, load]);
    assert.equal(app.scope.listing?.servers[0]?.enabled, false);
    assert.equal(app.scope.loading, false);
  });

  it("goes straight to signing in when a new server asks for it, and finishes by itself", async () => {
    const signIn: McpLogin = { id: "1", name: "linear", state: "waiting", url: "https://auth.test/", paste: false, message: null };
    let state: McpLogin["state"] = "waiting";
    const linear = server("linear", { transport: "http", command: null, url: "https://mcp.linear.app/mcp" });
    const app = setup({
      listMcpServers: async () => listing([linear], check({ linear: state === "done" ? "ready" : "needs-login" })),
      addMcpServer: async () => listing([linear]),
      checkMcpServers: async () => check({ linear: state === "done" ? "ready" : "needs-login" }),
      startMcpLogin: async () => signIn,
      mcpLogin: async () => ({ ...signIn, state }),
    });
    const input = mcpInputOf({ ...emptyMcpDraft(), name: "linear", transport: "http", url: "https://mcp.linear.app/mcp" });
    assert.equal(await app.manager.save(scope, input, null), null);
    await new Promise((done) => setImmediate(done));
    assert.equal(app.login?.login?.url, "https://auth.test/");
    await app.tick();
    assert.equal(app.login?.login?.state, "waiting");
    state = "done";
    await app.tick();
    assert.equal(app.login, null);
    assert.deepEqual(app.toasts, ["success: Added linear", "success: Signed in to linear"]);
    assert.equal(app.scope.listing?.check?.statuses["linear"]?.state, "ready");
  });

  it("rides out a lost connection, and stops when the server forgot the sign-in", async () => {
    const signIn: McpLogin = { id: "1", name: "x", state: "waiting", url: "https://auth.test/", paste: true, message: null };
    let status = 0;
    const app = setup({
      startMcpLogin: async () => signIn,
      mcpLogin: async () => {
        throw new HeliconError("gone", status);
      },
      finishMcpLogin: async () => {
        throw new HeliconError("Not that address.", 400);
      },
    });
    await app.manager.beginLogin(scope, "x");
    await app.tick();
    assert.equal(app.login?.login?.state, "waiting");
    await app.manager.finishLogin("https://wrong.test");
    assert.equal(app.login?.problem, "Not that address.");
    assert.equal(app.login?.sending, false);
    status = 404;
    await app.tick();
    assert.equal(app.login?.login?.state, "failed");
  });

  it("ends a sign-in whose dialog was closed before Muse answered", async () => {
    const cancelled: string[] = [];
    let answer!: (login: McpLogin) => void;
    const app = setup({
      startMcpLogin: () => new Promise((done) => (answer = done)),
      cancelMcpLogin: async (id) => void cancelled.push(id),
    });
    const work = app.manager.beginLogin(scope, "x");
    app.manager.closeLogin();
    answer({ id: "7", name: "x", state: "waiting", url: "https://auth.test/", paste: false, message: null });
    await work;
    assert.equal(app.login, null);
    assert.deepEqual(cancelled, ["7"]);
  });

  it("says which server the kept values of an edit belong to", async () => {
    const sent: unknown[] = [];
    const app = setup({
      updateMcpServer: async (_scope, name, _server, revision) => {
        sent.push(name, revision);
        return listing([]);
      },
    });
    const old = server("a", { revision: "7" });
    assert.equal(await app.manager.save(scope, { ...mcpInputOf(draftOfServer(old)), name: "b" }, { edit: old }), null);
    assert.deepEqual(sent, ["a", "7"]);
  });

  it("hands the form what went wrong instead of a toast", async () => {
    const app = setup({
      addMcpServer: async () => {
        throw new HeliconError("There is already a server called a.", 400);
      },
    });
    assert.equal(await app.manager.save(scope, mcpInputOf({ ...emptyMcpDraft(), name: "a", command: "npx" }), null), "There is already a server called a.");
    assert.deepEqual(app.toasts, []);
  });
});
