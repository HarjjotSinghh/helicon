import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { McpFileChanged, defaultRun, directPlace, replaceFile, runWithin, shellPlace, writeScript, type McpPlace } from "../src/mcpPlace.js";

const posix = { skip: process.platform === "win32" ? "needs a POSIX shell" : false };
const folder = () => mkdtemp(join(tmpdir(), "helicon-place-"));
const noLogin = () => {
  throw new Error("not in this test");
};

/** The scripts meant for WSL and SSH, run by this computer's own `sh` with a home of its own. */
function shell(home: string, project: string, muse: string[] = ["muse"]): McpPlace {
  const env = { PATH: process.env["PATH"], HOME: home };
  return shellPlace({
    key: "test",
    label: "test",
    folder: project,
    muse,
    sh: (script) => defaultRun("sh", ["-s"], { env, input: script }),
    unreachable: (result) => new Error(`unreachable ${result.exitCode}`),
    spawnLogin: noLogin,
    headless: true,
  });
}

describe("running a command", () => {
  it("gives up on time, even when the program ignores being stopped", posix, async () => {
    const started = Date.now();
    const result = await runWithin(300)("sh", ["-c", "trap '' TERM; echo begun; sleep 3 & wait; sleep 3"], {});
    assert.ok(Date.now() - started < 2_000);
    assert.equal(result.exitCode, 255);
    assert.equal(result.stdout.trim(), "begun");
    assert.match(result.stderr, /did not finish/);
  });
});

describe("replacing a settings file", () => {
  it("writes a new file only its owner can read, and leaves nothing else behind", posix, async () => {
    const dir = await folder();
    const file = join(dir, "muse", "settings.json");
    await replaceFile(file, null, "{}\n");
    assert.equal(await readFile(file, "utf8"), "{}\n");
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    assert.deepEqual(await readdir(join(dir, "muse")), ["settings.json"]);
  });

  it("keeps a symlink and the permissions of the file behind it", posix, async () => {
    const dir = await folder();
    await writeFile(join(dir, "real.json"), "old");
    await chmod(join(dir, "real.json"), 0o666);
    await symlink("real.json", join(dir, "settings.json"));
    await replaceFile(join(dir, "settings.json"), "old", "new");
    assert.equal(await readFile(join(dir, "real.json"), "utf8"), "new");
    assert.equal((await stat(join(dir, "real.json"))).mode & 0o777, 0o666);
    assert.ok((await lstat(join(dir, "settings.json"))).isSymbolicLink());
  });

  it("creates the file a link points to, and keeps the link", posix, async () => {
    const dir = await folder();
    await symlink("dotfiles/settings.json", join(dir, "settings.json"));
    await replaceFile(join(dir, "settings.json"), null, "new");
    assert.equal(await readFile(join(dir, "dotfiles", "settings.json"), "utf8"), "new");
    assert.ok((await lstat(join(dir, "settings.json"))).isSymbolicLink());
  });

  it("follows a linked folder before going up from it", posix, async () => {
    for (const write of [replaceFile, (file: string, previous: string | null, next: string) => shell("/", "/").write(file, previous, next)]) {
      const dir = await folder();
      await mkdir(join(dir, "config"));
      await mkdir(join(dir, "other", "nested"), { recursive: true });
      await symlink("../other/nested", join(dir, "config", "linked"));
      await symlink("linked/../target.json", join(dir, "config", "settings.json"));
      await write(join(dir, "config", "settings.json"), null, "new");
      assert.equal(await readFile(join(dir, "other", "target.json"), "utf8"), "new");
      assert.equal(await readFile(join(dir, "config", "settings.json"), "utf8"), "new");
    }
  });

  it("refuses links that lead in a circle", posix, async () => {
    const dir = await folder();
    await symlink("b", join(dir, "a"));
    await symlink("a", join(dir, "b"));
    await assert.rejects(replaceFile(join(dir, "a"), null, "new"));
    await assert.rejects(shell(dir, dir).write(join(dir, "a"), null, "new"), /unreachable 1/);
  });

  it("refuses when something else wrote to the file first", async () => {
    const file = join(await folder(), "settings.json");
    await writeFile(file, "theirs");
    await assert.rejects(replaceFile(file, "ours", "next"), McpFileChanged);
    await assert.rejects(replaceFile(file, null, "next"), McpFileChanged);
    assert.equal(await readFile(file, "utf8"), "theirs");
  });
});

describe("a Muse on this computer", () => {
  it("runs in the project's folder with the account's environment, and says when it is not there", async () => {
    const calls: unknown[] = [];
    const place = directPlace({
      key: "local:",
      plan: (args) => ({ command: "/bin/muse", args }),
      cwd: "/work/app",
      env: { XDG_CONFIG_HOME: "/config" },
      settings: "/config/muse/settings.json",
      run: async (...call) => {
        calls.push(call);
        return { stdout: "", stderr: "", exitCode: 0, missing: false };
      },
      spawnLogin: noLogin,
    });
    await place.muse(["mcp", "list"]);
    assert.deepEqual(calls, [["/bin/muse", ["mcp", "list"], { cwd: "/work/app", env: { XDG_CONFIG_HOME: "/config" } }]]);
    assert.equal((await defaultRun(join(await folder(), "nothing-here"), [], {})).missing, true);
  });
});

describe("a Muse behind a shell", posix, () => {
  it("reads and writes the user's settings, whatever is in them", async () => {
    const home = await folder();
    const place = shell(home, home);
    assert.equal(await place.read(null), null);
    const first = `{"note":"it's $HOME \`x\` \\n 日本 ${"long ".repeat(4000)}"}\n`;
    await place.write(null, null, first);
    assert.equal(await place.read(null), first);
    const file = join(home, ".config", "muse", "settings.json");
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    await place.write(null, first, "{}\n");
    assert.equal(await readFile(file, "utf8"), "{}\n");
    assert.deepEqual(await readdir(join(home, ".config", "muse")), ["settings.json"]);
  });

  it("writes through a symlink and refuses a file that changed", async () => {
    const home = await folder();
    const project = join(home, "it's a project");
    await mkdir(project);
    await writeFile(join(home, "shared.json"), "old");
    await chmod(join(home, "shared.json"), 0o644);
    await symlink("../shared.json", join(project, ".mcp.json"));
    const place = shell(home, project);
    const file = join(project, ".mcp.json");
    await place.write(file, "old", "new");
    assert.equal(await readFile(join(home, "shared.json"), "utf8"), "new");
    assert.equal((await stat(join(home, "shared.json"))).mode & 0o777, 0o644);
    assert.ok((await lstat(file)).isSymbolicLink());
    await assert.rejects(place.write(file, "old", "newer"), McpFileChanged);
    await assert.rejects(place.write(file, null, "newer"), McpFileChanged);
    assert.equal(await place.read(file), "new");
  });

  it("says a file cannot be read rather than taking it for an empty one", async () => {
    const home = await folder();
    const place = shell(home, home);
    // A folder in the file's place is unreadable for every user, root included.
    await mkdir(join(home, ".mcp.json"));
    await assert.rejects(place.read(join(home, ".mcp.json")), /cannot be read/);
    await assert.rejects(place.write(join(home, ".mcp.json"), "", "new"), /cannot be read/);
  });

  it("refuses a file that changes while the new one is being written", async () => {
    const home = await folder();
    const file = join(home, ".mcp.json");
    const script = writeScript(file, "old", "new");
    await writeFile(file, "old");
    const meddle = script.replace("\ncheck\nmv ", `\nprintf theirs > ${file}\ncheck\nmv `);
    assert.notEqual(meddle, script);
    assert.equal((await defaultRun("sh", ["-s"], { input: meddle })).exitCode, 9);
    assert.equal(await readFile(file, "utf8"), "theirs");
    assert.deepEqual(await readdir(home), [".mcp.json"]);
  });

  it("runs Muse in the project's folder and passes on its exit code", async () => {
    const home = await folder();
    const fake = join(home, "fake muse");
    await writeFile(fake, '#!/bin/sh\nprintf "%s|" "$PWD" "$@"\necho "not signed in" >&2\nexit 3\n', { mode: 0o755 });
    const project = join(home, "app");
    await mkdir(project);
    const result = await shell(home, project, [fake]).muse(["mcp", "logout", "a b; $(touch x)"]);
    assert.equal(result.exitCode, 3);
    assert.equal(result.stderr.trim(), "not signed in");
    assert.match(result.stdout, /\/app\|mcp\|logout\|a b; \$\(touch x\)\|$/);
    assert.equal((await shell(home, project, ["helicon-no-such-muse"]).muse([])).exitCode, 127);
  });

  it("names the connection when the folder or the shell is gone", async () => {
    const home = await folder();
    await assert.rejects(shell(home, join(home, "gone")).muse(["mcp", "list"]), /unreachable 1/);
  });
});
