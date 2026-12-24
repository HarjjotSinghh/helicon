import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionManager, type CommandConnection } from "@helicon/daemon";
import {
  McpInputError,
  launchOf,
  maskText,
  mcpListError,
  parseMcpInput,
  parseMcpList,
  readServerEntry,
  serverEntry,
  withServerEnabled,
  withServerEntry,
  type McpRow,
  type McpServer,
} from "./mcp.js";
import { readAgentMcpServers, type AgentMcpContext, type AgentMcpServer } from "./agentMcp.js";
import { McpFileChanged, type McpLoginChild, type McpPlace, type RunResult } from "./mcpPlace.js";
import { stripAnsiCodes } from "./ssh.js";

/** A failure the page can show as it is. */
export class McpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type McpState = "ready" | "failed" | "needs-login" | "withheld";

export interface McpStatus {
  state: McpState;
  detail: string | null;
}

/** What starting every server once found out. */
export interface McpCheck {
  at: number;
  /** Muse holds servers back in a folder nobody told it to trust. */
  untrusted: boolean;
  /** Set when the check itself could not run; the statuses are then the last known ones. */
  error: string | null;
  statuses: Record<string, McpStatus>;
}

export interface McpListing {
  servers: McpServer[];
  /** Where this Muse runs, for people. */
  where: string;
  /** Whether other agents' servers can be offered here. */
  agents: boolean;
  check: McpCheck | null;
  /** What did not go along with the change just made, for people. */
  notice?: string;
}

export interface McpLoginView {
  id: string;
  name: string;
  state: "waiting" | "done" | "failed";
  url: string;
  /** The sign-in only finishes once the address the browser ends on is pasted back. */
  paste: boolean;
  message: string | null;
}

interface Login extends McpLoginView {
  place: McpPlace;
  cwd: string;
  child: McpLoginChild;
  output: string;
  timer: NodeJS.Timeout | null;
  /** Resolves once its process is gone, after which it can no longer save a sign-in. */
  closed: Promise<void>;
  /** Ends it once, and answers whoever still waits for its address. */
  settle: (state: "done" | "failed", message: string | null) => void;
}

/** A Muse host started only to see which servers come up. */
export interface McpProbe {
  connection: CommandConnection;
  /** The folder as that Muse sees it. */
  workspaceRoot: string;
  close(): Promise<void>;
}

export interface McpDeps {
  place(cwd: string, accountId: string | null): Promise<McpPlace>;
  /** Starts a host for a check. `trusted` marks the empty folder made for it, in which there is nothing to distrust. */
  probe(cwd: string, accountId: string | null, trusted: boolean): Promise<McpProbe>;
  /** Settings changed. `cwd` is set when only that project's threads are affected. */
  changed(place: McpPlace, cwd: string | null): void;
  agents: AgentMcpContext;
  pollMs?: number;
  checkTimeoutMs?: number;
  loginTimeoutMs?: number;
  loginStopMs?: number;
}

const CHECK_POLL_MS = 300;
const CHECK_TIMEOUT_MS = 45_000;
/** For questions a Muse that is up answers from memory. */
const ANSWER_TIMEOUT_MS = 15_000;
const LOGIN_URL_TIMEOUT_MS = 30_000;
const LOGIN_TIMEOUT_MS = 10 * 60_000;
/** How long a change waits for a stopped sign-in to be gone, before and again after forcing it. */
const LOGIN_STOP_MS = 3_000;
/** Finished sign-ins kept so the page can still read how they ended. */
const LOGINS_KEPT = 20;
/** The user's own settings file, which every project uses. */
const OWN = { source: "user", file: null } as const;
/** Muse keeps sign-ins with the user's own settings, also those for a project's servers. */
const SIGN_IN = { source: "user" } as const;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function rows(value: unknown, key: string): Record<string, unknown>[] {
  const list = asRecord(value)?.[key];
  return Array.isArray(list) ? list.map(asRecord).filter((entry) => entry !== null) : [];
}

/** `work`, or an error once it has taken `ms`. */
async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Muse Code did not answer in time.")), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Each server's status, from the host's inventory and the notices it wrote while starting. */
export function readStatuses(inventory: unknown, notices: unknown): Pick<McpCheck, "untrusted" | "statuses"> {
  const said = rows(notices, "notices").flatMap((notice) => (typeof notice["text"] === "string" ? [notice["text"]] : []));
  const statuses: Record<string, McpStatus> = {};
  for (const row of rows(inventory, "servers")) {
    const name = row["name"];
    if (typeof name !== "string") {
      continue;
    }
    const about = said.filter((text) => new RegExp(`(^|[^\\w.-])${escaped(name)}($|[^\\w.-]|\\.(\\s|$))`).test(text));
    let status: McpStatus;
    if (row["state"] === "connected") {
      status = { state: "ready", detail: null };
    } else if (row["state"] === "withheld") {
      status = { state: "withheld", detail: null };
    } else if (about.some((text) => /requires an? (?:OAuth )?sign-?in|muse mcp login/i.test(text))) {
      status = { state: "needs-login", detail: null };
    } else {
      const reason = typeof row["error"] === "string" && row["error"] ? row["error"] : (about[0] ?? null);
      status = { state: "failed", detail: reason === null ? null : maskText(reason) };
    }
    Object.defineProperty(statuses, name, { value: status, enumerable: true, configurable: true, writable: true });
  }
  return {
    untrusted: Object.values(statuses).some((status) => status.state === "withheld") && said.some((text) => /untrusted/i.test(text)),
    statuses,
  };
}

/** The sign-in address in what `muse mcp login` printed so far, once its line is complete. */
export function loginUrl(output: string): string | null {
  const urls = [...stripAnsiCodes(output).matchAll(/(https?:\/\/\S+)\s/g)].map((match) => match[1]!);
  return urls.find((url) => URL.canParse(url) && new URL(url).searchParams.has("redirect_uri")) ?? null;
}

/** The address a sign-in ends on, if that is what was pasted. Anything else must not be fetched or passed on. */
export function loginAnswer(authorizeUrl: string, pasted: string): URL | null {
  const expected = new URL(authorizeUrl).searchParams.get("redirect_uri");
  const text = pasted.trim();
  if (!expected || !URL.canParse(expected) || !URL.canParse(text)) {
    return null;
  }
  const wanted = new URL(expected);
  const given = new URL(text);
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(given.hostname) && given.protocol === "http:";
  const same = given.origin === wanted.origin && given.pathname === wanted.pathname && !given.username && !given.password;
  return loopback && same && (given.searchParams.has("code") || given.searchParams.has("error")) ? given : null;
}

function lastLine(output: string): string | null {
  const lines = stripAnsiCodes(output)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length ? maskText(lines[lines.length - 1]!) : null;
}

export class McpService {
  private readonly checks = new Map<string, McpCheck>();
  /** Checks under way, with the servers that changed since each began: what it finds out about those is out of date. */
  private readonly checking = new Map<string, { work: Promise<McpCheck>; outdated: Set<string> }>();
  private readonly probes = new Set<McpProbe>();
  private readonly logins = new Map<string, Login>();
  /** Every sign-in whose process has not ended, also those no longer kept in `logins`. */
  private readonly running = new Set<Login>();
  /** Servers being changed or signed out, with how many times at once. A sign-in started meanwhile could be for the old one. */
  private readonly changing = new Map<string, number>();
  /** Writes to one settings file wait for each other. A project's file is the same for every account. */
  private readonly writes = new Map<string, Promise<unknown>>();
  private closed = false;

  constructor(private readonly deps: McpDeps) {}

  async list(cwd: string, accountId: string | null): Promise<McpListing> {
    const place = await this.deps.place(cwd, accountId);
    return this.listAt(place, cwd);
  }

  private async listAt(place: McpPlace, cwd: string): Promise<McpListing> {
    const servers = await this.rows(place, cwd);
    const files = new Map(
      await Promise.all([...new Set(servers.map(({ file }) => file))].map(async (file) => [file, await place.read(file).catch(() => null)] as const)),
    );
    return {
      servers: servers.map(({ file, ...server }) => ({ ...server, ...savedLaunch(files.get(file) ?? null, server.name) })),
      where: place.label,
      agents: place.direct,
      check: this.checks.get(checkKey(place, cwd)) ?? null,
    };
  }

  private async rows(place: McpPlace, cwd: string): Promise<McpRow[]> {
    const result = await place.muse(["mcp", "list", ...(cwd ? [] : ["--user"]), "--json"]);
    const servers = parseMcpList(result.stdout);
    if (servers) {
      return servers;
    }
    if (result.missing || result.exitCode === 127) {
      throw new McpError(503, "Could not run Muse Code to list its MCP servers. Check that `muse` runs in a terminal.");
    }
    const reason = mcpListError(result.stdout);
    if (reason) {
      throw new McpError(422, reason);
    }
    // Exit 2 is Muse refusing its arguments: a version from before `muse mcp`.
    throw new McpError(502, result.exitCode === 2 ? "This version of Muse Code cannot list MCP servers. Update Muse Code and try again." : failure(result, "Muse Code could not list its MCP servers."));
  }

  private async row(place: McpPlace, cwd: string, name: string): Promise<McpRow> {
    const row = (await this.rows(place, cwd)).find((server) => server.name === name);
    if (!row) {
      throw new McpError(404, `Muse Code no longer has a server called ${name}.`);
    }
    return row;
  }

  /** Changes a settings file, once more from the start if something else wrote to it in between. */
  private async edit(place: McpPlace, cwd: string, row: Pick<McpRow, "source" | "file">, names: string[], change: (text: string | null) => string): Promise<void> {
    const { file } = row;
    const key = file === null ? place.key : `file:${file}`;
    const before = this.writes.get(key) ?? Promise.resolve();
    const work = before.then(async () => {
      for (let attempt = 0; ; attempt++) {
        const text = await place.read(file);
        const next = change(text);
        if (next === text) {
          return;
        }
        try {
          await place.write(file, text, next);
          return;
        } catch (error) {
          if (!(error instanceof McpFileChanged)) {
            // A connection that drops after the file was replaced fails just like one that drops before.
            this.settingsChanged(place, cwd, row, names);
            throw error;
          }
          if (attempt === 1) {
            throw new McpError(409, "Something else is changing the settings file. Try again in a moment.");
          }
        }
      }
    });
    this.writes.set(key, work.catch(() => undefined));
    await work;
  }

  private async changed(place: McpPlace, cwd: string, row: Pick<McpRow, "source">, names: string[]): Promise<McpListing> {
    this.settingsChanged(place, cwd, row, names);
    return this.listAt(place, cwd);
  }

  /** What was known about these servers no longer holds where they are shared: every project of one Muse, or one project with every login. */
  private settingsChanged(place: McpPlace, cwd: string, row: Pick<McpRow, "source">, names: string[]): void {
    const shares = (key: string) => (row.source === "project" ? key.endsWith(`\n${cwd}`) : key.startsWith(`${place.key}\n`));
    for (const [key, check] of this.checks) {
      if (shares(key)) {
        this.checks.set(key, without(check, names));
      }
    }
    for (const [key, { outdated }] of this.checking) {
      if (shares(key)) {
        names.forEach((name) => outdated.add(name));
      }
    }
    this.deps.changed(place, row.source === "project" ? cwd : null);
  }

  /** Adds a server to the user's own settings. `from` copies what was masked from another agent's config. */
  async add(cwd: string, accountId: string | null, body: Record<string, unknown>, from: Record<string, unknown> | null): Promise<McpListing> {
    const place = await this.deps.place(cwd, accountId);
    const input = parseMcpInput(body);
    const previous = from ? await this.agentEntry(place, from) : null;
    await this.edit(place, cwd, OWN, [input.name], (text) => {
      if (readServerEntry(text, input.name)) {
        throw new McpInputError(`There is already a server called ${input.name}.`);
      }
      return withServerEntry(text, input.name, serverEntry(input, previous), "user");
    });
    return this.changed(place, cwd, OWN, [input.name]);
  }

  private async agentEntry(place: McpPlace, from: Record<string, unknown>): Promise<Record<string, unknown>> {
    const { servers } = place.direct ? await readAgentMcpServers(this.deps.agents) : { servers: [] };
    const found = servers.find(
      (server) =>
        server.agent === from["agent"] &&
        server.name === from["name"] &&
        server.project === (from["project"] ?? null) &&
        server.revision === from["revision"],
    );
    if (!found) {
      throw new McpError(409, "That server changed in the other agent's settings, or is no longer there. Close this form and add it again.");
    }
    return { args: found.rawArgs, url: found.rawUrl };
  }

  /** Replaces one of the user's own servers. Values the page was not shown are kept, as long as `revision` still fits. */
  async update(cwd: string, accountId: string | null, name: string, body: Record<string, unknown>, revision: unknown): Promise<McpListing> {
    const place = await this.deps.place(cwd, accountId);
    const input = parseMcpInput(body);
    const keeps = "keep" in input.url || input.args.some((arg) => "keep" in arg);
    const row = await this.row(place, cwd, name);
    if (row.source !== "user") {
      throw new McpError(400, `${name} comes from this project's .mcp.json. Edit it there.`);
    }
    // A sign-in for the old address says nothing about the new one.
    const release = await this.holdLogins(place, name, `${name} was changed, so its sign-in was stopped. Start it again.`);
    await this.edit(place, cwd, OWN, [name, input.name], (text) => {
      const previous = readServerEntry(text, name);
      if (!previous) {
        throw new McpError(404, `Muse Code no longer has a server called ${name}.`);
      }
      // Kept arguments go by position, which means nothing once the saved ones have moved.
      if (keeps && launchOf(previous).revision !== revision) {
        throw new McpError(409, `${name} changed since this form was opened. Close it and open it again.`);
      }
      if (input.name !== name && readServerEntry(text, input.name)) {
        throw new McpInputError(`There is already a server called ${input.name}.`);
      }
      const rest = input.name === name ? text : withServerEntry(text, name, null, "user");
      return withServerEntry(rest, input.name, serverEntry(input, previous), "user");
    }).finally(release);
    return this.changed(place, cwd, row, [name, input.name]);
  }

  async setEnabled(cwd: string, accountId: string | null, name: string, enabled: boolean): Promise<McpListing> {
    const place = await this.deps.place(cwd, accountId);
    const row = await this.row(place, cwd, name);
    await this.edit(place, cwd, row, [name], (text) => {
      const next = withServerEnabled(text, name, enabled, row.source);
      if (next === null) {
        throw new McpError(409, `${name} is not in the settings file Muse Code names for it, so Helicon left it as it is.`);
      }
      return next;
    });
    return this.changed(place, cwd, row, [name]);
  }

  async remove(cwd: string, accountId: string | null, name: string): Promise<McpListing> {
    const place = await this.deps.place(cwd, accountId);
    const row = await this.row(place, cwd, name);
    const saved = (text: string | null) => JSON.stringify(readServerEntry(text, name));
    const chosen = saved(await place.read(row.file));
    let signedOut: boolean | null = null;
    /** Whether the server is still there to remove. One that was changed since is not the one that was chosen. */
    const present = (text: string | null) => {
      const now = saved(text);
      if (now !== "null" && now !== chosen) {
        const kept = signedOut ? "kept, but it is signed out now" : "kept";
        throw new McpError(409, `${name} changed while it was being removed, so it was ${kept}. Remove it again if it should still go.`);
      }
      return now !== "null";
    };
    // A stored sign-in serves every project, so signing out has to stop the ones waiting in the others as well.
    const signedIn = (server: McpRow | undefined) => server?.auth === "logged-in" && !name.startsWith("-");
    let signsOut = signedIn(row);
    const reason = `${name} was removed, so its sign-in was stopped.`;
    const holds = [await this.holdLogins(place, name, reason, row.source === "project" && !signsOut ? cwd : null)];
    try {
      if (!signsOut && row.auth === "logged-out") {
        // A sign-in can still save itself while it is being stopped.
        signsOut = signedIn((await this.rows(place, cwd)).find((server) => server.name === name));
        if (signsOut) {
          holds.push(await this.holdLogins(place, name, reason));
        }
      }
      if (signsOut) {
        present(await place.read(row.file));
        // The stored sign-in goes with the server. One that will not go is no reason to keep the server.
        signedOut = (await place.muse(["mcp", "logout", name])).exitCode === 0;
        // Other projects may use this sign-in too, whatever becomes of the edit below.
        this.settingsChanged(place, cwd, SIGN_IN, [name]);
      }
      await this.edit(place, cwd, row, [name], (text) => (present(text) ? withServerEntry(text, name, null, row.source) : (text ?? "")));
    } finally {
      holds.forEach((release) => release());
    }
    const listing = await this.changed(place, cwd, row, [name]);
    return signedOut !== false ? listing : { ...listing, notice: "Muse Code could not sign out of it. To try again, add the server back under the same name." };
  }

  async logout(cwd: string, accountId: string | null, name: string): Promise<McpListing> {
    const place = await this.deps.place(cwd, accountId);
    await this.row(place, cwd, name);
    const command = ["mcp", "logout", ...commandName(name)];
    const release = await this.holdLogins(place, name, `${name} was signed out, so this sign-in was stopped.`);
    const result = await place.muse(command).finally(release);
    if (result.exitCode !== 0) {
      throw new McpError(502, failure(result, `Muse Code could not sign out of ${name}.`));
    }
    return this.changed(place, cwd, SIGN_IN, [name]);
  }

  async agentServers(cwd: string, accountId: string | null): Promise<{ servers: AgentMcpServer[]; failed: string[] }> {
    if (!(await this.deps.place(cwd, accountId)).direct) {
      return { servers: [], failed: [] };
    }
    const { servers, failed } = await readAgentMcpServers(this.deps.agents);
    return { servers: servers.map(({ rawArgs: _args, rawUrl: _url, ...server }) => server), failed };
  }

  /** Starts every enabled server once to see which come up. One check runs at a time for each place and project. */
  async check(cwd: string, accountId: string | null): Promise<McpCheck> {
    const place = await this.deps.place(cwd, accountId);
    const key = checkKey(place, cwd);
    const running = this.checking.get(key);
    if (running) {
      return running.work;
    }
    const outdated = new Set<string>();
    const work = this.runCheck(cwd, accountId)
      .catch((error: unknown): McpCheck => {
        const message = maskText(error instanceof Error ? error.message : String(error));
        return { at: Date.now(), untrusted: false, statuses: {}, ...this.checks.get(key), error: message };
      })
      .then((found) => {
        const check = without(found, outdated);
        this.checks.set(key, check);
        return check;
      })
      .finally(() => this.checking.delete(key));
    this.checking.set(key, { work, outdated });
    return work;
  }

  private async runCheck(cwd: string, accountId: string | null): Promise<McpCheck> {
    // Without a project there is no folder to look in, and an empty one brings no `.mcp.json` of its own.
    const empty = cwd ? null : await mkdtemp(join(tmpdir(), "helicon-mcp-"));
    let probe: McpProbe | null = null;
    try {
      probe = await this.deps.probe(cwd || empty!, accountId, empty !== null);
      this.probes.add(probe);
      const { connection } = probe;
      const limit = this.deps.checkTimeoutMs ?? CHECK_TIMEOUT_MS;
      const ask = (method: string, params: Record<string, unknown>) =>
        within(Math.min(limit, ANSWER_TIMEOUT_MS), connection.request ? connection.request(method, params) : connection.command(method, params));
      const { sessionId } = await within(limit, new SessionManager(connection).startSession({ workspaceRoot: probe.workspaceRoot }));
      const deadline = Date.now() + limit;
      let notices: unknown;
      for (;;) {
        notices = await ask("mcpServer/readStartupNotices", { sessionId });
        if (asRecord(notices)?.["settled"] === true || Date.now() > deadline || this.closed) {
          break;
        }
        await new Promise((done) => setTimeout(done, this.deps.pollMs ?? CHECK_POLL_MS));
      }
      const inventory = await ask("mcpServer/readInventory", { sessionId });
      return { at: Date.now(), error: null, ...readStatuses(inventory, notices) };
    } finally {
      if (probe) {
        this.probes.delete(probe);
        await probe.close().catch(() => undefined);
      }
      if (empty) {
        await rm(empty, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  }

  /** Starts signing in to a server and resolves once Muse has printed the address to open. */
  async login(cwd: string, accountId: string | null, name: string): Promise<McpLoginView> {
    const place = await this.deps.place(cwd, accountId);
    const row = await this.row(place, cwd, name);
    if (row.transport !== "http") {
      throw new McpError(400, `${name} runs as a command, so there is nothing to sign in to.`);
    }
    commandName(name);
    const refuseWhileChanging = () => {
      if (this.changing.has(serverKey(place, name))) {
        throw new McpError(409, `${name} is being changed right now. Try signing in again in a moment.`);
      }
    };
    refuseWhileChanging();
    // The one it replaces could still save itself over this one. Another may have started during the wait.
    for (let older = this.stopLogins(place, name); older.length; older = this.stopLogins(place, name)) {
      await this.ended(older).catch(() => {
        throw new McpError(409, `The last sign-in to ${name} has not stopped yet. Try again in a moment.`);
      });
    }
    refuseWhileChanging();
    if (this.closed) {
      throw new McpError(503, "Helicon is closing.");
    }
    const { child, headless } = place.login(name);
    const closed = new Promise<void>((done) => {
      child.on("close", () => done());
      // An error is also how a signal that could not be sent is told, with the process still there.
      child.on("error", () => child.pid === undefined && done());
    });
    const login: Login = { id: randomUUID(), name, state: "waiting", url: "", paste: headless, message: null, place, cwd, child, output: "", timer: null, closed, settle: () => undefined };
    this.logins.set(login.id, login);
    this.running.add(login);
    void closed.then(() => this.running.delete(login));
    for (const id of [...this.logins.keys()].slice(0, -LOGINS_KEPT)) {
      this.cancelLogin(id);
      this.logins.delete(id);
    }
    return new Promise((resolvePromise, reject) => {
      const settle = (state: "done" | "failed", message: string | null) => {
        if (login.state !== "waiting") {
          return;
        }
        login.state = state;
        login.message = message;
        clearTimeout(login.timer ?? undefined);
        if (state === "done") {
          this.settingsChanged(place, cwd, SIGN_IN, [name]);
        }
        if (login.url || state === "done") {
          resolvePromise(view(login));
        } else {
          this.logins.delete(login.id);
          reject(new McpError(502, message ?? `Muse Code could not start signing in to ${name}.`));
        }
      };
      login.settle = settle;
      const expire = (after: number, message: string) => {
        clearTimeout(login.timer ?? undefined);
        login.timer = setTimeout(() => {
          settle("failed", message);
          child.kill();
        }, after);
        login.timer.unref?.();
      };
      expire(LOGIN_URL_TIMEOUT_MS, "Muse Code did not give a sign-in address in time.");
      const onData = (chunk: unknown) => {
        login.output = `${login.output}${String(chunk)}`.slice(-16_384);
        const url = login.url ? null : loginUrl(login.output);
        if (url && login.state === "waiting") {
          login.url = url;
          expire(this.deps.loginTimeoutMs ?? LOGIN_TIMEOUT_MS, "The sign-in was not finished in time.");
          resolvePromise(view(login));
        }
      };
      child.stdout.on("data", onData);
      child.stderr.on("data", onData);
      child.stdin.on("error", () => undefined);
      child.on("error", (error) => settle("failed", error instanceof Error ? error.message : String(error)));
      child.on("close", (code) => settle(code === 0 ? "done" : "failed", code === 0 ? null : lastLine(login.output)));
    });
  }

  loginStatus(id: string): McpLoginView {
    const login = this.logins.get(id);
    if (!login) {
      throw new McpError(404, "That sign-in is no longer running. Start it again.");
    }
    return view(login);
  }

  /** Finishes a sign-in with the address the browser ended on, for a browser that could not reach Muse itself. */
  async finishLogin(id: string, pasted: string): Promise<McpLoginView> {
    const login = this.logins.get(id);
    if (!login || login.state !== "waiting") {
      return this.loginStatus(id);
    }
    const answer = loginAnswer(login.url, pasted);
    if (!answer) {
      throw new McpError(400, "That is not the address the sign-in ends on. Copy the whole address from the browser's address bar.");
    }
    if (login.paste) {
      login.child.stdin.write(`${answer.href}\n`);
    } else {
      // Muse is listening on this computer for exactly this request.
      await fetch(answer, { redirect: "manual", signal: AbortSignal.timeout(10_000) }).catch(() => {
        throw new McpError(502, "Muse Code stopped waiting for this sign-in. Start it again.");
      });
    }
    return view(login);
  }

  cancelLogin(id: string, reason = "The sign-in was cancelled."): void {
    const login = this.logins.get(id);
    if (login?.state === "waiting") {
      login.settle("failed", reason);
      login.child.kill();
    }
  }

  /** Stops the sign-ins still waiting for a server, in one project or, without `cwd`, everywhere its sign-in is used. */
  private stopLogins(place: McpPlace, name: string, reason?: string, cwd: string | null = null): Login[] {
    const found = [...this.running].filter((login) => login.name === name && login.place.key === place.key && (cwd === null || login.cwd === cwd));
    found.forEach((login) => this.cancelLogin(login.id, reason));
    return found;
  }

  /** Stops a server's sign-ins and refuses new ones until the returned function is called, so none outlives a change to it. */
  private async holdLogins(place: McpPlace, name: string, reason: string, cwd: string | null = null): Promise<() => void> {
    const key = serverKey(place, name);
    this.changing.set(key, (this.changing.get(key) ?? 0) + 1);
    const release = () => {
      const left = this.changing.get(key)! - 1;
      if (left) {
        this.changing.set(key, left);
      } else {
        this.changing.delete(key);
      }
    };
    try {
      await this.ended(this.stopLogins(place, name, reason, cwd));
    } catch {
      release();
      // It could still save itself after the change.
      throw new McpError(409, `The last sign-in to ${name} has not stopped yet, so nothing was changed. Try again in a moment.`);
    }
    return release;
  }

  /** Resolves once these stopped sign-ins have ended, by force if they take too long, and rejects if even that fails. */
  private async ended(stopped: Login[]): Promise<void> {
    const gone = async () => void (await within(this.deps.loginStopMs ?? LOGIN_STOP_MS, Promise.all(stopped.map((login) => login.closed))));
    await gone().catch(() => {
      stopped.forEach((login) => login.child.kill("SIGKILL"));
      return gone();
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const id of this.logins.keys()) {
      this.cancelLogin(id);
    }
    // One left running could still save a sign-in that the next Helicon knows nothing about.
    const signIns = this.ended([...this.running]).catch(() => undefined);
    await Promise.all([...this.probes].map((probe) => probe.close().catch(() => undefined)));
    await Promise.all([...this.checking.values()].map(({ work }) => work.catch(() => undefined)));
    await signIns;
  }
}

/**
 * How a server is reached as its settings file has it. Muse's own list trims arguments and hides the address of a
 * server that is off, so it only stands in when the file cannot be read.
 */
function savedLaunch(text: string | null, name: string): Partial<McpServer> {
  try {
    const entry = readServerEntry(text, name);
    return entry && (typeof entry["command"] === "string" || typeof entry["url"] === "string") ? launchOf(entry) : {};
  } catch {
    return {};
  }
}

function view(login: Login): McpLoginView {
  const { id, name, state, url, paste, message } = login;
  return { id, name, state, url, paste, message };
}

/** A check with nothing in it about these servers. */
function without(check: McpCheck, names: Iterable<string>): McpCheck {
  const statuses = { ...check.statuses };
  for (const name of names) {
    delete statuses[name];
  }
  return { ...check, statuses };
}

function checkKey(place: McpPlace, cwd: string): string {
  return `${place.key}\n${cwd}`;
}

function serverKey(place: McpPlace, name: string): string {
  return `${place.key}\n${name}`;
}

/** A name for Muse's command line, where one that starts with a dash would be read as an option. */
function commandName(name: string): [string] {
  if (name.startsWith("-")) {
    throw new McpError(400, `Muse Code's command line cannot take a server called ${name}. Rename it first.`);
  }
  return [name];
}

function failure(result: RunResult, fallback: string): string {
  const said = lastLine(result.stderr);
  return said ? `${fallback.replace(/\.$/, "")}: ${said}` : fallback;
}
