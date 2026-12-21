/** Work a thread still has running after the turn that started it: workflows, subagents and commands let go. */
export interface BackgroundWork {
  /** Every item that could be such work, finished ones too, so an older copy never brings one back. */
  items: Map<string, { revision: number; running: boolean; callId: string | null }>;
  /** Calls Muse reported finished through a `backgroundTerminalCompletion` item. */
  finishedCalls: Set<string>;
}

export function noBackgroundWork(): BackgroundWork {
  return { items: new Map(), finishedCalls: new Set() };
}

/**
 * Whether a tool call was let go to run on by itself. Muse sets `background` when someone sent it there
 * and `releaseCause` when it let go of a slow MCP call; a shell command that outlives its wait carries
 * neither, only its state in the output (seen on Muse Code 1.5.1).
 */
function isLetGo(item: Record<string, unknown>): boolean {
  const output = item["visibleOutput"];
  return (
    item["background"] === true ||
    item["releaseCause"] === "automaticYield" ||
    (typeof output === "string" && /"execution_state":\s*"background_running"/.test(output))
  );
}

function isRunning(item: Record<string, unknown>): boolean {
  if (item["status"] !== "inProgress") {
    return false;
  }
  switch (item["kind"]) {
    case "workflow":
      return item["paused"] !== true;
    case "subagent": {
      // A workflow counts for its own subagents. Muse can leave a finished child's item in progress, so its control state decides.
      const control = item["controlStatus"];
      return !item["workflowRunId"] && (control === undefined || control === "accepted" || control === "starting" || control === "running");
    }
    default:
      return isLetGo(item);
  }
}

/**
 * Takes in one item. Revisions decide between two copies of it; between equal ones an ended copy wins,
 * as it does in the transcript, and otherwise a live copy beats one from `history`. Monitors are left out: they watch, they do not work.
 */
export function recordBackground(work: BackgroundWork, item: Record<string, unknown>, history = false): void {
  const { itemId, kind } = item;
  if (kind === "backgroundTerminalCompletion") {
    const callId = (item["backgroundTerminalCompletion"] as { toolCallId?: unknown } | null | undefined)?.toolCallId;
    if (typeof callId === "string") {
      work.finishedCalls.add(callId);
    }
    return;
  }
  if (typeof itemId !== "string" || !(kind === "workflow" || kind === "subagent" || (kind === "toolCall" && item["tool"] !== "monitor"))) {
    return;
  }
  const revision = typeof item["revision"] === "number" ? item["revision"] : 0;
  const known = work.items.get(itemId);
  const stale = history && item["status"] === "inProgress";
  if (known && (revision < known.revision || (revision === known.revision && (stale || !known.running)))) {
    return;
  }
  const callId = typeof item["callId"] === "string" ? item["callId"] : null;
  work.items.set(itemId, { revision, running: isRunning(item), callId });
}

export function backgroundCount(work: BackgroundWork): number {
  let count = 0;
  for (const { running, callId } of work.items.values()) {
    if (running && !(callId !== null && work.finishedCalls.has(callId))) {
      count += 1;
    }
  }
  return count;
}
