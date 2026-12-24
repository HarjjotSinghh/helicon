import { errorMessage, type HeliconClient } from "../client.js";
import type { McpListing, McpOrigin, McpScope, McpServer, McpServerInput } from "../types.js";
import { blankMcpScope, mcpBusyKey, mcpCheckDue, mcpKey, type McpLoginState, type McpScopeState } from "./mcp.js";
import type { AppState, Toast } from "./store.js";

/** What the manager needs from the controller around it. */
export interface McpHost {
  client: HeliconClient;
  state(): AppState;
  update(fn: (state: AppState) => AppState): void;
  toast(tone: Toast["tone"], title: string, detail?: string): void;
  setBusy(key: string, on: boolean): void;
  schedule(fn: () => void, ms: number): unknown;
  cancel(handle: unknown): void;
  now(): number;
}

const LOGIN_POLL_MS = 1500;

/** The MCP servers page's work: listing, checking, changing and signing in. */
export class McpManager {
  /** Bumped by everything that asks for a scope's list, so only the latest answer lands. */
  private readonly revs = new Map<string, number>();
  /** Scopes whose servers changed while a check was running, which that check may have missed. */
  private readonly recheck = new Set<string>();
  private readonly checks = new Map<string, Promise<void>>();
  /** The last change to each scope. Changes queue behind each other, so quick opposite flips land in order. */
  private readonly changes = new Map<string, Promise<unknown>>();
  private loginRev = 0;
  private loginPoll: unknown = null;

  constructor(private readonly host: McpHost) {}

  dispose(): void {
    this.loginRev += 1;
    this.stopPoll();
  }

  private patch(scope: McpScope, change: Partial<McpScopeState> | ((state: McpScopeState) => Partial<McpScopeState>)): void {
    const key = mcpKey(scope);
    this.host.update((s) => {
      const current = s.mcp[key] ?? blankMcpScope(scope);
      return { ...s, mcp: { ...s.mcp, [key]: { ...current, ...(typeof change === "function" ? change(current) : change) } } };
    });
  }

  private bump(scope: McpScope): () => boolean {
    const key = mcpKey(scope);
    const rev = (this.revs.get(key) ?? 0) + 1;
    this.revs.set(key, rev);
    return () => this.revs.get(key) === rev;
  }

  private listing(scope: McpScope): McpListing | null {
    return this.host.state().mcp[mcpKey(scope)]?.listing ?? null;
  }

  /** Shows a scope: reads its list, then starts a check when the last one is missing or old. */
  async open(scope: McpScope): Promise<void> {
    const listing = await this.load(scope);
    if (listing && mcpCheckDue(listing, this.host.now())) {
      await this.check(scope);
    }
  }

  async load(scope: McpScope): Promise<McpListing | null> {
    const latest = this.bump(scope);
    this.patch(scope, { loading: true });
    try {
      // A list read before a change is saved would show the old one again.
      await this.changes.get(mcpKey(scope));
      const listing = await this.host.client.listMcpServers(scope);
      if (latest()) {
        this.patch(scope, { listing, loading: false, error: null });
      }
      return listing;
    } catch (error) {
      if (latest()) {
        this.patch(scope, { loading: false, error: errorMessage(error) });
      }
      return null;
    }
  }

  /** Reads other agents' settings for servers to copy. */
  async loadFound(scope: McpScope): Promise<void> {
    this.patch(scope, { foundError: null });
    try {
      const { servers, failed } = await this.host.client.listAgentMcpServers(scope);
      this.patch(scope, { found: servers, foundFailed: failed });
    } catch (error) {
      this.patch(scope, { foundError: errorMessage(error) });
    }
  }

  /** Starts every server once. Asked again while that runs, it goes round once more, and both callers wait for that. */
  check(scope: McpScope): Promise<void> {
    const key = mcpKey(scope);
    let work = this.checks.get(key);
    if (work) {
      this.recheck.add(key);
    } else {
      work = this.runCheck(scope, key);
      this.checks.set(key, work);
    }
    return work;
  }

  private async runCheck(scope: McpScope, key: string): Promise<void> {
    this.patch(scope, { checking: true, checkError: null });
    let checkError: string | null;
    do {
      this.recheck.delete(key);
      checkError = null;
      try {
        const check = await this.host.client.checkMcpServers(scope);
        // A check from before a change knows nothing about the server that changed.
        if (!this.recheck.has(key)) {
          this.patch(scope, ({ listing }) => ({ listing: listing && { ...listing, check } }));
        }
      } catch (error) {
        checkError = errorMessage(error);
      }
    } while (this.recheck.has(key));
    this.checks.delete(key);
    this.patch(scope, { checking: false, checkError });
  }

  private mutate(scope: McpScope, run: () => Promise<McpListing>): Promise<McpListing> {
    const latest = this.bump(scope);
    const key = mcpKey(scope);
    const work = (this.changes.get(key) ?? Promise.resolve()).then(run).then((listing) => {
      if (latest()) {
        this.patch(scope, { listing, loading: false, error: null });
      }
      return listing;
    });
    this.changes.set(key, work.catch(() => undefined));
    return work;
  }

  /** The switch moves at once and goes back if Muse's settings could not be changed. */
  async setEnabled(scope: McpScope, name: string, enabled: boolean): Promise<void> {
    this.patch(scope, ({ listing }) => ({
      listing: listing && { ...listing, servers: listing.servers.map((server) => (server.name === name ? { ...server, enabled } : server)) },
    }));
    try {
      await this.mutate(scope, () => this.host.client.setMcpServerEnabled(scope, name, enabled));
    } catch (error) {
      this.host.toast("error", `Couldn't turn ${enabled ? "on" : "off"} ${name}`, errorMessage(error));
      await this.load(scope);
      return;
    }
    if (enabled) {
      await this.check(scope);
    }
  }

  /** Adds or saves a server. Returns what went wrong, for the form to show, or null. */
  async save(
    scope: McpScope,
    server: McpServerInput,
    target: { edit: Pick<McpServer, "name" | "revision"> } | { from: McpOrigin } | null,
  ): Promise<string | null> {
    const edit = target && "edit" in target ? target.edit : null;
    try {
      await this.mutate(scope, () =>
        edit !== null
          ? this.host.client.updateMcpServer(scope, edit.name, server, edit.revision)
          : this.host.client.addMcpServer(scope, server, target && "from" in target ? target.from : undefined),
      );
    } catch (error) {
      return errorMessage(error);
    }
    this.host.toast("success", `${edit !== null ? "Saved" : "Added"} ${server.name}`);
    void this.settle(scope, server.name, edit === null);
    return null;
  }

  /** Checks a server that was just saved. A new one that turns out to need a sign-in goes straight to it. */
  private async settle(scope: McpScope, name: string, added: boolean): Promise<void> {
    if (!this.listing(scope)?.servers.some((server) => server.name === name && server.enabled)) {
      return;
    }
    await this.check(scope);
    const { route, mcpLogin } = this.host.state();
    if (added && route.kind === "mcp" && !mcpLogin && this.listing(scope)?.check?.statuses[name]?.state === "needs-login") {
      await this.beginLogin(scope, name);
    }
  }

  async remove(scope: McpScope, name: string): Promise<boolean> {
    return this.act(scope, name, () => this.host.client.removeMcpServer(scope, name), `Removed ${name}`, `Couldn't remove ${name}`);
  }

  async logout(scope: McpScope, name: string): Promise<void> {
    if (await this.act(scope, name, () => this.host.client.logoutMcpServer(scope, name), `Signed out of ${name}`, `Couldn't sign out of ${name}`)) {
      await this.check(scope);
    }
  }

  private async act(scope: McpScope, name: string, run: () => Promise<McpListing>, done: string, failed: string): Promise<boolean> {
    const busy = mcpBusyKey(scope, name);
    this.host.setBusy(busy, true);
    try {
      const { notice } = await this.mutate(scope, run);
      this.host.toast(notice ? "info" : "success", done, notice);
      return true;
    } catch (error) {
      this.host.toast("error", failed, errorMessage(error));
      void this.load(scope);
      return false;
    } finally {
      this.host.setBusy(busy, false);
    }
  }

  // ---------------------------------------------------------------- signing in

  private setLogin(change: (login: McpLoginState) => McpLoginState | null): void {
    this.host.update((s) => (s.mcpLogin ? { ...s, mcpLogin: change(s.mcpLogin) } : s));
  }

  /** Opens the sign-in dialog and asks Muse for the address. The dialog is up before Muse answers. */
  async beginLogin(scope: McpScope, name: string): Promise<void> {
    this.stopPoll();
    const rev = ++this.loginRev;
    this.host.update((s) => ({ ...s, mcpLogin: { scope, name, login: null, sending: false, problem: null } }));
    try {
      const login = await this.host.client.startMcpLogin(scope, name);
      if (rev !== this.loginRev) {
        // Closed while Muse was starting: nobody is left to finish it.
        void this.host.client.cancelMcpLogin(login.id).catch(() => undefined);
        return;
      }
      this.onLogin(login, rev);
    } catch (error) {
      if (rev === this.loginRev) {
        this.setLogin((state) => ({ ...state, login: { id: "", name, state: "failed", url: "", paste: false, message: errorMessage(error) } }));
      }
    }
  }

  private onLogin(login: NonNullable<McpLoginState["login"]>, rev: number): void {
    const { scope, name } = this.host.state().mcpLogin ?? {};
    if (login.state === "done" && scope && name) {
      this.host.update((s) => ({ ...s, mcpLogin: null }));
      this.host.toast("success", `Signed in to ${name}`);
      void this.load(scope).then(() => this.check(scope));
      return;
    }
    this.setLogin((state) => ({ ...state, login }));
    if (login.state === "waiting") {
      this.stopPoll();
      this.loginPoll = this.host.schedule(() => void this.pollLogin(login.id, rev), LOGIN_POLL_MS);
    }
  }

  private async pollLogin(id: string, rev: number): Promise<void> {
    this.loginPoll = null;
    let login;
    try {
      login = await this.host.client.mcpLogin(id);
    } catch (error) {
      const known = this.host.state().mcpLogin?.login;
      if (rev !== this.loginRev || !known) {
        return;
      }
      // A server that is away for a moment is asked again; one that forgot the sign-in ended it.
      login = (error as { status?: unknown }).status === 404 ? { ...known, state: "failed" as const, message: errorMessage(error) } : known;
    }
    if (rev === this.loginRev) {
      this.onLogin(login, rev);
    }
  }

  /** Hands over the address the browser ended on, when it could not reach Muse by itself. */
  async finishLogin(address: string): Promise<void> {
    const id = this.host.state().mcpLogin?.login?.id;
    if (!id) {
      return;
    }
    const rev = this.loginRev;
    this.setLogin((state) => ({ ...state, sending: true, problem: null }));
    try {
      const login = await this.host.client.finishMcpLogin(id, address);
      if (rev === this.loginRev) {
        this.onLogin(login, rev);
      }
    } catch (error) {
      if (rev === this.loginRev) {
        this.setLogin((state) => ({ ...state, sending: false, problem: errorMessage(error) }));
      }
    }
  }

  closeLogin(): void {
    const login = this.host.state().mcpLogin?.login;
    this.loginRev += 1;
    this.stopPoll();
    this.host.update((s) => ({ ...s, mcpLogin: null }));
    if (login?.state === "waiting") {
      void this.host.client.cancelMcpLogin(login.id).catch(() => undefined);
    }
  }

  private stopPoll(): void {
    if (this.loginPoll !== null) {
      this.host.cancel(this.loginPoll);
      this.loginPoll = null;
    }
  }
}
