import { DatabaseIcon, GaugeIcon } from "../ui/icons.js";
import { Popover } from "radix-ui";
import { useMemo, useState, type ReactNode } from "react";
import { useApp } from "../../app/context.js";
import { formatDuration, formatExactTokens, formatTokensPerSecond } from "../../model/format.js";
import {
  sessionTelemetry,
  timePillLabel,
  usagePillLabel,
  type SessionTelemetry,
  type TelemetryModelUsage,
} from "../../model/usage.js";
import { Tip, FLOATING } from "../ui/overlays.js";
import { t } from "../../i18n/index.js";

/** Which telemetry dialog is open; at most one at a time. */
type TelemetryDialog = "time" | "usage" | null;

/**
 * The two telemetry pills above the composer: what this thread's session did so far, each pill
 * opening its own detail. Pure client-side — every number comes from the thread's fold.
 */
export function TelemetryPills(props: { sessionId: string }) {
  const enabled = useApp((s) => s.prefs.showTelemetry);
  const fold = useApp((s) => s.threads[props.sessionId]?.fold ?? null);
  const truncated = useApp((s) => s.threads[props.sessionId]?.truncated ?? false);
  const telemetry = useMemo(() => (fold ? sessionTelemetry(fold, truncated) : null), [fold, truncated]);
  const [open, setOpen] = useState<TelemetryDialog>(null);
  if (!enabled || !telemetry || !fold) {
    return null;
  }
  // A resumed thread may report cumulative usage even when its call history is unavailable.
  if (telemetry.turns === 0 && telemetry.steps === 0 && telemetry.totalTokens === 0 && !fold.activeTurnId) {
    return null;
  }
  return (
    <div className="flex items-center justify-center gap-1.5">
      <Pill
        icon={<GaugeIcon size={12} />}
        open={open === "time"}
        onOpenChange={(next) => setOpen(next ? "time" : null)}
        label={timePillLabel(telemetry)}
        tip={t("telemetry.timingTip")}
        aria={t("telemetry.sessionTiming")}
      >
        <TimingPanel telemetry={telemetry} />
      </Pill>
      <Pill
        icon={<DatabaseIcon size={12} />}
        open={open === "usage"}
        onOpenChange={(next) => setOpen(next ? "usage" : null)}
        label={usagePillLabel(telemetry)}
        tip={t("telemetry.usageTip")}
        aria={t("telemetry.sessionTokenUsage")}
      >
        <UsagePanel telemetry={telemetry} />
      </Pill>
    </div>
  );
}

/** One pill with its dialog, after the cost and context meters beside the composer. */
function Pill(props: {
  icon: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  tip: string;
  aria: string;
  children: ReactNode;
}) {
  return (
    <Popover.Root open={props.open} onOpenChange={props.onOpenChange}>
      <Tip label={props.tip}>
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label={props.aria}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 text-2xs text-subtle tabular-nums transition-colors hover:bg-hover hover:text-fg data-[state=open]:bg-hover data-[state=open]:text-fg"
          >
            <span className="shrink-0">{props.icon}</span>
            {props.label}
          </button>
        </Popover.Trigger>
      </Tip>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="center"
          sideOffset={6}
          {...FLOATING}
          className="pop z-[var(--z-dropdown)] max-h-[var(--radix-popover-content-available-height)] w-[340px] max-w-[calc(100dvw-24px)] overflow-y-auto rounded-xl bg-raised text-fg shadow-pop outline-none"
        >
          {props.children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** LLM time, steps, request-average speed and how much of the session was actually timed. */
function TimingPanel(props: { telemetry: SessionTelemetry }) {
  const tm = props.telemetry;
  return (
    <div className="flex flex-col gap-3 p-3.5">
      <div>
        <p className="text-sm font-semibold text-fg">
          {tm.timedCalls > 0 ? formatDuration(tm.durationMs) : "—"} <span className="font-normal text-subtle">{t("telemetry.ofModelTime")}</span>
        </p>
        <p className="mt-0.5 text-xs text-muted">
          {tm.partial
            ? t("telemetry.partialTiming")
            : tm.timedCalls === tm.steps
              ? t("telemetry.allTimed")
              : t("telemetry.someNotTimed")}
        </p>
      </div>
      <dl className="flex flex-col gap-1 text-xs">
        <Row label={t("telemetry.steps")} value={`${tm.steps}`} />
        <Row label={t("telemetry.requestAverage")} value={tm.tokensPerSecond === null ? "—" : formatTokensPerSecond(tm.tokensPerSecond)} />
        <Row label={t("telemetry.timed")} value={t("telemetry.timedValue", { timed: tm.timedCalls, total: tm.steps })} />
      </dl>
      <ModelBreakdown models={tm.models} />
    </div>
  );
}

/** Exact token counts, with the cache split and the same per-model totals as the timing panel. */
function UsagePanel(props: { telemetry: SessionTelemetry }) {
  const tm = props.telemetry;
  return (
    <div className="flex flex-col gap-3 p-3.5">
      <div>
        <p className="text-sm font-semibold text-fg">
          {formatExactTokens(tm.totalTokens)}{tm.totalsComplete ? "" : "+"} <span className="font-normal text-subtle">{t("telemetry.tokens")}</span>
        </p>
        <p className="mt-0.5 text-xs text-muted">
          {tm.partial
            ? tm.totalsComplete
              ? t("telemetry.partialComplete")
              : t("telemetry.partialIncomplete")
            : t("telemetry.exactCounts")}
        </p>
      </div>
      <dl className="flex flex-col gap-1 text-xs">
        <Row label={t("telemetry.output")} value={formatExactTokens(tm.outputTokens)} />
        {tm.reasoningTokens > 0 ? (
          <div className="pl-2 text-2xs text-subtle tabular-nums">
            {tm.partial
              ? t("telemetry.loadedIncludesReasoning", { count: formatExactTokens(tm.reasoningTokens) })
              : t("telemetry.includesReasoning", { count: formatExactTokens(tm.reasoningTokens) })}
          </div>
        ) : null}
        <Row label={tm.partial ? t("telemetry.loadedUncachedInput") : t("telemetry.uncachedInput")} value={formatExactTokens(tm.uncachedTokens)} />
        <Row label={tm.partial ? t("telemetry.loadedCachedInput") : t("telemetry.cachedInput")} value={formatExactTokens(tm.cachedTokens)} />
        {tm.cacheWriteTokens > 0 ? <Row label={tm.partial ? t("telemetry.loadedCacheWrite") : t("telemetry.cacheWrite")} value={formatExactTokens(tm.cacheWriteTokens)} /> : null}
        <Row label={tm.partial ? t("telemetry.loadedCacheHit") : t("telemetry.cacheHit")} value={tm.cacheHitPct === null ? "—" : `${tm.cacheHitPct}%`} />
      </dl>
      <ModelBreakdown models={tm.models} />
    </div>
  );
}

function ModelBreakdown(props: { models: TelemetryModelUsage[] }) {
  if (props.models.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1.5 border-t border-line pt-3">
      {props.models.map((model) => (
        <div key={model.modelId} className="flex items-baseline justify-between gap-3 text-xs">
          <span className="min-w-0 truncate text-fg">{model.name}</span>
          <span className="shrink-0 text-muted tabular-nums">{model.calls === 1 ? t("telemetry.calls.one", { count: model.calls }) : t("telemetry.calls.other", { count: model.calls })}</span>
          <span className="w-20 shrink-0 text-right text-muted tabular-nums">{t("telemetry.outTokens", { tokens: formatExactTokens(model.outputTokens) })}</span>
        </div>
      ))}
    </div>
  );
}

function Row(props: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted">{props.label}</dt>
      <dd className="tabular-nums text-fg">{props.value}</dd>
    </div>
  );
}
