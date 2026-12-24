// Builds helicon-find with the real compiler and compares it, byte for byte, with the app's own search.
//
//   npm run build --workspace @helicon/daemon --workspace @helicon/server
//   node tools/blood-find/check.mjs            about 20 seconds
//   node tools/blood-find/check.mjs --prove    also breaks the program on purpose and expects each break to be caught
//
// Set BLOOD to the compiler if `blood` is not on your PATH.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const blood = process.env.BLOOD ?? "blood";
const oracle = join(here, "../../packages/server/dist/src/files.js");
if (!existsSync(oracle)) {
  console.error("Build the server first: npm run build --workspace @helicon/daemon --workspace @helicon/server");
  process.exit(2);
}
const { searchProjectFiles, SEARCH_SKIP } = await import(oracle);
const work = realpathSync(mkdtempSync(join(tmpdir(), "helicon-find-")));
const posixUser = process.getuid?.() !== 0;

// ------------------------------------------------------------------ helpers

function build(source, out) {
  execFileSync(blood, ["build", "--release", "-o", out], { cwd: source, stdio: ["ignore", "ignore", "inherit"] });
  return out;
}

/** A program that prints stdin lowercased by text.blood, in a package of its own because Blood 0.0.21 builds one entry each. */
function buildLower(source, folder) {
  mkdirSync(folder);
  for (const file of ["package.blood", "text.blood", "tables.blood"]) {
    cpSync(join(source, file), join(folder, file));
  }
  writeFileSync(join(folder, "main.blood"), LOWER);
  return build(folder, join(folder, "lower"));
}

const LOWER = `/// Prints stdin lowercased.
namespace find

pub fn main() -> u8 needs { std.sys.Stdio } {
    let input = std.bytes.Bytes.new()
    let out = std.bytes.Bytes.new()
    try {
        while std.sys.Stdio.read_in(mut input)? > 0 {}
        find.text.push_lower(mut out, input.to_str()?)
        std.sys.Stdio.write_out(out.view_of())?
        0
    } catch {
        std.sys.IoError { .. } => 1,
        std.Malformed { .. } => 1,
    }
}
`;

function run(program, args, input) {
  const done = spawnSync(program, args, { input: input ?? "", maxBuffer: 1 << 28 });
  assert.equal(done.signal, null, `${args.join(" ").slice(0, 80)} was killed`);
  return { code: done.status, out: done.stdout, text: done.stdout.toString("utf8"), err: done.stderr.toString("utf8") };
}

function put(root, path, body = path) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), body);
}

/** Small and repeatable, so a failure can be run again. */
function random(seed) {
  let s = seed;
  return (n) => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 8) % n;
}

// ----------------------------------------------------------------- fixtures

/** Names that are awkward for case, Unicode, escaping, skipping or ties. */
function edgeProject() {
  const root = join(work, "edge");
  const names = [
    "a/İstanbul.txt", "a/ΟΔΟΣ.txt", "a/ΟΔΟΣ", "ΣΑΣ/ΣΣ Σ.mdx", "a/Σ.Σ", "a/ΑΣ'Σ.ts", "a/😀 emoji file.ts", "a/😀😀.ts", "a/ﬀ-ligature.ts", "a/ẞharp.ts", "a/ǅ.ts", "a/𐐀𐐁.ts",
    "b/with space.ts", 'b/quo"te.ts', "b/back\\slash.ts", "b/new\nline.ts", "b/tab\there.ts", "b/ctl\u0001\u001f\b\f\r.ts", "b/del\u007f.ts", "b/ls\u2028ps\u2029.ts", "b/nb\u00a0sp.ts",
    "b/esc\u001b[2J\u001b]0;x\u0007.ts", "b/bidi\u202egnp.ts", '"quoted.ts', "-n", "--json", "-dash.ts",
    "node_modules/x/hidden.ts", "c/node_modules_not/ok.ts", "c/build/hidden.ts", "c/Build2/ok.ts", "c/dist.ts", "c/target", "d/.cache/hidden.ts", "d/.cached/ok.ts",
    "tie/aa/x1.ts", "tie/bb/x1.ts", "tie/cc/x1.ts", "x1/deep/er/z.ts", "x1/z.ts", "A.ts", "Z.ts", "_.ts", "~.ts", "0.ts", "é.ts", "z/y/x/w/v/u/t/deep.ts", "nfd/cafe\u0301.ts", "locked/secret.ts",
  ];
  for (const name of names) {
    put(root, name);
  }
  // Every folder the app passes over, and the same name in capitals, which it reads.
  for (const name of SEARCH_SKIP) {
    put(root, `skipped/${name}/hidden.ts`);
    put(root, `read/${name.toUpperCase()}/hidden.ts`);
  }
  // Times on either side of half a millisecond, and one before 1970.
  for (const [i, seconds] of [1750000000.1234, 1750000000.1235, 1750000000.1236, 1750000000.9999, -1.5005].entries()) {
    put(root, `t/m${i}.ts`, "x".repeat(i));
    utimesSync(join(root, `t/m${i}.ts`), seconds, seconds);
  }
  mkdirSync(join(root, "empty/nested"), { recursive: true });
  put(join(work, "outside"), "outside-secret.ts");
  symlinkSync(join(work, "outside"), join(root, "linkdir"));
  symlinkSync(root, join(root, "loop"));
  symlinkSync("A.ts", join(root, "linkfile.ts"));
  symlinkSync("nowhere.ts", join(root, "dangling.ts"));
  execFileSync("mkfifo", [join(root, "pipe.ts")]);
  chmodSync(join(root, "locked"), 0);
  return root;
}

/** An ordinary project: 3,000 files in about 400 folders. */
function plainProject() {
  const root = join(work, "plain");
  const next = random(7);
  const pick = (list) => list[next(list.length)];
  const areas = ["packages/ui", "packages/server", "apps/web", "apps/desktop", "docs", "tools"];
  const mids = ["components", "hooks", "routes", "models", "lib", "assets"];
  const topics = ["auth", "cart", "files", "search", "session", "thread", "terminal", "Sidebar", "Panel", "Button", "café", "設計"];
  const ends = [".ts", ".tsx", ".test.ts", ".css", ".json", ".mdx"];
  for (let i = 0; i < 3000; i += 1) {
    put(root, `${pick(areas)}/src/${pick(mids)}/${pick(topics)}/${pick(topics)}-${pick(topics)}${next(40)}${pick(ends)}`, "");
  }
  return root;
}

/** Past the 20,000-entry visit cap, where the app stops reading. */
function cappedProject() {
  const root = join(work, "capped");
  for (let d = 0; d < 207; d += 1) {
    const folder = join(root, `d${String(d).padStart(3, "0")}`);
    mkdirSync(folder, { recursive: true });
    for (let i = 0; i < 100; i += 1) {
      writeFileSync(join(folder, `f${i}-${d >= 195 ? "late" : "early"}.ts`), "");
    }
  }
  return root;
}

const EDGE_QUERIES = [
  "", "   ", "a", "A", "ts", ".", "/", "x1", "x1 z", "z x1", "istanbul", "i\u0307stanbul", "İstanbul", "οδος", "ΟΔΟΣ", "οδοσ", "ς", "σ", "ß", "ẞ", "ﬀ", "ff", "ǆ", "𐐨", "😀", "😀😀", "\u{1f600} file",
  "é", "e\u0301", "café", "cafe\u0301", "with space", "space with", "a a a a a", "ts ts", "quo\"te", "back\\slash", "tab\there", "nb\u00a0sp", "\u3000a\ufeffts\u2003", "\u001b", "\u202e", "\u0000", "a\u0000", "a \u0000 ts",
  "hidden", "secret", "outside", "linkfile", "dangling", "pipe", "ok", "dist", "target", "../", "..", "../../etc/passwd", "/etc/passwd", "%2e%2e", "$(id)", "`id`", "'; rm -rf", "*", "?", "[a-z]", "-n", "--json", "tie", "t/m", "m0 t",
  "\r", "a\r", "nosuchfile", "a".repeat(5000), "a ".repeat(3000), "ab ba abc cba ".repeat(200),
];

// ------------------------------------------------------------------- checks

async function expected(root, query, limit) {
  return `${JSON.stringify({ files: await searchProjectFiles(root, query, limit) })}\n`;
}

/** Every query through one `--stdin` run, against the app's walk. Returns how many answers were compared. */
async function sameAnswers(program, root, queries, limits) {
  let compared = 0;
  for (const limit of limits) {
    const got = run(program, ["-C", root, "--json", "-n", String(limit), "--stdin"], queries.map((q) => `${q}\n`).join("")).text.split("\n");
    assert.equal(got.length, queries.length + 1, "one line for each query");
    for (const [i, query] of queries.entries()) {
      assert.equal(`${got[i]}\n`, await expected(root, query, limit), `limit ${limit}, query ${JSON.stringify(query).slice(0, 60)}`);
      compared += 1;
    }
  }
  return compared;
}

/** The same, one run for each query, which scans without the bitmap. */
async function sameAlone(program, root, queries, limit) {
  let compared = 0;
  for (const query of queries.filter((q) => !q.includes("\0"))) {
    const got = run(program, ["-C", root, "--json", `--limit=${limit}`, "--", query]);
    const want = await expected(root, query, limit);
    assert.equal(got.text, want, `alone, query ${JSON.stringify(query).slice(0, 60)}`);
    assert.equal(got.code, want === '{"files":[]}\n' ? 1 : 0);
    compared += 1;
  }
  return compared;
}

function sameLowercase(program) {
  const parts = ["Σ", "Σ", "a", "Α", "'", ".", "\u0301", " ", "1", "😀", "ʰ", "\u00ad", "İ", "-", "ⓐ", "𐐀", "ª", "·", ":"];
  const next = random(7);
  const lines = [];
  for (let c = 1; c < 0x110000; c += 1) {
    if (c !== 10 && (c < 0xd800 || c > 0xdfff)) {
      lines.push(`|${String.fromCodePoint(c)}|`);
    }
  }
  for (let i = 0; i < 20_000; i += 1) {
    lines.push(Array.from({ length: 1 + next(8) }, () => parts[next(parts.length)]).join(""));
  }
  const got = run(program, [], lines.join("\n")).text.split("\n");
  // Whole text at once would let one line's letters decide the next line's sigma, so compare as one text too.
  const want = lines.join("\n").toLowerCase().split("\n");
  assert.equal(got.length, want.length);
  for (const [i, line] of want.entries()) {
    assert.equal(got[i], line, `lowercase of ${[...lines[i]].map((c) => c.codePointAt(0).toString(16)).join(" ")}`);
  }
  return lines.length;
}

function printedNames(program, root) {
  const lines = run(program, ["-C", root, "-n", "1000", "ts"]);
  assert.equal(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]/.test(lines.text), false, "nothing printed can drive a terminal");
  const names = lines.text.trimEnd().split("\n").map((line) => (line.startsWith('"') ? JSON.parse(line) : line));
  const raw = run(program, ["-C", root, "-n", "1000", "-0", "ts"]).text.split("\0");
  assert.equal(raw.pop(), "");
  assert.deepEqual(names, raw, "quoted names read back as the real ones");
  assert.ok(raw.includes("b/new\nline.ts") && raw.includes('"quoted.ts'));
  assert.equal(run(program, ["-C", root, "--stdin", "-0"], "m0 t\nnosuchfile\nm1 t\n").text, "t/m0.ts\0\0\0t/m1.ts\0\0");
  assert.equal(run(program, ["-C", root, "--stdin"], "m0 t\nnosuchfile\nm1 t").text, "t/m0.ts\n\n\nt/m1.ts\n\n");
}

function refusals(program, root) {
  const refused = (args, says, input) => {
    const got = run(program, args, input);
    assert.equal(got.code, 2, `${JSON.stringify(args).slice(0, 80)} exits 2`);
    assert.match(got.err, says);
    assert.equal(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/.test(got.err), false, "an error message cannot drive a terminal");
    return got;
  };
  refused([], /what should it find/);
  for (const n of ["0", "-1", "1.5", "ten", "", " 5", "0x10", "99999999999999999999999999"]) {
    refused(["-n", n, "a"], /whole number/);
  }
  refused(["-n"], /needs a value/);
  refused(["--root="], /needs a folder/);
  refused(["-C", ""], /needs a folder/);
  refused(["-C", join(root, "nowhere"), "a"], /cannot access/);
  refused(["-C", join(root, "A.ts"), "a"], /cannot access/);
  refused(["-C", join(root, "x\u001b[2Jy"), "a"], /cannot access "/);
  if (posixUser) {
    refused(["-C", join(root, "locked"), "a"], /cannot access/);
  }
  refused(["--stdin", "a"], /not both/);
  refused(["--json=yes", "a"], /unknown option/);
  refused(["-x", "a"], /unknown option/);
  refused(["--\u001b[2J"], /unknown option "/);
  refused(["-C", root, "a".repeat(70_000)], /longer than/);
  refused(["-C", root, "--stdin"], /line 1 is longer than/, "a".repeat(5_000_000));
  const oversized = refused(["-C", root, "--stdin"], /line 3 is longer than/, "x".repeat(65_536) + "\nm0 t\n" + "x".repeat(65_537) + "\n");
  assert.equal(oversized.text, "\nt/m0.ts\n\n", "replies before an oversized line are preserved");
  const partly = refused(["-C", root, "--stdin"], /line 2 is not UTF-8/, Buffer.from([0x6d, 0x30, 0x0a, 0xff, 0xfe, 0x0a, 0x61, 0x0a]));
  assert.equal(partly.text, "t/m0.ts\n\n", "queries before the bad line are still answered");
  // Node cannot pass broken UTF-8 as an argument, so a shell does.
  const broken = spawnSync("/bin/sh", ["-c", `"$0" -C "$1" "$(printf 'a\\377')"`, program, root]);
  assert.equal(broken.status, 2);
  assert.match(broken.stderr.toString(), /argument 4 is not UTF-8|argument 3 is not UTF-8/);
  assert.equal(run(program, ["-C", root, "--stdin"], "").code, 1, "no queries, no matches");
  assert.equal(run(program, ["--help"]).code, 0);
  assert.match(run(program, ["--version"]).text, /^helicon-find \d/);
}

function findsWhatIsThereNow(program) {
  const root = join(work, "changing");
  put(root, "src/app.ts");
  const find = (query) => run(program, ["-C", root, query]).text;
  assert.equal(find("app"), "src/app.ts\n");
  renameSync(join(root, "src/app.ts"), join(root, "src/renamed-app.ts"));
  put(root, "src/new-app.ts");
  assert.equal(find("app"), "src/new-app.ts\nsrc/renamed-app.ts\n");
  symlinkSync(root, join(work, "link-to-changing"));
  assert.equal(run(program, ["-C", join(work, "link-to-changing"), "new"]).text, "src/new-app.ts\n", "a link given as the root is followed");
  assert.equal(spawnSync(program, ["renamed"], { cwd: join(root, "src") }).stdout.toString(), "renamed-app.ts\n", "the current folder is the default");
}

/** A program on the other end of a pipe gets each answer without closing stdin first. */
async function answersAsItGoes(program, root) {
  const child = spawn(program, ["-C", root, "--stdin"]);
  const reply = () => new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error("no answer while stdin is open")), 10_000);
    child.stdout.once("data", (data) => (clearTimeout(late), resolve(data.toString())));
  });
  child.stdin.write("m0 ");
  child.stdin.write("t\n");
  assert.equal(await reply(), "t/m0.ts\n\n");
  child.stdin.write("m1 t\n");
  assert.equal(await reply(), "t/m1.ts\n\n");
  child.stdin.end();
  assert.equal(await new Promise((resolve) => child.on("close", resolve)), 0);
}

function staysOnThisMachine(program) {
  if (process.platform !== "darwin") {
    return "skipped: needs nm on macOS";
  }
  const used = execFileSync("nm", ["-u", program]).toString().split("\n").map((s) => s.trim());
  const network = used.filter((s) => /^_(socket|connect|getaddrinfo|sendto|sendmsg|nw_|CFNetwork|execv|posix_spawn|system|popen)/.test(s));
  assert.deepEqual(network, [], "the program links nothing that opens a connection or starts another program");
  return "ok";
}

/** One-line breaks. A check that misses any of these is not checking enough. */
const BREAKS = [
  ["index.blood", "VISIT_CAP: u64 = 20000", "VISIT_CAP: u64 = 20100"],
  ["index.blood", 'name == "target"', 'name == "targets"'],
  ["index.blood", "find.text.utf16_len(ix.paths[f])", "ix.paths[f].len()"],
  ["index.blood", "words[w.from[k - 1]..w.to[k - 1]]", "words[w.from[0]..w.to[0]]"],
  ["index.blood", "if found.len() >= limit {", "if found.len() > limit {"],
  ["text.blood", "{ 0x3C2 } else { 0x3C3 }", "{ 0x3C3 } else { 0x3C3 }"],
  ["main.blood", "if zero { out.push_str(path) } else { find.text.push_shown(mut out, path) }", "out.push_str(path)"],
];

async function everything(programs, projects) {
  const { find, lower } = programs;
  const next = random(11);
  const plain = Array.from({ length: 300 }, () => {
    const parts = ["auth", "cart", "Panel", "ui", "web", "ts", ".test", "css", "café", "設", "s", "1", "39", "src/", "-", "side", "zz"];
    return Array.from({ length: 1 + next(3) }, () => parts[next(parts.length)]).join(" ");
  });
  const compared =
    (await sameAnswers(find, projects.edge, EDGE_QUERIES.filter((q) => !q.includes("\n")), [1, 3, 60, 1000])) +
    (await sameAnswers(find, projects.plain, plain, [60])) +
    (await sameAnswers(find, projects.capped, ["late", "early", "d199", "d200 f9", "f99-late"], [60, 100_000])) +
    (await sameAlone(find, projects.edge, EDGE_QUERIES, 60));
  const characters = sameLowercase(lower);
  printedNames(find, projects.edge);
  refusals(find, projects.edge);
  assert.match(run(find, ["-C", projects.capped, "early"]).err, /stopped reading after 20000 entries/);
  if (posixUser) {
    assert.match(run(find, ["-C", projects.edge, "a"]).err, /passed over 1 folders?/);
  }
  await answersAsItGoes(find, projects.edge);
  return { compared, characters };
}

// ---------------------------------------------------------------------- run

let failed = false;
try {
  const projects = { edge: edgeProject(), plain: plainProject(), capped: cappedProject() };
  execFileSync(blood, ["test"], { cwd: here, stdio: "inherit" });
  mkdirSync(join(here, "build"), { recursive: true });
  const lower = buildLower(here, join(work, "lower"));
  const find = build(here, join(here, "build", "helicon-find"));
  // macOS can rewrite an accented name in its other Unicode form a couple of seconds after it is made.
  await new Promise((resolve) => setTimeout(resolve, 5000));
  const done = await everything({ find, lower }, projects);
  findsWhatIsThereNow(find);
  console.log(`same answers as the app: ${done.compared} searches, ${done.characters} lowercase lines`);
  console.log(`network and process calls: ${staysOnThisMachine(find)}`);
  if (process.argv.includes("--prove")) {
    for (const [i, [file, from, to]] of BREAKS.entries()) {
      const copy = join(work, `break${i}`);
      cpSync(here, copy, { recursive: true, filter: (path) => !/\/(build|\.blood)$/.test(path) });
      const source = readFileSync(join(copy, file), "utf8");
      assert.equal(source.split(from).length, 2, `${from} is in ${file} once`);
      writeFileSync(join(copy, file), source.replace(from, to));
      const broken = { find: build(copy, join(copy, "find")), lower: file === "text.blood" ? buildLower(copy, join(work, `lower${i}`)) : lower };
      await assert.rejects(everything(broken, projects), assert.AssertionError, `not caught: ${from} -> ${to}`);
      console.log(`caught: ${from} -> ${to}`);
    }
  }
  console.log("all checks passed");
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  if (existsSync(join(work, "edge/locked"))) {
    chmodSync(join(work, "edge/locked"), 0o755);
  }
  rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
