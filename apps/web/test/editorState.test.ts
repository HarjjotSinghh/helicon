import { after, afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HeliconController, mirrorLocalState, writeLocal, type HeliconClient, type Platform } from "@helicon/ui";
import { HeliconServer } from "@helicon/server";
import { editorPlatform } from "../src/editorState.js";

/**
 * An editor extension starts its server on a new port each time, and a new port is a new origin with
 * empty local storage. These run the real server on a data folder it keeps, and give each page load
 * its own storage, the way the editor's webview does.
 */

const realFetch = globalThis.fetch;
const cleanups: (() => Promise<unknown>)[] = [];
after(async () => {
  for (const clean of cleanups.reverse()) await clean();
});
afterEach(() => {
  mirrorLocalState(null);
  globalThis.fetch = realFetch;
});

async function dataFolder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "helicon-editor-state-"));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function serve(dataDir: string) {
  const server = new HeliconServer({ port: 0, dataDir, platform: "linux", musePath: "muse", exec: async () => ({ stdout: "", exitCode: 127 }) });
  let open = true;
  const close = async () => {
    if (open) {
      open = false;
      await server.close();
    }
  };
  cleanups.push(close);
  return { origin: `http://127.0.0.1:${(await server.listen()).port}`, close };
}

/** A browser page on `origin` with nothing in its storage. `focus` makes it the page the globals belong to. */
function page(origin: string) {
  const storage = new Map<string, string>();
  const writes: Promise<unknown>[] = [];
  const window = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
      removeItem: (key: string) => void storage.delete(key),
      key: (index: number) => [...storage.keys()][index] ?? null,
      get length() {
        return storage.size;
      },
    },
    location: { hash: "", pathname: "/", search: "?host=editor" },
  });
  const focus = () => {
    (globalThis as Record<string, unknown>)["window"] = window;
    globalThis.fetch = (path, init) => {
      const request = realFetch(new URL(String(path), origin), init);
      writes.push(request.catch(() => undefined));
      return request;
    };
  };
  focus();
  /** Waits out the page's requests, and the follow-ups that finishing one sets off. Gives how many there were. */
  const saved = async (): Promise<number> => {
    for (let count = -1; count !== writes.length; ) {
      count = writes.length;
      await Promise.all(writes);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return writes.length;
  };
  return { storage, focus, saved, window };
}

/** The app's controller on this page, noting the model each new thread is asked to run on. */
function app(platform: Platform) {
  const started: (string | undefined)[] = [];
  const client = {
    startSession: async (_cwd: string, options?: { modelId?: string }) => {
      started.push(options?.modelId);
      throw new Error("far enough");
    },
  } as unknown as HeliconClient;
  const controller = new HeliconController(client, { ...platform, schedule: (fn) => (fn(), null), cancel: () => undefined });
  return { controller, started, prefs: () => controller.store.get().prefs };
}

async function patch(origin: string, entries: Record<string, unknown>): Promise<number> {
  const res = await realFetch(`${origin}/api/ui-state`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(entries) });
  return res.status;
}

describe("prefs in an editor", () => {
  it("keep the picked model after the server restarts on another port", async () => {
    const dataDir = await dataFolder();
    const first = await serve(dataDir);
    const before = page(first.origin);
    const picked = app(await editorPlatform());
    await picked.controller.setModel("muse-ember-1.1");
    await before.saved();
    // The second server is up before the first one goes, so the port is sure to differ.
    const second = await serve(dataDir);
    await first.close();
    assert.notEqual(second.origin, first.origin);

    page(second.origin);
    const { controller, started, prefs } = app(await editorPlatform());
    assert.equal(prefs().defaultModelId, "muse-ember-1.1");
    controller.navigate({ kind: "new", cwd: "/work/app" });
    await controller.send("hi");
    assert.deepEqual(started, ["muse-ember-1.1"], "the first thread already runs on it");
  });

  it("are shared by windows open at once, each saving only what it changed", async () => {
    const dataDir = await dataFolder();
    const [one, two] = [await serve(dataDir), await serve(dataDir)];
    const left = page(one.origin);
    const leftApp = app(await editorPlatform());
    const right = page(two.origin);
    const rightApp = app(await editorPlatform());

    left.focus();
    await leftApp.controller.setModel("muse-ember-1.1");
    leftApp.controller.markSeen("s-left");
    await left.saved();
    // This window loaded before that change. Saving its own must not put the old model back.
    right.focus();
    rightApp.controller.setTheme("light");
    rightApp.controller.markSeen("s-right");
    await right.saved();

    page(one.origin);
    const { prefs } = app(await editorPlatform());
    assert.equal(prefs().defaultModelId, "muse-ember-1.1");
    assert.equal(prefs().theme, "light");
    assert.deepEqual(Object.keys(prefs().lastSeen).sort(), ["s-left", "s-right"]);
  });

  it("start from the defaults when nothing was saved, or the server can't say", async () => {
    const { origin, close } = await serve(await dataFolder());
    page(origin);
    assert.equal(app(await editorPlatform()).prefs().defaultModelId, null);
    await close();
    page(origin);
    const { prefs } = app(await editorPlatform());
    assert.equal(prefs().defaultModelId, null);
    assert.equal(prefs().theme, "system");
  });

  it("drop the entries that are corrupt and keep the rest", async () => {
    const { origin } = await serve(await dataFolder());
    await patch(origin, {
      "helicon.prefs.v1/defaultModelId": "{not json",
      "helicon.prefs.v1/zoom": '"huge"',
      "helicon.prefs.v1/lastSeen": "7",
      "helicon.prefs.v1/lastSeen/s1": "5",
      "helicon.prefs.v1/theme": '"dark"',
    });
    page(origin);
    const { controller, prefs } = app(await editorPlatform());
    assert.equal(prefs().defaultModelId, null);
    assert.equal(prefs().zoom, 1);
    assert.deepEqual(prefs().lastSeen, {});
    assert.equal(prefs().theme, "dark");
    await controller.setModel("muse-ember-1.1");
    assert.equal(prefs().defaultModelId, "muse-ember-1.1", "and the pref can be set again");
  });

  it("try a save the server missed again with the next one", async () => {
    const { origin } = await serve(await dataFolder());
    const tab = page(origin);
    const { controller } = app(await editorPlatform());
    const working = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    await controller.setModel("muse-ember-1.1");
    await new Promise((resolve) => setTimeout(resolve, 0));
    globalThis.fetch = working;
    controller.setTheme("dark");
    await tab.saved();

    page(origin);
    const { prefs } = app(await editorPlatform());
    assert.equal(prefs().defaultModelId, "muse-ember-1.1");
    assert.equal(prefs().theme, "dark");
  });
});

describe("drafts and panel tabs in an editor", () => {
  it("come back on a new port, and a cleared draft stays cleared", async () => {
    const dataDir = await dataFolder();
    const first = await serve(dataDir);
    const before = page(first.origin);
    await editorPlatform();
    writeLocal("helicon.draft.s1", "half a thought");
    writeLocal("helicon.draft.s2", "sent already");
    writeLocal("helicon.draft.s2", null);
    writeLocal("helicon.panelTabs:/work/app", '["s1"]');
    // Closing the panel sends what was still waiting.
    before.window.dispatchEvent(new Event("pagehide"));
    await before.saved();

    const second = await serve(dataDir);
    const { storage } = page(second.origin);
    await editorPlatform();
    assert.deepEqual([...storage].sort(), [
      ["helicon.draft.s1", "half a thought"],
      ["helicon.panelTabs:/work/app", '["s1"]'],
    ]);
  });

  it("are sent on closing even while an earlier save is under way", async () => {
    const { origin } = await serve(await dataFolder());
    const tab = page(origin);
    await editorPlatform();
    // The first save's answer never reaches the page: it is gone by then, and so is anything waiting on it.
    const working = globalThis.fetch;
    let first = true;
    globalThis.fetch = (path, init) => {
      const request = working(path, init);
      if (!first) return request;
      first = false;
      return new Promise(() => undefined);
    };
    writeLocal("helicon.draft.s1", "half");
    tab.window.dispatchEvent(new Event("pagehide"));
    writeLocal("helicon.draft.s1", "half a thought");
    tab.window.dispatchEvent(new Event("pagehide"));
    await tab.saved();

    const { storage } = page(origin);
    await editorPlatform();
    assert.equal(storage.get("helicon.draft.s1"), "half a thought");
  });

  it("go when another window cleared them, but stay when the server can't say", async () => {
    const { origin, close } = await serve(await dataFolder());
    const tab = page(origin);
    await editorPlatform();
    writeLocal("helicon.draft.s1", "sent from the other window");
    writeLocal("helicon.draft.s2", "still being written");
    writeLocal("helicon.panelTabs:/work/app", '["s1"]');
    tab.storage.set("helicon.other", "not ours to clear");
    tab.window.dispatchEvent(new Event("pagehide"));
    await tab.saved();
    await patch(origin, { "helicon.draft.s1": null, "helicon.panelTabs:/work/app": null });

    // The same page, reloaded.
    mirrorLocalState(null);
    await editorPlatform();
    assert.deepEqual([...tab.storage.keys()].filter((key) => !key.startsWith("helicon.prefs")).sort(), ["helicon.draft.s2", "helicon.other"]);
    await close();
    await editorPlatform();
    assert.equal(tab.storage.get("helicon.draft.s2"), "still being written");
  });

  it("stay in the browser alone when no editor hosts the page", async () => {
    const { origin } = await serve(await dataFolder());
    const tab = page(origin);
    writeLocal("helicon.draft.s1", "typed on the web");
    assert.equal(tab.storage.get("helicon.draft.s1"), "typed on the web");
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(await tab.saved(), 0, "nothing was sent to the server");
  });
});
