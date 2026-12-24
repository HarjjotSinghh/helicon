import type { AgentMcpServer, McpCheck, McpListing, McpLogin, McpScope, McpServer, McpServerInput, McpStatus } from "@helicon/ui";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const plain = (...args: string[]) => args.map((text) => ({ text, masked: false }));

const command = (name: string, run: string, args: McpServer["args"], more: Partial<McpServer> = {}): McpServer => ({
  name,
  enabled: true,
  required: false,
  transport: "stdio",
  command: run,
  args,
  url: null,
  urlMasked: false,
  env: [],
  headers: [],
  source: "user",
  auth: "none",
  revision: "",
  ...more,
});

const address = (name: string, url: string, more: Partial<McpServer> = {}): McpServer => ({
  ...command(name, "", []),
  transport: "http",
  command: null,
  url,
  ...more,
});

const FOUND: AgentMcpServer[] = [
  { agent: "claude", name: "context7", project: null, transport: "http", supported: true, enabled: true, command: null, args: [], url: "https://mcp.context7.com/mcp", urlMasked: false, values: [], revision: "" },
  { agent: "claude", name: "playwright", project: null, transport: "stdio", supported: true, enabled: true, command: "npx", args: plain("-y", "@playwright/mcp@latest"), url: null, urlMasked: false, values: [], revision: "" },
  { agent: "codex", name: "sentry", project: null, transport: "http", supported: true, enabled: true, command: null, args: [], url: "https://mcp.sentry.dev/mcp", urlMasked: false, values: [{ name: "Authorization", text: "" }], revision: "" },
  { agent: "cursor", name: "old-search", project: null, transport: "http", supported: false, enabled: true, command: null, args: [], url: "https://search.example.com/sse", urlMasked: false, values: [], revision: "" },
];

/** Demo mode's MCP servers: one of each state, kept in memory. */
export class DemoMcp {
  private servers: McpServer[] = [
    address("context7", "https://mcp.context7.com/mcp"),
    command("filesystem", "npx", plain("-y", "@modelcontextprotocol/server-filesystem", "~/code")),
    address("linear", "https://mcp.linear.app/mcp", { auth: "logged-out" }),
    address("notion", "https://mcp.notion.com/mcp", { auth: "logged-in" }),
    command("postgres", "uvx", [...plain("postgres-mcp", "--access-mode=restricted"), { text: "postgres://app:\u2022\u2022\u2022\u2022\u2022\u2022@localhost/app", masked: true }]),
    command("puppeteer", "npx", plain("-y", "@modelcontextprotocol/server-puppeteer"), { enabled: false }),
  ];
  private project: McpServer[] = [command("repo-tools", "node", plain("scripts/mcp.mjs"), { source: "project", env: ["REPO_TOKEN"] })];
  private statuses: Record<string, McpStatus> = {
    linear: { state: "needs-login", detail: null },
    postgres: { state: "failed", detail: "connection to server at localhost, port 5432 failed: Connection refused" },
  };
  private last: McpCheck | null = null;
  private login: McpLogin | null = null;
  private loginAt = 0;

  async list(scope: McpScope): Promise<McpListing> {
    // A project's server stands in for one of the user's with the same name.
    const project = scope.cwd ? this.project : [];
    const user = this.servers.filter((server) => !project.some(({ name }) => name === server.name));
    return { servers: [...project, ...user].map((server) => ({ ...server })), where: "this computer", agents: true, check: this.last };
  }

  async add(scope: McpScope, input: McpServerInput): Promise<McpListing> {
    if (this.servers.some((server) => server.name === input.name)) {
      throw new Error(`There is already a server called ${input.name}.`);
    }
    this.servers = [...this.servers, this.built(input, null)].sort((a, b) => a.name.localeCompare(b.name));
    return this.list(scope);
  }

  async update(scope: McpScope, name: string, input: McpServerInput): Promise<McpListing> {
    this.servers = this.servers.map((server) => (server.name === name ? this.built(input, server) : server));
    return this.list(scope);
  }

  private built(input: McpServerInput, before: McpServer | null): McpServer {
    const names = input.values.map((value) => value.name);
    const kept = before ? { enabled: before.enabled, required: before.required, auth: before.auth } : {};
    return input.transport === "http"
      ? address(input.name, typeof input.url === "string" ? input.url : (before?.url ?? ""), { ...kept, headers: names })
      : command(
          input.name,
          input.command,
          input.args.flatMap((arg) => (typeof arg === "string" ? plain(arg) : (before?.args.slice(arg.keep, arg.keep + 1) ?? []))),
          { ...kept, env: names },
        );
  }

  async setEnabled(scope: McpScope, name: string, enabled: boolean): Promise<McpListing> {
    this.change(scope, name, (servers) => servers.map((server) => (server.name === name ? { ...server, enabled } : server)));
    return this.list(scope);
  }

  /** Changes the list a name belongs to: the project's when a project is shown and has it, else the user's. */
  private change(scope: McpScope, name: string, next: (servers: McpServer[]) => McpServer[]): void {
    const list = scope.cwd && this.project.some((server) => server.name === name) ? "project" : "servers";
    this[list] = next(this[list]);
  }

  async remove(scope: McpScope, name: string): Promise<McpListing> {
    this.change(scope, name, (servers) => servers.filter((server) => server.name !== name));
    return this.list(scope);
  }

  async check(scope: McpScope): Promise<McpCheck> {
    await wait(1200);
    const { servers } = await this.list(scope);
    const statuses = Object.fromEntries(
      servers.filter((server) => server.enabled).map((server) => [server.name, Object.hasOwn(this.statuses, server.name) ? this.statuses[server.name]! : { state: "ready" as const, detail: null }]),
    );
    this.last = { at: Date.now(), untrusted: false, error: null, statuses };
    return this.last;
  }

  async agents(): Promise<{ servers: AgentMcpServer[]; failed: string[] }> {
    return { servers: FOUND, failed: [] };
  }

  async startLogin(name: string): Promise<McpLogin> {
    this.loginAt = Date.now();
    this.login = { id: "demo", name, state: "waiting", url: "https://example.com/", paste: false, message: null };
    return this.login;
  }

  async loginStatus(): Promise<McpLogin> {
    // Nobody signs in to a demo, so the browser's part finishes by itself.
    if (this.login?.state === "waiting" && Date.now() - this.loginAt > 5000) {
      return this.finishLogin();
    }
    return this.login ?? { id: "demo", name: "", state: "failed", url: "", paste: false, message: "That sign-in is no longer running. Start it again." };
  }

  async finishLogin(): Promise<McpLogin> {
    const login = this.login!;
    this.login = { ...login, state: "done" };
    delete this.statuses[login.name];
    this.servers = this.servers.map((server) => (server.name === login.name ? { ...server, auth: "logged-in" } : server));
    return this.login;
  }

  async logout(scope: McpScope, name: string): Promise<McpListing> {
    this.servers = this.servers.map((server) => (server.name === name ? { ...server, auth: "logged-out" } : server));
    this.statuses[name] = { state: "needs-login", detail: null };
    if (this.last) {
      this.last = { ...this.last, statuses: { ...this.last.statuses, [name]: this.statuses[name]! } };
    }
    return this.list(scope);
  }
}
