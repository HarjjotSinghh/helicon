import assert from "node:assert/strict";
import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, unlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { FileIndex, canTrust } from "../src/fileIndex.js";
import { searchProjectFiles } from "../src/files.js";

const made: string[] = [];
const open: FileIndex[] = [];

async function tree(files: string[]): Promise<string> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "helicon-index-")));
  made.push(root);
  for (const file of files) {
    await put(root, file);
  }
  return root;
}

async function put(root: string, file: string, text = file): Promise<void> {
  await mkdir(dirname(join(root, file)), { recursive: true });
  await writeFile(join(root, file), text);
}

function index(options: ConstructorParameters<typeof FileIndex>[0] = {}): FileIndex {
  // Folders are trusted at once here, so a change the timestamps miss would show up as a wrong answer.
  const made = new FileIndex({ settleMs: 0, ...options });
  open.push(made);
  return made;
}

/** Long enough that a folder made before it counts as settled with `settleMs: 0`. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 15));
const paths = async (found: Promise<{ path: string }[]>) => (await found).map((f) => f.path);

/** What is remembered, to prove a search used it or let it go. */
const inside = (ix: FileIndex) => (ix as unknown as { projects: Map<string, { folders: Map<string, { stamp: unknown; names: string[] }>; tooLarge: boolean; running: unknown; waiting: unknown }>; timer: unknown });

const QUERIES = ["a", "ts", ".", "/", "src app", "app src", "APP.TS", "guide", "é", "e\u0301", "İ", "i\u0307", "ος", "日本", "😀", "src/app", "no such file", "\u00a0app\u3000ts\t", "\0", "\\", "\"", "../", "..", "%2e%2e", "a a a a", "x".repeat(5000)];

async function sameAsWalk(ix: FileIndex, root: string, note: string): Promise<void> {
  for (const query of QUERIES) {
    for (const limit of [1, 3, 60]) {
      assert.deepEqual(await ix.search(root, query, limit), await searchProjectFiles(root, query, limit), `${note}: ${JSON.stringify(query.slice(0, 40))} limit ${limit}`);
    }
  }
}

const SAMPLE = [
  "README.md", "src/app.ts", "src/App/app.test.ts", "src/app/deep/er/APP.TSX", "docs/guide.md", "docs/app/index.md",
  "src/é/café.ts", "src/日本/設定.ts", "src/😀/smile.ts", "src/İstanbul.ts", "src/ΟΔΟΣ.ts", "a b/c d.ts", "it's \"odd\".ts".replace(/"/g, process.platform === "win32" ? "'" : "\""),
  "node_modules/pkg/app.ts", "src/dist/app.ts", "src/distinct/app.ts", ".git/app.ts", ".env.app", "build", "target/app.ts",
];

describe("FileIndex", () => {
  after(async () => {
    for (const ix of open) {
      ix.close();
    }
    for (const root of made) {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("gives the walk's answer, cold and from memory", async () => {
    const root = await tree(SAMPLE);
    await settle();
    const ix = index();
    await sameAsWalk(ix, root, "first");
    await sameAsWalk(ix, root, "again");
    assert.ok([...inside(ix).projects.get(root)!.folders.values()].every((f) => f.stamp), "every folder was trusted, so the second pass came from memory");
    assert.deepEqual(await ix.search(root, "   "), []);
    assert.deepEqual(await paths(ix.search(root, "app.ts pkg")), [], "node_modules is not searched");
  });

  it("follows every kind of change on the next search", async () => {
    const root = await tree(SAMPLE);
    const ix = index();
    const step = async (note: string, change: () => Promise<unknown>) => {
      await settle();
      await ix.search(root, "app");
      await change();
      await sameAsWalk(ix, root, note);
    };
    await step("file created", () => put(root, "src/app/deep/new app.ts"));
    await step("file edited", () => put(root, "src/app.ts", "a much longer body than before"));
    await step("file renamed", () => rename(join(root, "src/app.ts"), join(root, "src/app-renamed.ts")));
    await step("name changed in case only", () => rename(join(root, "README.md"), join(root, "ReadMe-app.md")));
    await step("file deleted", () => unlink(join(root, "docs/guide.md")));
    await step("folder created", () => put(root, "new/folder/app.ts"));
    await step("folder renamed", () => rename(join(root, "docs"), join(root, "manual")));
    await step("folder moved", () => rename(join(root, "manual"), join(root, "src", "manual")));
    await step("folder deleted", () => rm(join(root, "new"), { recursive: true }));
    await step("file became a folder", async () => {
      await unlink(join(root, "build"));
      await put(root, "build.app/app.ts");
    });
    await step("folder became skipped", () => rename(join(root, "src/distinct"), join(root, "src/target")));
    await step("two folders traded names", async () => {
      await rename(join(root, "src"), join(root, "swap"));
      await rename(join(root, "a b"), join(root, "src"));
      await rename(join(root, "swap"), join(root, "a b"));
    });
    assert.deepEqual(await paths(ix.search(root, "app-renamed")), ["a b/app-renamed.ts"]);
  });

  it("notices a change whose folder timestamp was set back", async () => {
    const root = await tree(["src/app.ts"]);
    const folder = join(root, "src");
    const old = new Date(Date.now() - 86_400_000);
    await utimes(folder, old, old);
    // utimes may round the requested time. Compare the two values stored on disk.
    const originalMtime = (await lstat(folder, { bigint: true })).mtimeNs;
    await settle();
    const ix = index();
    await ix.search(root, "app");
    await put(root, "src/app-new.ts");
    await utimes(folder, old, old);
    assert.equal((await lstat(folder, { bigint: true })).mtimeNs, originalMtime);
    assert.deepEqual((await paths(ix.search(root, "app"))).sort(), ["src/app-new.ts", "src/app.ts"]);
  });

  it("trusts only folder timestamps that are old enough and fine enough", () => {
    const now = 1_800_000_000_000;
    const at = (ms: number, ns = 123_456n) => BigInt(ms) * 1_000_000n + ns;
    const stamp = (mtimeNs: bigint, ctimeNs = mtimeNs) => ({ mtimeNs, ctimeNs });
    assert.equal(canTrust(stamp(at(now - 6_000)), now), true);
    assert.equal(canTrust(stamp(at(now - 4_000)), now), false, "changed 4 seconds ago");
    assert.equal(canTrust(stamp(at(now - 90_000), at(now - 1_000)), now), false, "an old time set by hand a second ago");
    assert.equal(canTrust(stamp(at(now + 60_000)), now), false, "a clock that is ahead of ours");
    assert.equal(canTrust(stamp(at(now - 60_000, 0n)), now), false, "whole seconds, as FAT keeps them");
    assert.equal(canTrust(stamp(at(now - 60_000, 0n), at(now - 60_000)), now), true, "a rounded mtime beside a fine ctime");
  });

  it("reads everything again after a minute, whatever the timestamps say", async () => {
    const root = await tree(["src/app.ts"]);
    await settle();
    let clock = Date.now();
    const ix = index({ now: () => clock });
    await ix.search(root, "app");
    inside(ix).projects.get(root)!.folders.get("src")!.names[0] = "stale-app.ts";
    assert.deepEqual(await paths(ix.search(root, "app")), ["src/stale-app.ts"]);
    clock += 60_000;
    assert.deepEqual(await paths(ix.search(root, "app")), ["src/app.ts"]);
  });

  it("reads a folder again until its timestamps have settled", async () => {
    const root = await tree(["src/app.ts"]);
    const recent = index({ settleMs: 60_000 });
    await recent.search(root, "app");
    assert.ok([...inside(recent).projects.get(root)!.folders.values()].every((f) => f.stamp === null), "a folder made just now is not trusted");
    await sameAsWalk(recent, root, "unsettled");
  });

  it("shares a check between searches, and never hands a search a check that began before it", async () => {
    const root = await tree(Array.from({ length: 300 }, (_, i) => `d${i}/app${i}.ts`));
    await settle();
    const ix = index();
    await ix.search(root, "app");
    const early = ix.search(root, "late");
    await new Promise((resolve) => setImmediate(resolve));
    await put(root, "d0/late.ts");
    const later = [ix.search(root, "late"), ix.search(root, "late.ts"), ix.search(root, "d0 late")];
    await early;
    for (const found of later) {
      assert.deepEqual(await paths(found), ["d0/late.ts"]);
    }
    const project = inside(ix).projects.get(root)!;
    assert.equal(project.running, null);
    assert.equal(project.waiting, null);
  });

  it("bounds concurrent refreshes across projects and serializes an evicted root", async () => {
    const ix = index({ maxProjects: 1 });
    const api = ix as unknown as {
      fresh(root: string): Promise<unknown>;
      check(root: string): Promise<null>;
    };
    const active = new Set<string>();
    const started: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    api.check = async (root) => {
      started.push(root);
      assert.ok(!active.has(root), "a root already being checked must wait");
      active.add(root);
      assert.ok(active.size <= 2, "the server admits at most two refreshes");
      await gate;
      active.delete(root);
      return null;
    };
    const pending = ["a", "b", "a", "c", "a"].map((root) => api.fresh(root));
    release();
    await Promise.all(pending);
    assert.deepEqual(started.sort(), ["a", "a", "b", "c"], "late searches share the next refresh");
  });

  it("keeps projects apart, one inside the other included", async () => {
    const one = await tree(["app.ts", "inner/app-inner.ts"]);
    const two = await tree(["app.ts", "app-two.ts"]);
    const ix = index();
    const [a, b, c] = await Promise.all([ix.search(one, "app"), ix.search(two, "app"), ix.search(join(one, "inner"), "app")]);
    assert.deepEqual(a.map((f) => f.path).sort(), ["app.ts", "inner/app-inner.ts"]);
    assert.deepEqual(b.map((f) => f.path).sort(), ["app-two.ts", "app.ts"]);
    assert.deepEqual(c.map((f) => f.path), ["app-inner.ts"]);
  });

  it("stays inside the project when links or a swapped folder point out of it", async () => {
    const outside = await tree(["secret-app.ts", "deep/secret-app.ts"]);
    const root = await tree(["src/app.ts", "real/app.ts"]);
    const linkType = process.platform === "win32" ? "junction" : "dir";
    await symlink(outside, join(root, "link"), linkType);
    await symlink(root, join(root, "loop"), linkType);
    await settle();
    const ix = index();
    assert.deepEqual(await paths(ix.search(root, "secret")), []);
    await rename(join(root, "real"), join(root, "gone"));
    await symlink(outside, join(root, "real"), linkType);
    assert.deepEqual(await paths(ix.search(root, "secret")), [], "a known folder that became a link is not followed");
    assert.deepEqual((await paths(ix.search(root, "app"))).sort(), ["gone/app.ts", "src/app.ts"]);
  });

  it("moves with a project folder that is a link to somewhere else now", { skip: process.platform === "win32" }, async () => {
    const [one, two, holder] = await Promise.all([tree(["one-app.ts"]), tree(["two-app.ts"]), tree([])]);
    const link = join(holder, "current");
    await symlink(one, link);
    const ix = index();
    assert.deepEqual(await paths(ix.search(link, "app")), ["one-app.ts"]);
    await unlink(link);
    await symlink(two, link);
    assert.deepEqual(await paths(ix.search(link, "app")), ["two-app.ts"]);
  });

  it("answers for a folder it may not read, and picks it up once it may", { skip: process.platform === "win32" || process.getuid?.() === 0 }, async () => {
    const root = await tree(["open/app.ts", "locked/app.ts"]);
    await chmod(join(root, "locked"), 0);
    try {
      await settle();
      const ix = index();
      assert.deepEqual(await paths(ix.search(root, "app")), ["open/app.ts"]);
      await chmod(join(root, "locked"), 0o755);
      assert.deepEqual((await paths(ix.search(root, "app"))).sort(), ["locked/app.ts", "open/app.ts"]);
    } finally {
      await chmod(join(root, "locked"), 0o755);
    }
  });

  it("says so when the project folder is gone, as the walk does", async () => {
    const root = await tree(["app.ts"]);
    const ix = index();
    await ix.search(root, "app");
    await rm(root, { recursive: true });
    await assert.rejects(ix.search(root, "app"), { status: 404 });
    await put(root, "app-back.ts");
    assert.deepEqual(await paths(ix.search(root, "app")), ["app-back.ts"]);
  });

  it("stops at the same file as the walk in a project past the visit cap", async () => {
    const root = await tree([]);
    for (let d = 0; d < 21; d += 1) {
      await mkdir(join(root, `d${d}`));
      await Promise.all(Array.from({ length: 1000 }, (_, i) => writeFile(join(root, `d${d}`, `f${i}.ts`), "")));
    }
    await settle();
    const ix = index();
    for (const query of ["d20", "d18 f999", "f5", "d19"]) {
      assert.deepEqual(await ix.search(root, query), await searchProjectFiles(root, query), query);
    }
  });

  it("walks a project too large to keep, and holds nothing for it", async () => {
    const root = await tree(SAMPLE);
    const ix = index({ maxFiles: 5 });
    await sameAsWalk(ix, root, "too large");
    assert.equal(inside(ix).projects.get(root)!.tooLarge, true);
    assert.equal(inside(ix).projects.get(root)!.folders.size, 0);
  });

  it("keeps a few projects, lets idle ones go and holds nothing after close", async () => {
    const roots = await Promise.all([1, 2, 3].map((n) => tree([`app${n}.ts`])));
    let clock = Date.now();
    const ix = index({ maxProjects: 2, idleMs: 20, now: () => clock });
    for (const root of roots) {
      await ix.search(root, "app");
    }
    assert.deepEqual([...inside(ix).projects.keys()], roots.slice(1), "the project searched longest ago went first");
    clock += 1000;
    for (let i = 0; i < 100 && inside(ix).projects.size > 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(inside(ix).projects.size, 0);
    assert.equal(inside(ix).timer, null, "no timer is left once nothing is held");
    await ix.search(roots[0]!, "app");
    ix.close();
    assert.equal(inside(ix).timer, null);
    assert.deepEqual(await paths(ix.search(roots[0]!, "app")), ["app1.ts"], "a search after close walks");
    assert.equal(inside(ix).projects.size, 0);
  });

  it("would fail these checks if an update were withheld", async () => {
    const root = await tree(["src/app.ts"]);
    await settle();
    const ix = index();
    await ix.search(root, "app");
    const src = inside(ix).projects.get(root)!.folders.get("src")!;
    await put(root, "src/app-new.ts");
    // Plant a stale folder: old names under the folder's new timestamps.
    await settle();
    src.stamp = await lstat(join(root, "src"), { bigint: true });
    await assert.rejects(sameAsWalk(ix, root, "planted"), assert.AssertionError);
  });

  it("uses no file watcher", async () => {
    const source = await readFile(join(__dirname, "../src/fileIndex.js"), "utf8");
    assert.doesNotMatch(source, /\bwatch(File)?\(/);
  });
});
