import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { FileSearch, type FileSearchState } from "../src/model/fileSearch.js";
import type { FileEntry } from "../src/types.js";

const entry = (path: string): FileEntry => ({ name: path, path, kind: "file", size: 0, mtimeMs: 0 });
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function finder() {
  const sent: { words: string; answer: (...paths: string[]) => Promise<void>; fail: () => Promise<void> }[] = [];
  const shown: FileSearchState[] = [];
  const opened: string[] = [];
  const search = new FileSearch(
    (words) =>
      new Promise((resolve, reject) => {
        sent.push({
          words,
          answer: (...paths) => (resolve(paths.map(entry)), flush()),
          fail: () => (reject(new Error("offline")), flush()),
        });
      }),
    (state) => shown.push(state),
    (path) => opened.push(path),
  );
  const words = () => sent.map((s) => s.words);
  const list = () => shown.at(-1)?.results?.map((f) => f.path) ?? null;
  return { search, sent, shown, opened, words, list };
}

describe("file finder search", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
  afterEach(() => mock.timers.reset());

  it("sends on the first key, with no pause", async () => {
    const f = finder();
    f.search.set("a");
    assert.deepEqual(f.words(), ["a"]);
    await f.sent[0]!.answer("a.ts");
    f.search.set("ab");
    assert.deepEqual(f.words(), ["a", "ab"], "and on every later key when nothing is out");
  });

  it("sends only the latest words once the search that is out answers", async () => {
    const f = finder();
    for (const query of ["a", "ap", "app"]) {
      f.search.set(query);
    }
    assert.deepEqual(f.words(), ["a"]);
    await f.sent[0]!.answer("old.ts");
    assert.deepEqual(f.words(), ["a", "app"]);
    assert.equal(f.list(), null, "the answer to an earlier query is not shown");
    await f.sent[1]!.answer("app.ts");
    assert.deepEqual(f.list(), ["app.ts"]);
    mock.timers.tick(1000);
    assert.equal(f.sent.length, 2, "nothing is sent twice");
  });

  it("keeps only the latest query queued across long pauses, even if the first search fails", async () => {
    const f = finder();
    f.search.set("a");
    f.search.set("ap");
    mock.timers.tick(160);
    f.search.set("app");
    f.search.choose();
    mock.timers.tick(1000);
    assert.deepEqual(f.words(), ["a"]);
    assert.equal(f.shown.at(-1)?.searching, true);
    await f.sent[0]!.fail();
    assert.deepEqual(f.words(), ["a", "app"]);
    assert.deepEqual(f.opened, []);
    await f.sent[1]!.answer("app.ts");
    assert.deepEqual(f.opened, ["app.ts"]);
    assert.deepEqual(f.list(), ["app.ts"]);
  });

  it("keeps the last results up until the next answer, and spins only when that is slow", async () => {
    const f = finder();
    f.search.set("a");
    await f.sent[0]!.answer("a.ts");
    assert.ok(f.shown.every((s) => !s.searching), "a quick answer shows no spinner");
    f.search.set("ab");
    assert.deepEqual(f.list(), ["a.ts"]);
    mock.timers.tick(160);
    assert.deepEqual(f.shown.at(-1), { results: [entry("a.ts")], searching: true });
    await f.sent[1]!.answer();
    assert.deepEqual(f.shown.at(-1), { results: [], searching: false });
  });

  it("clears at once, and a late answer brings nothing back", async () => {
    const f = finder();
    f.search.set("a");
    mock.timers.tick(200);
    f.search.set("");
    assert.deepEqual(f.shown.at(-1), { results: null, searching: false });
    await f.sent[0]!.answer("a.ts");
    mock.timers.tick(1000);
    assert.deepEqual(f.shown.at(-1), { results: null, searching: false });
    assert.equal(f.sent.length, 1);
    f.search.set("a");
    assert.equal(f.sent.length, 2, "the same words are looked up again after a clear");
  });

  it("opens the first result for what is in the field, not the one still listed", async () => {
    const f = finder();
    f.search.set("a");
    await f.sent[0]!.answer("wrong.ts");
    f.search.set("app");
    f.search.choose();
    assert.deepEqual(f.opened, []);
    await f.sent[1]!.answer("app.ts", "other.ts");
    assert.deepEqual(f.opened, ["app.ts"]);
    f.search.choose();
    assert.deepEqual(f.opened, ["app.ts", "app.ts"]);
  });

  it("forgets Enter when the words change, are cleared or match nothing", async () => {
    const f = finder();
    f.search.set("a");
    f.search.choose();
    f.search.set("ab");
    await f.sent[0]!.answer("a.ts");
    await f.sent[1]!.answer("ab.ts");
    f.search.set("abc");
    f.search.choose();
    await f.sent[2]!.answer();
    f.search.set("");
    f.search.choose();
    assert.deepEqual(f.opened, []);
  });

  it("shows no matches when a search fails, and searches again on the next key", async () => {
    const f = finder();
    f.search.set("a");
    await f.sent[0]!.fail();
    assert.deepEqual(f.shown.at(-1), { results: [], searching: false });
    f.search.set("ab");
    await f.sent[1]!.answer("ab.ts");
    assert.deepEqual(f.list(), ["ab.ts"]);
  });

  it("goes quiet once disposed, with a search out, one waiting and Enter pressed", async () => {
    const f = finder();
    f.search.set("a");
    f.search.set("ab");
    f.search.choose();
    f.search.dispose();
    await f.sent[0]!.answer("a.ts");
    mock.timers.tick(1000);
    assert.equal(f.sent.length, 1);
    assert.deepEqual(f.shown, []);
    assert.deepEqual(f.opened, []);
  });

  it("does not search again for spaces around the same words", () => {
    const f = finder();
    f.search.set("a");
    f.search.set("a ");
    f.search.set("  ");
    assert.deepEqual(f.words(), ["a"]);
  });
});
