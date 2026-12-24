import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, readlink, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, sep } from "node:path";
import type { Readable, Writable } from "node:stream";
import { decodeCliOutput } from "@helicon/daemon";
import { McpInputError } from "./mcp.js";
import { extractFramed, framedScript, shellQuote } from "./ssh.js";

/**
 * Where a Muse installation keeps its MCP settings, and how to run its CLI there: on this computer, inside WSL,
 * or on an SSH host. The last two are reached with short POSIX scripts written to a shell's stdin, so nothing in
 * a settings file ever appears on a command line.
 */

export interface RunResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  /** The program itself could not be started. */
  missing: boolean;
}

export interface RunOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  input?: string;
}

export type RunFn = (command: string, args: string[], options: RunOptions) => Promise<RunResult>;

const RUN_TIMEOUT_MS = 30_000;
/** How long a program that was asked to stop gets before it is made to. */
const KILL_AFTER_MS = 2_000;

/** Runs a short command and gives up after `limitMs`, also on a program that ignores being told to stop. Never rejects. */
export const runWithin =
  (limitMs: number): RunFn =>
  (command, args, options) =>
    new Promise((resolvePromise) => {
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      const child = spawn(command, args, { cwd: options.cwd, env: options.env ?? process.env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
      const finish = (exitCode: number, missing: boolean, failure?: string) => {
        clearTimeout(timer);
        resolvePromise({
          stdout: decodeCliOutput(Buffer.concat(stdout)),
          stderr: failure ?? decodeCliOutput(Buffer.concat(stderr)),
          exitCode,
          missing,
        });
      };
      const timer = setTimeout(() => {
        finish(255, false, `It did not finish within ${Math.round(limitMs / 1000)} seconds.`);
        child.kill();
        const force = setTimeout(() => child.kill("SIGKILL"), KILL_AFTER_MS);
        child.once("exit", () => clearTimeout(force));
        // Something it started can hold its output open long after it is gone.
        child.stdout.destroy();
        child.stderr.destroy();
      }, limitMs);
      child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
      child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
      child.on("error", (error: NodeJS.ErrnoException) => finish(127, error.code === "ENOENT", error.message));
      child.on("close", (code) => finish(code ?? 255, false));
      child.stdin.on("error", () => undefined);
      child.stdin.end(options.input ?? "");
    });

/** Runs a short command. A program that is not there comes back as `missing`. */
export const defaultRun: RunFn = runWithin(RUN_TIMEOUT_MS);

/** A running `muse mcp login`: readable output, a stdin for a pasted address, and a way to stop it. */
export interface McpLoginChild {
  /** Missing when the process could not be started. */
  pid?: number | undefined;
  stdin: Writable;
  stdout: Readable;
  stderr: Readable;
  on(event: "close" | "error", listener: (arg: unknown) => void): void;
  kill(signal?: "SIGKILL"): void;
}

export type McpLoginSpawn = (command: string, args: string[], options: Omit<RunOptions, "input">) => McpLoginChild;

export const defaultMcpLoginSpawn: McpLoginSpawn = (command, args, options) =>
  spawn(command, args, {
    cwd: options.cwd,
    env: options.env ?? process.env,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  }) as unknown as McpLoginChild;

/** The settings file changed between reading and writing it, so nothing was written. */
export class McpFileChanged extends Error {}

export interface McpPlace {
  /** The same for every project that shares this Muse installation and its user settings. */
  key: string;
  /** For people: "this computer", "WSL (Ubuntu)", "devbox". */
  label: string;
  /** Muse runs here as an ordinary process, so other agents' configs sit beside it. */
  direct: boolean;
  /** Runs `muse <args>` in the project's folder. */
  muse(args: string[]): Promise<RunResult>;
  /** Reads a settings file; `null` names the user's own. Resolves to null when there is none. */
  read(file: string | null): Promise<string | null>;
  /** Replaces a settings file, unless it no longer holds `previous`. */
  write(file: string | null, previous: string | null, next: string): Promise<void>;
  /** Starts `muse mcp login`. `headless` ones wait for the address to be pasted into stdin. */
  login(name: string): { child: McpLoginChild; headless: boolean };
}

async function readOrNull(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

const MAX_LINKS = 40;

/** The file a path leads to, also when the last link points at one that is not there yet. */
async function followLinks(path: string): Promise<string> {
  let file = path;
  for (let links = 0; links < MAX_LINKS; links++) {
    try {
      return await realpath(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
    const link = await readlink(file).catch(() => null);
    if (link === null) {
      return file;
    }
    // Left as written: a `..` after a linked folder means that folder's real parent, which only the file system knows.
    file = isAbsolute(link) ? link : `${await realpath(dirname(file))}${sep}${link}`;
  }
  throw new Error(`${path} leads through too many links.`);
}

/** Swaps a file's contents in one step, through any symlink and with the permissions it had. */
export async function replaceFile(path: string, previous: string | null, next: string): Promise<void> {
  const target = await followLinks(path);
  const check = async () => {
    if ((await readOrNull(target)) !== previous) {
      throw new McpFileChanged();
    }
  };
  await check();
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  const mode = await stat(target).then((found) => found.mode & 0o777, () => 0o600);
  const temporary = `${target}.helicon-${randomUUID()}`;
  try {
    await writeFile(temporary, next, { mode, flag: "wx" });
    // The process's umask can take permissions away from a file it creates.
    await chmod(temporary, mode);
    // Again, right before the swap: Muse or an editor may have saved the file while the new one was written.
    await check();
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export function directPlace(options: {
  key: string;
  /** Turns `muse` arguments into the command that runs them. */
  plan: (args: string[]) => { command: string; args: string[] };
  cwd: string;
  env: Record<string, string | undefined>;
  settings: string;
  run: RunFn;
  spawnLogin: McpLoginSpawn;
}): McpPlace {
  const { cwd, env } = options;
  return {
    key: options.key,
    label: "this computer",
    direct: true,
    muse: (args) => {
      const plan = options.plan(args);
      return options.run(plan.command, plan.args, { cwd, env });
    },
    read: (file) => readOrNull(file ?? options.settings),
    write: (file, previous, next) => replaceFile(file ?? options.settings, previous, next),
    login: (name) => {
      const plan = options.plan(["mcp", "login", name]);
      return { child: options.spawnLogin(plan.command, plan.args, { cwd, env }), headless: false };
    },
  };
}

const USER_SETTINGS = '"${XDG_CONFIG_HOME:-$HOME/.config}/muse/settings.json"';
const CHANGED_EXIT = 9;
const UNREADABLE_EXIT = 8;

/** `file` with symlinks followed, which plain POSIX `sh` has no single command for. */
const FOLLOW_LINKS = `links=0
while [ -L "$file" ]; do
  links=$((links + 1))
  [ "$links" -le ${MAX_LINKS} ] || { echo "$file leads through too many links." >&2; exit 1; }
  link=$(readlink "$file") || exit 1
  case $link in /*) file=$link ;; *) file=$(dirname "$file")/$link ;; esac
done`;

/** Prints what is in `file` on one line. A file that cannot be read fails, rather than looking empty. */
const CURRENT = `current() {
  if [ -e "$file" ]; then
    [ -f "$file" ] && [ -r "$file" ] && data=$(base64 < "$file") || return ${UNREADABLE_EXIT}
    printf 'found:'
    printf %s "$data" | tr -d '\\r\\n'
  else
    printf none
  fi
}`;

const encode = (text: string) => Buffer.from(text, "utf8").toString("base64");

export function readScript(file: string | null): string {
  return framedScript(`file=${file === null ? USER_SETTINGS : shellQuote(file)}
${CURRENT}
current || exit $?`);
}

export function writeScript(file: string | null, previous: string | null, next: string): string {
  return framedScript(`umask 077
file=${file === null ? USER_SETTINGS : shellQuote(file)}
${FOLLOW_LINKS}
${CURRENT}
previous='${previous === null ? "none" : `found:${encode(previous)}`}'
check() {
  now=$(current) || exit $?
  [ "$now" = "$previous" ] || exit ${CHANGED_EXIT}
}
check
mkdir -p "$(dirname "$file")" || exit 1
new="$file.helicon-$$"
trap 'rm -f "$new"' EXIT
if [ -e "$file" ]; then cp -p "$file" "$new" || exit 1; fi
next='${encode(next)}'
printf %s "$next" | base64 -d > "$new" 2>/dev/null || printf %s "$next" | base64 -D > "$new" || exit 1
[ "$(base64 < "$new" | tr -d '\\r\\n')" = "$next" ] || exit 1
check
mv -f "$new" "$file" || exit 1`);
}

export function shellPlace(options: {
  key: string;
  label: string;
  folder: string;
  /** The words that run Muse there, before its arguments. */
  muse: string[];
  /** Feeds a script to `sh -s` there. */
  sh: (script: string) => Promise<RunResult>;
  /** Turns a failed connection into an error that says what to fix. */
  unreachable: (result: RunResult) => Error;
  spawnLogin: (argv: string[]) => McpLoginChild;
  /** The sign-in page's answer cannot come back to that machine by itself. */
  headless: boolean;
}): McpPlace {
  const cd = options.folder ? `cd ${shellQuote(options.folder)} || exit 1\n` : "";
  const framed = async (script: string): Promise<{ body: string; stderr: string }> => {
    const result = await options.sh(script);
    const body = extractFramed(result.stdout);
    if (body === null) {
      if (result.exitCode === CHANGED_EXIT) {
        throw new McpFileChanged();
      }
      if (result.exitCode === UNREADABLE_EXIT) {
        throw new McpInputError("The settings file cannot be read, so Helicon left it as it is.");
      }
      throw options.unreachable(result);
    }
    return { body, stderr: result.stderr };
  };
  return {
    key: options.key,
    label: options.label,
    direct: false,
    muse: async (args) => {
      const words = [...options.muse, ...args].map(shellQuote).join(" ");
      // Muse's own exit code goes in the frame, so it is not mistaken for the connection's.
      const { body, stderr } = await framed(framedScript(`${cd}${words} </dev/null\nprintf '\\n%s' "$?"`));
      const at = body.trimEnd().lastIndexOf("\n");
      return { stdout: body.slice(0, Math.max(at, 0)), stderr, exitCode: Number(body.slice(at + 1).trim()) || 0, missing: false };
    },
    read: async (file) => {
      const body = (await framed(readScript(file))).body.trim();
      return body.startsWith("found:") ? Buffer.from(body.slice("found:".length), "base64").toString("utf8") : null;
    },
    write: async (file, previous, next) => {
      await framed(writeScript(file, previous, next));
    },
    login: (name) => ({
      child: options.spawnLogin([...options.muse, "mcp", "login", name, ...(options.headless ? ["--headless"] : [])]),
      headless: options.headless,
    }),
  };
}
