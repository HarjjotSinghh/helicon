import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  FILES_WIDTH_MAX,
  FILES_WIDTH_MIN,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  Store,
  ZOOM_MAX,
  ZOOM_MIN,
  defaultPrefs,
  revivePrefs,
} from "../src/model/store.js";

describe("Store", () => {
  it("notifies listeners once per real change and skips no-op updates", () => {
    const store = new Store({ count: 0 });
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });

    store.set((s) => s);
    assert.equal(calls, 0);
    assert.equal(store.get().count, 0);

    store.set((s) => ({ count: s.count + 1 }));
    assert.equal(calls, 1);
    assert.equal(store.get().count, 1);
  });

  it("unsubscribes cleanly and snapshots listeners before notifying", () => {
    const store = new Store({ count: 0 });
    let secondCalls = 0;
    let firstCalls = 0;

    let unsubSecond = () => {};
    const unsubFirst = store.subscribe(() => {
      firstCalls += 1;
      unsubSecond();
    });
    unsubSecond = store.subscribe(() => {
      secondCalls += 1;
    });

    store.set((s) => ({ count: s.count + 1 }));
    assert.equal(firstCalls, 1);
    assert.equal(secondCalls, 1, "snapshot lets listeners added before notify finish their turn");

    unsubFirst();
    store.set((s) => ({ count: s.count + 1 }));
    assert.equal(firstCalls, 1);
    assert.equal(secondCalls, 1);
  });
});

describe("revivePrefs", () => {
  it("falls back when raw is not an object", () => {
    const fallback = defaultPrefs();
    assert.deepEqual(revivePrefs(null, fallback), fallback);
    assert.deepEqual(revivePrefs(undefined, fallback), fallback);
    assert.deepEqual(revivePrefs("bad", fallback), fallback);
    assert.deepEqual(revivePrefs(42, fallback), fallback);
  });

  it("clamps or falls back on out-of-range widths, zoom, and unknown theme", () => {
    const fallback = defaultPrefs();
    const revived = revivePrefs(
      {
        sidebarWidth: SIDEBAR_WIDTH_MIN - 1,
        filesWidth: FILES_WIDTH_MAX + 1,
        zoom: ZOOM_MIN - 0.1,
        theme: "sepia",
      },
      fallback,
    );
    assert.equal(revived.sidebarWidth, fallback.sidebarWidth);
    assert.equal(revived.filesWidth, fallback.filesWidth);
    assert.equal(revived.zoom, fallback.zoom);
    assert.equal(revived.theme, fallback.theme);

    const upper = revivePrefs(
      {
        sidebarWidth: SIDEBAR_WIDTH_MAX + 1,
        filesWidth: FILES_WIDTH_MIN - 1,
        zoom: ZOOM_MAX + 0.1,
      },
      fallback,
    );
    assert.equal(upper.sidebarWidth, fallback.sidebarWidth);
    assert.equal(upper.filesWidth, fallback.filesWidth);
    assert.equal(upper.zoom, fallback.zoom);

    const valid = revivePrefs(
      {
        sidebarWidth: SIDEBAR_WIDTH_MIN,
        filesWidth: FILES_WIDTH_MAX,
        zoom: ZOOM_MAX,
        theme: "dark",
      },
      fallback,
    );
    assert.equal(valid.sidebarWidth, SIDEBAR_WIDTH_MIN);
    assert.equal(valid.filesWidth, FILES_WIDTH_MAX);
    assert.equal(valid.zoom, ZOOM_MAX);
    assert.equal(valid.theme, "dark");
  });

  it("falls back on malformed preYolo and accepts valid preYolo values", () => {
    const fallback = defaultPrefs();

    for (const bad of [
      "nope",
      123,
      {},
      { defaultMode: "bogus", threads: {} },
      { defaultMode: "onRequest", threads: null },
      { defaultMode: "onRequest", threads: [] },
      { defaultMode: "onRequest", threads: { t1: "bogus" } },
    ]) {
      const revived = revivePrefs({ preYolo: bad }, fallback);
      assert.equal(revived.preYolo, fallback.preYolo);
    }

    assert.equal(revivePrefs({ preYolo: null }, fallback).preYolo, null);

    const good = { defaultMode: "onRequest", threads: { t1: "allowAll", t2: null } };
    assert.deepEqual(revivePrefs({ preYolo: good }, fallback).preYolo, good);
  });
});
