import { PlusIcon, XIcon } from "../ui/icons.js";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useController } from "../../app/context.js";
import {
  AGENT_NAMES,
  draftArg,
  draftOfFound,
  draftOfServer,
  draftValue,
  emptyMcpDraft,
  mcpDraftProblems,
  mcpInputOf,
  withSplitCommand,
  type McpDraft,
  type McpDraftValue,
} from "../../model/mcp.js";
import type { AgentMcpServer, McpScope, McpServer } from "../../types.js";
import { Modal } from "../ui/overlays.js";
import { Button, IconButton, cn } from "../ui/primitives.js";
import { INPUT_CLASS, Pick } from "./parts.js";

/** What the form is for: a new server, one that is there already, or a copy of another agent's. */
export type McpFormTarget = { kind: "add" } | { kind: "edit"; server: McpServer } | { kind: "import"; found: AgentMcpServer };

const MONO = "font-mono text-xs";
const PLAIN_TEXT = { autoComplete: "off", autoCorrect: "off", autoCapitalize: "off", spellCheck: false } as const;

function Field(props: { label: string; problem?: string; children: (ids: { id: string; describedBy: string | undefined }) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-medium text-muted" htmlFor={id}>
        {props.label}
      </label>
      {props.children({ id, describedBy: props.problem ? `${id}-problem` : undefined })}
      {props.problem ? <Problem id={`${id}-problem`}>{props.problem}</Problem> : null}
    </div>
  );
}

function Problem(props: { id?: string; children: ReactNode }) {
  return (
    <p id={props.id} role="alert" className="text-xs text-pretty text-danger-text">
      {props.children}
    </p>
  );
}

/** A list of rows with the button that adds one next to its title. */
function Rows(props: { title: string; add: string; onAdd: () => void; hint: ReactNode; problem?: { id: string; text: string }; children: ReactNode }) {
  return (
    <div role="group" aria-label={props.title} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-muted">{props.title}</p>
        <Button size="sm" onClick={props.onAdd}>
          <PlusIcon size={13} /> {props.add}
        </Button>
      </div>
      {props.children}
      {props.problem ? <Problem id={props.problem.id}>{props.problem.text}</Problem> : null}
      <p className="text-xs text-pretty text-subtle">{props.hint}</p>
    </div>
  );
}

function RemoveRow(props: { label: string; onClick: () => void }) {
  return (
    <IconButton label={props.label} size="md" onClick={props.onClick}>
      <XIcon size={14} />
    </IconButton>
  );
}

function Form(props: { scope: McpScope; target: McpFormTarget; taken: string[]; onClose: () => void }) {
  const { target } = props;
  const controller = useController();
  const [draft, setDraft] = useState<McpDraft>(() =>
    target.kind === "edit" ? draftOfServer(target.server) : target.kind === "import" ? draftOfFound(target.found) : emptyMcpDraft(),
  );
  // Problems show from the first attempt on, then follow the typing.
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  // A row that was just added takes the cursor.
  const [fresh, setFresh] = useState<number | null>(null);
  const change = (patch: Partial<McpDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setRefused(null);
  };
  const problems = tried ? mcpDraftProblems(draft, props.taken) : {};
  const valuesProblemId = useId();
  /** What marks the one input of the variables or headers that the problem is about. */
  const invalid = (row: number, field: "name" | "value") =>
    problems.values?.row === row && problems.values.field === field ? { "aria-invalid": true, "aria-describedby": valuesProblemId } : {};
  const http = draft.transport === "http";
  const values = http ? draft.headers : draft.env;
  const setValues = (rows: McpDraftValue[]) => change(http ? { headers: rows } : { env: rows });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const ready = withSplitCommand(draft);
    setDraft(ready);
    setTried(true);
    if (Object.keys(mcpDraftProblems(ready, props.taken)).length > 0) return;
    setSaving(true);
    const problem = await controller.mcp.save(
      props.scope,
      mcpInputOf(ready),
      target.kind === "edit"
        ? { edit: target.server }
        : target.kind === "import"
          ? { from: { agent: target.found.agent, name: target.found.name, project: target.found.project, revision: target.found.revision } }
          : null,
    );
    setSaving(false);
    if (problem === null) {
      props.onClose();
    } else {
      setRefused(problem);
    }
  }

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="mt-4 flex min-h-0 flex-1 flex-col">
      {/* Bled to the dialog's edges and padded back, or the scroll area cuts off the fields' focus rings. */}
      <div className="-mx-5 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-1">
        <Field label="Name" problem={problems.name}>
          {({ id, describedBy }) => (
            <input
              {...PLAIN_TEXT}
              id={id}
              type="text"
              value={draft.name}
              aria-required
              aria-invalid={problems.name !== undefined}
              aria-describedby={describedBy}
              onChange={(event) => change({ name: event.target.value })}
              className={INPUT_CLASS}
            />
          )}
        </Field>
        {target.kind === "add" ? (
          <div role="group" aria-label="How Muse Code reaches it" className="self-start">
            <Pick
              value={draft.transport}
              options={[
                { value: "stdio", label: "Command" },
                { value: "http", label: "URL" },
              ]}
              onChange={(transport) => change({ transport })}
            />
          </div>
        ) : null}
        {http ? (
          <Field label="URL" problem={problems.url}>
            {({ id, describedBy }) => (
              <input
                {...PLAIN_TEXT}
                id={id}
                type="text"
                inputMode="url"
                value={draft.url}
                placeholder={draft.savedUrl ?? "https://"}
                // An address saved with a secret in it stays when this is left empty.
                aria-required={!draft.savedUrl}
                aria-invalid={problems.url !== undefined}
                aria-describedby={describedBy}
                onChange={(event) => change({ url: event.target.value })}
                className={cn(INPUT_CLASS, MONO)}
              />
            )}
          </Field>
        ) : (
          <>
            <Field label="Command" problem={problems.command}>
              {({ id, describedBy }) => (
                <input
                  {...PLAIN_TEXT}
                  id={id}
                  type="text"
                  value={draft.command}
                  placeholder="npx"
                  aria-required
                  aria-invalid={problems.command !== undefined}
                  aria-describedby={describedBy}
                  onChange={(event) => {
                    const next = { ...draft, command: event.target.value };
                    change((event.nativeEvent as InputEvent).inputType === "insertFromPaste" ? withSplitCommand(next) : next);
                  }}
                  // Not on blur: the new rows would push a button away from under the click that caused it.
                  onKeyDown={(event) => event.key === "Tab" && setDraft(withSplitCommand)}
                  className={cn(INPUT_CLASS, MONO)}
                />
              )}
            </Field>
            <Rows
              title="Arguments"
              add="Add argument"
              onAdd={() => {
                const row = draftArg();
                const split = withSplitCommand(draft);
                setFresh(row.id);
                change({ ...split, args: [...split.args, row] });
              }}
              hint="One argument in each row, without quotes around it."
            >
              {draft.args.map((arg, index) => (
                <div key={arg.id} className="flex items-center gap-1.5">
                  <input
                    {...PLAIN_TEXT}
                    type="text"
                    autoFocus={arg.id === fresh}
                    aria-label={`Argument ${index + 1}`}
                    value={arg.text}
                    placeholder={arg.saved?.hint ?? (arg.empty ? "Empty" : undefined)}
                    onChange={(event) => change({ args: draft.args.map((row) => (row.id === arg.id ? { ...row, text: event.target.value } : row)) })}
                    className={cn(INPUT_CLASS, MONO, "min-w-0 flex-1")}
                  />
                  <RemoveRow label={`Remove argument ${index + 1}`} onClick={() => change({ args: draft.args.filter((row) => row.id !== arg.id) })} />
                </div>
              ))}
            </Rows>
          </>
        )}
        <Rows
          title={http ? "Headers" : "Environment variables"}
          add={http ? "Add header" : "Add variable"}
          onAdd={() => {
            const row = draftValue();
            setFresh(row.id);
            setValues([...values, row]);
          }}
          problem={problems.values && { id: valuesProblemId, text: problems.values.text }}
          hint={
            <>
              Write <code className="font-mono">{"${NAME}"}</code> to read a value from Muse Code&apos;s environment instead of saving it.
            </>
          }
        >
          {values.map((row, index) => {
            const kept = row.saved !== null && row.saved === row.name.trim();
            const what = row.name.trim() || `${http ? "header" : "variable"} ${index + 1}`;
            const edit = (patch: Partial<McpDraftValue>) => setValues(values.map((other) => (other.id === row.id ? { ...other, ...patch } : other)));
            return (
              <div key={row.id} className="flex items-center gap-1.5">
                <input
                  {...PLAIN_TEXT}
                  {...invalid(row.id, "name")}
                  type="text"
                  autoFocus={row.id === fresh}
                  aria-label={http ? "Header name" : "Variable name"}
                  value={row.name}
                  placeholder={http ? "Authorization" : "API_KEY"}
                  onChange={(event) => edit({ name: event.target.value })}
                  className={cn(INPUT_CLASS, MONO, "min-w-0 flex-[2]")}
                />
                <input
                  {...PLAIN_TEXT}
                  {...invalid(row.id, "value")}
                  type="text"
                  aria-label={`Value of ${what}`}
                  value={row.text}
                  placeholder={kept ? "Saved. Type to replace." : "Value"}
                  onChange={(event) => edit({ text: event.target.value })}
                  className={cn(INPUT_CLASS, MONO, "min-w-0 flex-[3]")}
                />
                <RemoveRow label={`Remove ${what}`} onClick={() => setValues(values.filter((other) => other.id !== row.id))} />
              </div>
            );
          })}
        </Rows>
      </div>
      {refused ? (
        <div className="mt-3">
          <Problem>{refused}</Problem>
        </div>
      ) : null}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={props.onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          {target.kind === "edit" ? "Save" : "Add server"}
        </Button>
      </div>
    </form>
  );
}

/** Adds a server to Muse Code's own settings, or changes one that is there. */
export function McpServerForm(props: {
  scope: McpScope;
  target: McpFormTarget | null;
  /** The names the other servers already have. */
  taken: string[];
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { target } = props;
  return (
    <Modal
      open={target !== null}
      onOpenChange={(open) => !open && props.onClose()}
      returnFocus={props.returnFocus}
      title={target?.kind === "edit" ? `Edit ${target.server.name}` : target?.kind === "import" ? `Add ${target.found.name} to Muse Code` : "Add an MCP server"}
      description={
        target?.kind === "import"
          ? `Copied from ${AGENT_NAMES[target.found.agent]}. Its own settings stay as they are.`
          : "Muse Code offers its tools to threads in every project."
      }
      className="top-[8dvh] flex max-h-[84dvh] w-[min(560px,calc(100%-32px))] flex-col"
    >
      {target ? <Form scope={props.scope} target={target} taken={props.taken} onClose={props.onClose} /> : null}
    </Modal>
  );
}
