import {
  ArrowClockwiseIcon,
  ArrowLeftIcon,
  CaretDownIcon,
  CheckIcon,
  FolderIcon,
  GlobeIcon,
  MagnifyingGlassIcon,
  PencilSimpleIcon,
  PlusIcon,
  TerminalWindowIcon,
  TrashIcon,
  XIcon,
} from "../ui/icons.js";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useApp, useController, useNow } from "../../app/context.js";
import { useOverlayDragProps } from "../../app/frame.js";
import { relativeTime } from "../../model/format.js";
import { AGENT_NAMES, foundState, mcpAddress, mcpAttention, mcpBusyKey, mcpKey, mcpMatches, mcpNote, type McpTone } from "../../model/mcp.js";
import { isSshPath } from "../../model/paths.js";
import type { AgentMcpServer, McpAgentId, McpCheck, McpScope, McpServer } from "../../types.js";
import { TopBar } from "../chrome.js";
import { Menu, MenuContent, MenuOption, MenuRadioGroup, MenuTrigger, Modal, Tip } from "../ui/overlays.js";
import { Button, IconButton, Spinner, cn } from "../ui/primitives.js";
import { McpLoginModal } from "./McpLoginModal.js";
import { McpServerForm, type McpFormTarget } from "./McpServerForm.js";
import { INPUT_CLASS, Section, Toggle } from "./parts.js";

const DOTS: Record<McpTone, string> = {
  ready: "bg-ok",
  muted: "bg-line-strong",
  warning: "bg-warn",
  error: "bg-danger",
};

const NOTE_TEXT: Record<McpTone, string> = {
  ready: "text-muted",
  muted: "text-subtle",
  warning: "text-warn-text",
  error: "text-danger-text",
};

/**
 * One server: what it is, where it is, and what can be done with it. Three columns that line up from row to
 * row; with little room the address goes under the name instead.
 */
const ROW =
  "grid min-h-13 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2.5 first:border-t-0 @min-[620px]:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_auto]";
const ADDRESS_CELL = "col-span-2 row-start-2 min-w-0 pl-[25px] @min-[620px]:pl-0 @min-[620px]:col-span-1 @min-[620px]:col-start-2 @min-[620px]:row-start-1";
const ACTIONS_CELL = "col-start-2 row-start-1 flex items-center justify-end gap-1 @min-[620px]:col-start-3";

function Address(props: { server: Parameters<typeof mcpAddress>[0]; dim?: boolean }) {
  const text = mcpAddress(props.server);
  return (
    <Tip label={<span className="font-mono text-2xs [overflow-wrap:anywhere]">{text}</span>} align="start">
      <span className={cn("block truncate font-mono text-xs", props.dim ? "text-subtle" : "text-muted")}>{text}</span>
    </Tip>
  );
}

function KindIcon(props: { transport: "stdio" | "http" }) {
  const Icon = props.transport === "http" ? GlobeIcon : TerminalWindowIcon;
  return <Icon size={15} className="shrink-0 text-subtle" />;
}

function ServerRow(props: { scope: McpScope; server: McpServer; check: McpCheck | null; checking: boolean; onEdit: () => void; onRemove: () => void }) {
  const { scope, server } = props;
  const controller = useController();
  const busy = useApp((s) => mcpBusyKey(scope, server.name) in s.busy);
  const note = mcpNote(server, props.check, props.checking);
  return (
    <li className={ROW}>
      <div className="flex min-w-0 items-center gap-2.5">
        <KindIcon transport={server.transport} />
        <div className="min-w-0">
          <p title={server.name} className={cn("truncate text-sm font-medium", server.enabled ? "text-fg" : "text-muted")}>
            {server.name}
          </p>
          {note ? (
            <Tip label={<span className="line-clamp-6 text-pretty [overflow-wrap:anywhere]">{note.detail}</span>} align="start">
              <p className={cn("flex w-fit items-center gap-1.5 text-xs", NOTE_TEXT[note.tone])}>
                <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", DOTS[note.tone])} />
                {note.label}
              </p>
            </Tip>
          ) : (
            <p className="text-xs text-subtle">Not checked</p>
          )}
        </div>
      </div>
      <div className={ADDRESS_CELL}>
        <Address server={server} dim={!server.enabled} />
      </div>
      <div className={ACTIONS_CELL}>
        {server.enabled && note?.label === "Needs sign-in" ? (
          <Button size="sm" disabled={busy} onClick={() => void controller.mcp.beginLogin(scope, server.name)}>
            Sign in
          </Button>
        ) : server.auth === "logged-in" ? (
          <Button size="sm" variant="ghost" loading={busy} onClick={() => void controller.mcp.logout(scope, server.name)}>
            Sign out
          </Button>
        ) : null}
        {server.source === "user" ? (
          <Tip label="Edit">
            <IconButton label={`Edit ${server.name}`} disabled={busy} onClick={props.onEdit}>
              <PencilSimpleIcon size={14} />
            </IconButton>
          </Tip>
        ) : null}
        <Tip label="Remove">
          <IconButton label={`Remove ${server.name}`} disabled={busy} onClick={props.onRemove}>
            <TrashIcon size={14} />
          </IconButton>
        </Tip>
        <span className="ml-2 flex">
          <Toggle
            checked={server.enabled}
            disabled={busy}
            label={`Use ${server.name}`}
            onChange={(on) => void controller.mcp.setEnabled(scope, server.name, on)}
          />
        </span>
      </div>
    </li>
  );
}

function AttentionRow(props: { scope: McpScope; server: McpServer; check: McpCheck | null; checking: boolean; onRemove: () => void }) {
  const { scope, server } = props;
  const controller = useController();
  const busy = useApp((s) => mcpBusyKey(scope, server.name) in s.busy);
  const note = mcpNote(server, props.check, false);
  if (!note) return null;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 py-3 first:border-t-0">
      <div className="flex min-w-0 flex-1 basis-64 items-start gap-2.5">
        <span aria-hidden="true" className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOTS[note.tone])} />
        <div className="min-w-0">
          <p className="text-sm font-medium [overflow-wrap:anywhere] text-fg">{server.name}</p>
          <p className="mt-0.5 line-clamp-3 text-xs text-pretty [overflow-wrap:anywhere] text-muted">
            {note.tone === "warning" ? note.detail : `${note.label}: ${note.detail}`}
          </p>
        </div>
      </div>
      <div className="ml-auto flex items-center gap-1">
        {note.tone === "warning" ? (
          <Button size="sm" disabled={busy} onClick={() => void controller.mcp.beginLogin(scope, server.name)}>
            Sign in
          </Button>
        ) : (
          <Button size="sm" loading={props.checking} onClick={() => void controller.mcp.check(scope)}>
            {props.checking ? "Checking" : "Check again"}
          </Button>
        )}
        <Tip label="Remove">
          <IconButton label={`Remove ${server.name}`} disabled={busy} onClick={props.onRemove}>
            <TrashIcon size={14} />
          </IconButton>
        </Tip>
      </div>
    </li>
  );
}

function FoundRow(props: { scope: McpScope; found: AgentMcpServer; servers: McpServer[]; onAdd: () => void }) {
  const { found } = props;
  const controller = useController();
  const state = foundState(found, props.servers);
  return (
    <li className={ROW}>
      <div className="flex min-w-0 items-center gap-2.5">
        <KindIcon transport={found.transport} />
        <div className="min-w-0">
          <p title={found.name} className={cn("truncate text-sm font-medium", state === "unsupported" ? "text-muted" : "text-fg")}>
            {found.name}
          </p>
          <p className="truncate text-xs text-subtle" title={found.project ?? undefined}>
            {AGENT_NAMES[found.agent]}
            {found.project ? ` in ${found.project.split(/[\\/]/).filter(Boolean).pop() ?? found.project}` : ""}
          </p>
        </div>
      </div>
      <div className={ADDRESS_CELL}>
        <Address server={found} dim={state === "unsupported"} />
      </div>
      <div className={ACTIONS_CELL}>
        {state === "new" ? (
          <Button size="sm" aria-label={`Add ${found.name} from ${AGENT_NAMES[found.agent]}`} onClick={props.onAdd}>
            <PlusIcon size={13} /> Add
          </Button>
        ) : state === "off" ? (
          <Button size="sm" aria-label={`Turn on ${found.name}`} onClick={() => void controller.mcp.setEnabled(props.scope, found.name, true)}>
            Turn on
          </Button>
        ) : state === "added" ? (
          <span className="flex h-7 items-center gap-1.5 px-2.5 text-sm text-subtle">
            <CheckIcon size={13} /> Added
          </span>
        ) : (
          <Tip label="This server needs the older SSE connection, which Muse Code does not have.">
            <span className="flex h-7 items-center px-2.5 text-sm text-subtle">Not supported</span>
          </Tip>
        )}
      </div>
    </li>
  );
}

/** A state of a whole list: reading it, nothing in it, or why it could not be read. */
function Placeholder(props: { title?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex min-h-24 flex-col items-center justify-center gap-1 px-6 py-6 text-center">
      {props.title ? <p className="text-sm font-medium text-fg">{props.title}</p> : null}
      <div className="flex max-w-[52ch] items-center gap-2 text-sm text-balance text-muted [overflow-wrap:anywhere]">{props.children}</div>
      {props.action ? <div className="mt-3">{props.action}</div> : null}
    </div>
  );
}

/** Something about the whole list that needs saying, above it. */
function Notice(props: { title: string; detail: string; action?: ReactNode }) {
  return (
    <div role="status" className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-warn-soft px-4 py-3">
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm font-medium text-fg">{props.title}</p>
        <p className="mt-0.5 line-clamp-4 text-xs text-pretty [overflow-wrap:anywhere] text-muted">{props.detail}</p>
      </div>
      {props.action}
    </div>
  );
}

/** A choice inside a sentence. */
function InlineMenu(props: { label: string; value: string; options: { value: string; label: string; description?: string }[]; onChange: (value: string) => void }) {
  const current = props.options.find((option) => option.value === props.value)?.label ?? props.value;
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label={`${props.label}: ${current}`}
          className="inline-flex h-7 max-w-[15rem] min-w-0 items-center gap-1.5 rounded-md bg-raised px-2.5 text-sm font-medium text-fg shadow-btn transition-colors duration-150 hover:bg-hover"
        >
          <span className="truncate">{current}</span>
          <CaretDownIcon size={11} className="shrink-0 text-subtle" />
        </button>
      </MenuTrigger>
      <MenuContent className="w-[280px]">
        <MenuRadioGroup value={props.value} onValueChange={props.onChange}>
          {props.options.map((option) => (
            <MenuOption key={option.value} value={option.value} label={option.label} description={option.description} />
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

function RemoveModal(props: { scope: McpScope; server: McpServer | null; onClose: () => void; returnFocus: () => void }) {
  const controller = useController();
  const [removing, setRemoving] = useState(false);
  // The name stays while the dialog fades out.
  const [shown, setShown] = useState(props.server);
  if (props.server && props.server !== shown) setShown(props.server);

  async function remove() {
    if (!props.server || removing) return;
    setRemoving(true);
    await controller.mcp.remove(props.scope, props.server.name);
    setRemoving(false);
    props.onClose();
  }

  return (
    <Modal
      open={props.server !== null}
      onOpenChange={(open) => !open && !removing && props.onClose()}
      returnFocus={props.returnFocus}
      title={`Remove ${shown?.name ?? ""}?`}
      description={
        shown?.source === "project"
          ? "This takes the server out of the project's .mcp.json file. Everyone who uses the repository shares that file."
          : "Muse Code forgets this server and the values saved with it. To keep them, turn the server off instead."
      }
    >
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" disabled={removing} onClick={props.onClose}>
          Cancel
        </Button>
        <Button variant="danger" loading={removing} onClick={() => void remove()}>
          Remove
        </Button>
      </div>
    </Modal>
  );
}

/** Muse Code's MCP servers: which there are, whether they work, and what can be done about it. */
export function McpPage() {
  const controller = useController();
  const cwd = useApp((s) => (s.route.kind === "mcp" ? s.route.cwd : null));
  const projects = useApp((s) => s.projects);
  const accounts = useApp((s) => s.accounts);
  const collapsed = useApp((s) => s.prefs.sidebarCollapsed);
  const project = projects.find((entry) => entry.cwd === cwd) ?? null;
  const ssh = cwd !== null && isSshPath(cwd);
  // Until one is picked, a project shows the account its threads start on.
  const [picked, setPicked] = useState<{ cwd: string | null; account: string | null } | null>(null);
  const account = ssh ? null : picked && picked.cwd === cwd ? picked.account : (project?.defaultAccountId ?? null);
  const scope = useMemo<McpScope>(() => ({ cwd: cwd ?? "", account }), [cwd, account]);
  const state = useApp((s) => s.mcp[mcpKey(scope)]);
  const [query, setQuery] = useState("");
  const [agent, setAgent] = useState<McpAgentId | "">("");
  // A dialog belongs to the settings it was opened over, and goes when the page moves on to others.
  const [dialog, setDialog] = useState<{ scope: McpScope; form?: McpFormTarget; removing?: McpServer } | null>(null);
  const open = dialog?.scope === scope ? dialog : null;
  const form = open?.form ?? null;
  const setForm = (target: McpFormTarget) => setDialog({ scope, form: target });
  const setRemoving = (server: McpServer) => setDialog({ scope, removing: server });
  // Closes the dialog this was rendered for. Saving can outlast it, and another may be open by then.
  const closeDialog = () => setDialog((current) => (current === open ? null : current));
  // The button behind the open dialog. It can be gone afterwards, with the row it was in.
  const opener = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnFocus = useCallback(() => (opener.current?.isConnected ? opener.current : heading.current)?.focus(), []);
  const now = useNow(30_000);
  const drag = useOverlayDragProps();

  useEffect(() => {
    void controller.loadAccounts();
  }, [controller]);

  useEffect(() => {
    void controller.mcp.open(scope);
  }, [controller, scope]);

  const listing = state?.listing ?? null;
  const offersAgents = listing?.agents === true;
  useEffect(() => {
    if (offersAgents) void controller.mcp.loadFound(scope);
  }, [controller, scope, offersAgents]);

  const check = listing?.check ?? null;
  const checking = state?.checking === true;
  const servers = listing?.servers ?? [];
  const shown = servers.filter((server) => mcpMatches(server, query));
  const attention = mcpAttention(listing).filter((server) => mcpMatches(server, query));
  const own = shown.filter((server) => server.source === "user");
  const shared = shown.filter((server) => server.source === "project");
  const found = state?.found ?? null;
  const agents = [...new Set((found ?? []).map((entry) => entry.agent))];
  const filter = agents.includes(agent as McpAgentId) ? agent : "";
  const foundShown = (found ?? []).filter((entry) => (!filter || entry.agent === filter) && mcpMatches(entry, query));
  const checkProblem = state?.checkError ?? check?.error ?? null;
  const taken = servers.filter((server) => server.source === "user" && !(form?.kind === "edit" && form.server.name === server.name)).map((server) => server.name);

  const row = (server: McpServer) => (
    <ServerRow
      key={`${server.source}:${server.name}`}
      scope={scope}
      server={server}
      check={check}
      checking={checking}
      onEdit={() => setForm({ kind: "edit", server })}
      onRemove={() => setRemoving(server)}
    />
  );
  const noMatch = <Placeholder>No server matches your search.</Placeholder>;

  return (
    <div
      className="@container flex h-full min-w-0 flex-col"
      onClickCapture={(event) => {
        // Clicks inside an open dialog come through here too, and those are not on this page.
        const button = (event.target as Element).closest<HTMLElement>("button");
        if (button && event.currentTarget.contains(button)) opener.current = button;
      }}
    >
      {collapsed ? <TopBar /> : null}
      <div className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
        <header {...drag} className="mx-auto flex w-full max-w-[860px] shrink-0 items-center gap-3 px-4 pt-8 pb-1 @min-[520px]:px-6">
          <Button size="sm" variant="ghost" onClick={() => controller.goBack()}>
            <ArrowLeftIcon size={14} /> Back
          </Button>
          <div className="min-w-0 flex-1">
            <h1 ref={heading} tabIndex={-1} className="text-lg font-semibold text-fg outline-none">
              MCP servers
            </h1>
            <p className="text-xs text-pretty text-muted">Tools and data that Muse Code can use in your threads. New threads use a change right away, open ones once running turns finish.</p>
          </div>
        </header>

        <div className="mx-auto w-full min-w-0 max-w-[860px] px-4 pb-16 @min-[520px]:px-6">
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-muted">
              <span>Settings for</span>
              <InlineMenu
                label="Project"
                value={cwd ?? ""}
                options={[
                  { value: "", label: "All projects" },
                  ...projects.map((entry) => ({ value: entry.cwd, label: entry.displayName, description: entry.cwd })),
                ]}
                onChange={(value) => controller.navigate({ kind: "mcp", cwd: value || null })}
              />
              {!ssh && accounts && accounts.length > 0 ? (
                <>
                  <span>with</span>
                  <InlineMenu
                    label="Account"
                    value={account ?? ""}
                    options={[{ value: "", label: "Default login" }, ...accounts.map((entry) => ({ value: entry.id, label: entry.name }))]}
                    onChange={(value) => setPicked({ cwd, account: value || null })}
                  />
                </>
              ) : null}
              {listing ? <span>on {listing.where}</span> : null}
            </div>
            <div className="flex w-full items-center justify-between gap-2 @min-[620px]:w-auto">
              {check && !checking ? (
                <span className="text-xs text-subtle tabular-nums">
                  {now - check.at < 45_000 ? "Checked just now" : `Checked ${relativeTime(new Date(check.at).toISOString(), now)} ago`}
                </span>
              ) : null}
              <Button size="sm" loading={checking} disabled={!servers.some((server) => server.enabled)} onClick={() => void controller.mcp.check(scope)}>
                {checking ? (
                  "Checking"
                ) : (
                  <>
                    <ArrowClockwiseIcon size={13} /> Check again
                  </>
                )}
              </Button>
            </div>
          </div>

          <div className="relative mt-4">
            <MagnifyingGlassIcon size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-subtle" />
            <input
              type="text"
              role="searchbox"
              aria-label="Search MCP servers"
              value={query}
              placeholder="Search servers"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && query) {
                  event.stopPropagation();
                  setQuery("");
                }
              }}
              className={cn(INPUT_CLASS, "px-9")}
            />
            {query ? (
              <IconButton label="Clear search" size="xs" onClick={() => setQuery("")} className="absolute top-1.5 right-1.5">
                <XIcon size={13} />
              </IconButton>
            ) : null}
          </div>

          {check?.untrusted ? (
            <Notice
              title="You have not trusted this folder yet"
              detail="Muse Code does not start MCP servers in a folder it was not told to trust. Run muse in this folder in a terminal, choose to trust it, then check again."
            />
          ) : null}
          {listing && state?.error ? (
            <Notice
              title="Couldn't refresh your MCP servers"
              detail={state.error}
              action={
                <Button size="sm" loading={state.loading} onClick={() => void controller.mcp.open(scope)}>
                  Try again
                </Button>
              }
            />
          ) : null}
          {checkProblem && !checking ? <Notice title="Couldn't check your MCP servers" detail={checkProblem} /> : null}

          {attention.length > 0 ? (
            <Section title="Needs attention">
              <ul>
                {attention.map((server) => (
                  <AttentionRow
                    key={`${server.source}:${server.name}`}
                    scope={scope}
                    server={server}
                    check={check}
                    checking={checking}
                    onRemove={() => setRemoving(server)}
                  />
                ))}
              </ul>
            </Section>
          ) : null}

          {shared.length > 0 ? (
            <Section title="This project's servers" description="From the .mcp.json file in the project, which everyone who uses the repository shares.">
              <ul>{shared.map(row)}</ul>
            </Section>
          ) : null}

          <Section
            title={cwd ? "Servers for every project" : "Your servers"}
            action={
              <Button size="sm" disabled={!listing} onClick={() => setForm({ kind: "add" })}>
                <PlusIcon size={13} /> Add server
              </Button>
            }
          >
            {!listing ? (
              state?.error && !state.loading ? (
                <Placeholder
                  title="Couldn't read your MCP servers"
                  action={
                    <Button size="sm" onClick={() => void controller.mcp.open(scope)}>
                      Try again
                    </Button>
                  }
                >
                  {state.error}
                </Placeholder>
              ) : (
                <Placeholder>
                  <Spinner size={13} /> Reading your MCP servers…
                </Placeholder>
              )
            ) : own.length > 0 ? (
              <ul>{own.map(row)}</ul>
            ) : servers.some((server) => server.source === "user") ? (
              noMatch
            ) : (
              <Placeholder title="No MCP servers">
                {offersAgents ? "Add one here, or from the servers your other agents use below." : "Add one to give Muse Code more tools."}
              </Placeholder>
            )}
          </Section>

          {offersAgents ? (
            <Section
              title="Found in your other agents"
              description="Servers from your agents' own settings. Adding one copies it to Muse Code without changing their files."
              action={
                agents.length > 1 ? (
                  <InlineMenu
                    label="Agent"
                    value={filter}
                    options={[{ value: "", label: "All agents" }, ...agents.map((id) => ({ value: id, label: AGENT_NAMES[id] }))]}
                    onChange={(value) => setAgent(value as McpAgentId | "")}
                  />
                ) : undefined
              }
            >
              {!found ? (
                state?.foundError ? (
                  <Placeholder
                    title="Couldn't read your agents' settings"
                    action={
                      <Button size="sm" onClick={() => void controller.mcp.loadFound(scope)}>
                        Try again
                      </Button>
                    }
                  >
                    {state.foundError}
                  </Placeholder>
                ) : (
                  <Placeholder>
                    <Spinner size={13} /> Reading your agents&apos; settings…
                  </Placeholder>
                )
              ) : foundShown.length > 0 ? (
                <ul>
                  {foundShown.map((entry) => (
                    <FoundRow
                      key={`${entry.agent}:${entry.project ?? ""}:${entry.name}:${entry.revision}`}
                      scope={scope}
                      found={entry}
                      servers={servers}
                      onAdd={() => setForm({ kind: "import", found: entry })}
                    />
                  ))}
                </ul>
              ) : found.length > 0 ? (
                noMatch
              ) : (
                <Placeholder title="No MCP servers found">None of {Object.values(AGENT_NAMES).join(", ").replace(/, ([^,]*)$/, " or $1")} has one in its settings.</Placeholder>
              )}
              {state && state.foundFailed.length > 0 ? (
                <p className="flex items-start gap-2 border-t border-line px-4 py-2.5 text-xs text-pretty [overflow-wrap:anywhere] text-warn-text">
                  <FolderIcon size={13} className="mt-0.5 shrink-0" />
                  <span>Couldn&apos;t read {state.foundFailed.join(", ")}.</span>
                </p>
              ) : null}
            </Section>
          ) : null}
        </div>
      </div>
      <McpServerForm scope={scope} target={form} taken={taken} onClose={closeDialog} returnFocus={returnFocus} />
      <RemoveModal scope={scope} server={open?.removing ?? null} onClose={closeDialog} returnFocus={returnFocus} />
      <McpLoginModal returnFocus={returnFocus} />
    </div>
  );
}
