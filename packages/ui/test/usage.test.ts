import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseModelList } from "../src/client.js";
import { applyEvents, emptyFold } from "../src/model/fold.js";
import { formatElapsed, formatSpeed } from "../src/model/format.js";
import { contextBreakdown, contextUsageOf, lastTurnSpeed, sessionUsage, streamingSpeed, turnCost, turnCosts, turnSpeed, turnSpeeds } from "../src/model/usage.js";
import type { ModelOption, ViewEvent } from "../src/types.js";
import { historyEvents, liveEvents, modelList } from "./fixtures/probe.js";

function tokenUsage(cursor: string, params: Record<string, unknown>): ViewEvent {
  return { method: "session/tokenUsage", params: { sessionId: "s1", turnId: "t1", viewCursor: cursor, ...params } };
}

const PRICED: ModelOption = {
  modelId: "priced",
  displayLabel: "priced",
  description: null,
  isDefault: false,
  isActive: false,
  contextLimit: 1_000_000,
  outputLimit: null,
  cost: { input: 2, output: 8, cached: 0.5, currency: "USD" },
  contributor: false,
};

describe("context and session usage", () => {
  it("splits the reported context without inventing or losing tokens", () => {
    const fold = applyEvents(emptyFold(), liveEvents);
    const breakdown = contextBreakdown(fold, []);
    assert.ok(breakdown);
    const total = breakdown.slices.reduce((sum, slice) => sum + slice.tokens, 0);
    assert.equal(total, breakdown.used);
    assert.equal(breakdown.free, (breakdown.window ?? 0) - breakdown.used);
    assert.ok(breakdown.slices.some((slice) => slice.key === "prompts"));
  });

  it("reads the context of a thread opened from history off its last model call", () => {
    const fold = applyEvents(emptyFold(), historyEvents);
    assert.equal(fold.meta.contextUsage, null);
    const usage = contextUsageOf(fold, parseModelList(modelList));
    const last = Object.values(fold.meta.calls).at(-1);
    assert.ok(usage && last);
    assert.equal(usage.usedTokens, last.promptTokens + last.outputTokens);
    assert.equal(usage.windowTokens, 1007997);
  });

  it("counts every model call once, even when history is applied twice", () => {
    const once = applyEvents(emptyFold(), historyEvents);
    const twice = applyEvents(once, historyEvents);
    const calls = historyEvents.filter((event) => event.method === "session/tokenUsage").length;
    assert.equal(sessionUsage(once, []).calls, calls);
    assert.equal(sessionUsage(twice, []).calls, calls);
    assert.equal(sessionUsage(once, []).totalTokens, once.meta.tokenTotals?.totalTokens);
  });

  it("prices calls from the catalog and flags calls it could not price", () => {
    const fold = applyEvents(emptyFold(), [
      tokenUsage("v:1", {
        modelId: "priced",
        promptTokens: 1_000_000,
        totalTokens: 1_100_000,
        usage: { inputTokens: 1_000_000, outputTokens: 100_000, cachedTokens: 400_000, reasoningTokens: 0 },
      }),
    ]);
    const priced = sessionUsage(fold, [PRICED]);
    // 600k fresh at $2, 400k cached at $0.50 and 100k out at $8, per million.
    assert.equal(priced.cost?.toFixed(2), "2.20");
    assert.equal(priced.costComplete, true);
    assert.equal(Math.round((priced.cacheHit ?? 0) * 100), 40);
    assert.equal(sessionUsage(fold, []).cost, null);

    const mixed = applyEvents(fold, [tokenUsage("v:2", { modelId: "free", promptTokens: 10, totalTokens: 12, usage: { outputTokens: 2 } })]);
    assert.equal(sessionUsage(mixed, [PRICED]).costComplete, false);
  });

  it("measures a turn's output speed over its model calls, ignoring tiny calls", () => {
    const fold = applyEvents(emptyFold(), [
      tokenUsage("v:1", { turnId: "t1", promptTokens: 100, totalTokens: 400, durationMs: 3500, usage: { outputTokens: 300 } }),
      { method: "turn/completed", params: { turnId: "t1", terminal: "completed", timeToFirstTokenMs: 500 } },
      tokenUsage("v:2", { turnId: "t2", promptTokens: 100, totalTokens: 105, durationMs: 1000, usage: { outputTokens: 5 } }),
      tokenUsage("v:3", { turnId: "t2", promptTokens: 100, totalTokens: 300, durationMs: 4000, usage: { outputTokens: 200 } }),
      { method: "turn/completed", params: { turnId: "t2", terminal: "completed", timeToFirstTokenMs: 800 } },
    ]);
    // 300 tokens over the call's 3.5 s; the turn-level first-token time is not taken off.
    assert.equal(Math.round(turnSpeed(fold, "t1")?.tokensPerSecond ?? 0), 86);
    // The 5-token call is too small to count, so only the 200 tokens over 4 s remain.
    assert.equal(Math.round(turnSpeed(fold, "t2")?.tokensPerSecond ?? 0), 50);
    assert.equal(Math.round(lastTurnSpeed(fold)?.tokensPerSecond ?? 0), 50);
    assert.deepEqual(Object.keys(turnSpeeds(fold)).sort(), ["t1", "t2"]);
    assert.equal(formatSpeed(42.4), "42 tok/s");
    assert.equal(formatSpeed(7.25), "7.3 tok/s");
    assert.deepEqual([formatElapsed(42_000), formatElapsed(7 * 60_000), formatElapsed(67 * 60_000)], ["42s", "7m", "1h 7m"]);
  });

  it("gives every turn the same speed and cost as asking for it alone, with calls out of order", () => {
    const call = (cursor: string, turnId: string | undefined, modelId: string, outputTokens: number) =>
      tokenUsage(cursor, { turnId, modelId, promptTokens: 1000, totalTokens: 1000 + outputTokens, durationMs: 2000, usage: { outputTokens, cachedTokens: 400 } });
    const fold = applyEvents(emptyFold(), [
      call("v:1", "t1", "priced", 100),
      call("v:2", "t2", "free", 5),
      call("v:3", undefined, "priced", 900),
      call("v:4", "t1", "free", 300),
      { method: "turn/started", params: { turnId: "t3" } },
      call("v:5", "t3", "priced", 200),
    ]);
    const costs = turnCosts(fold, [PRICED]);
    assert.deepEqual(Object.keys(costs), ["t1", "t2", "t3"], "a call outside any turn belongs to none");
    for (const turnId of ["t1", "t2", "t3"]) {
      assert.deepEqual(costs[turnId], turnCost(fold, turnId, [PRICED]));
    }
    // Only the first t1 call has a price: 600 fresh at $2, 400 cached at $0.50 and 100 out at $8, per million.
    assert.equal(costs["t1"]?.cost.toFixed(4), "0.0022");
    assert.equal(costs["t1"]?.complete, false);
    assert.equal(costs["t1"]?.outputTokens, 400);
    assert.equal(costs["t3"]?.complete, true);
    // t2's only call is too small to measure, and t3 is still running.
    assert.deepEqual(turnSpeeds(fold), { t1: turnSpeed(fold, "t1") });
    assert.equal(turnSpeeds(fold)["t1"]?.tokensPerSecond, 100);
  });

  it("reads each model call a fixed number of times, however many turns a thread has", () => {
    const readsPerCall = (turns: number, run: (fold: ReturnType<typeof emptyFold>) => unknown) => {
      const events = Array.from({ length: turns }, (_, i) =>
        tokenUsage(`v:${i}`, { turnId: `t${i}`, modelId: "priced", promptTokens: 100, totalTokens: 200, durationMs: 1000, usage: { outputTokens: 100 } }),
      );
      const fold = applyEvents(emptyFold(), events);
      let reads = 0;
      for (const call of Object.values(fold.meta.calls)) {
        const { turnId } = call;
        Object.defineProperty(call, "turnId", { get: () => ((reads += 1), turnId) });
      }
      assert.equal(Object.keys(run(fold) as object).length, turns);
      return reads / turns;
    };
    for (const run of [turnSpeeds, (fold: ReturnType<typeof emptyFold>) => turnCosts(fold, [PRICED])]) {
      assert.equal(readsPerCall(200, run), readsPerCall(10, run));
    }
  });

  it("estimates live speed per burst of streamed text", () => {
    const delta = (at: number, text: string, field = "text"): ViewEvent => ({
      method: "item/delta",
      params: { itemId: "a1", turnId: "t1", field, delta: text },
      at,
    });
    let fold = applyEvents(emptyFold(), [{ method: "turn/started", params: { turnId: "t1" }, at: 0 }, delta(1000, "x".repeat(400)), delta(3000, "x".repeat(400))]);
    // 800 characters is about 200 tokens, over two seconds.
    assert.equal(Math.round(streamingSpeed(fold.turns["t1"]) ?? 0), 100);
    fold = applyEvents(fold, [delta(9000, "x".repeat(40)), delta(9500, "tool text", "output")]);
    assert.equal(fold.turns["t1"]?.stream?.chars, 40, "a long pause starts a new burst, and tool output is not model text");
  });

  it("only counts what is left in context after a compaction", () => {
    const events: ViewEvent[] = [
      { method: "item/completed", params: { item: { itemId: "u1", kind: "userMessage", status: "completed", revision: 1, text: "x".repeat(4000) } } },
      {
        method: "item/completed",
        params: { item: { itemId: "c1", kind: "compaction", status: "completed", revision: 1, outcome: "compacted", trigger: "manual", tokensBefore: 5000, tokensAfter: 300 } },
      },
      { method: "item/completed", params: { item: { itemId: "u2", kind: "userMessage", status: "completed", revision: 1, text: "y".repeat(400) } } },
      { method: "session/contextUsage", params: { usedTokens: 2000, windowTokens: 10_000, pressure: "normal" } },
    ];
    const fold = applyEvents(emptyFold(), events);
    const breakdown = contextBreakdown(fold, []);
    assert.equal(breakdown?.slices.find((slice) => slice.key === "prompts")?.tokens, 100);
    assert.equal(breakdown?.slices.find((slice) => slice.key === "summary")?.tokens, 300);
    assert.equal(breakdown?.slices.find((slice) => slice.key === "system")?.tokens, 1600);
    assert.deepEqual(sessionUsage(fold, []).compactions, [{ itemId: "c1", trigger: "manual", outcome: "compacted", before: 5000, after: 300 }]);
  });
});
