import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { HeliconServer } from "../src/server.js";
import { clipPath, type VoiceRunner, type VoiceRunResult } from "../src/voice.js";
import type { ExecFn } from "@helicon/daemon";

const RATE = 16_000;

/** A 16 kHz mono 16-bit WAV of the given length; every field can be bent to make a bad one. */
function wav(seconds: number, bend: { rate?: number; channels?: number; bits?: number; riff?: string } = {}): Buffer {
  const data = Buffer.alloc(Math.round(seconds * RATE) * 2, 1);
  const head = Buffer.alloc(44);
  head.write(bend.riff ?? "RIFF", 0, "latin1");
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8, "latin1");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(bend.channels ?? 1, 22);
  head.writeUInt32LE(bend.rate ?? RATE, 24);
  head.writeUInt32LE((bend.rate ?? RATE) * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(bend.bits ?? 16, 34);
  head.write("data", 36, "latin1");
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

interface Run {
  command: string;
  args: string[];
  file: string;
  bytes: Buffer;
  mode: number;
}

/** A runner that notes what it was asked to do, and that the clip was on disk while it ran. */
function recorder(result: Partial<VoiceRunResult> | Error): { runs: Run[]; run: VoiceRunner } {
  const runs: Run[] = [];
  return {
    runs,
    run: async (command, args) => {
      const file = args.at(-1) as string;
      runs.push({ command, args, file, bytes: readFileSync(file), mode: statSync(file).mode & 0o777 });
      if (result instanceof Error) {
        throw result;
      }
      return { stdout: "", stderr: "", exitCode: 0, timedOut: false, ...result };
    },
  };
}

const version =
  (text: string): ExecFn =>
  async (_command, args) =>
    args.at(-1) === "--version" ? { stdout: text, exitCode: 0 } : { stdout: "", exitCode: 127 };

async function start(run: VoiceRunner, extra: Partial<ConstructorParameters<typeof HeliconServer>[0]> = {}): Promise<string> {
  const server = new HeliconServer({
    port: 0,
    dataDir: ":memory:",
    platform: "linux",
    musePath: "/opt/muse",
    hostFactory: () => {
      throw new Error("no host in these tests");
    },
    exec: version("Muse Code 1.5.1 (1.5.1-R11278.1)\n"),
    tailTiming: { tickMs: 3_600_000 },
    voiceRunner: run,
    ...extra,
  });
  after(() => server.close());
  const bound = await server.listen();
  return `http://127.0.0.1:${bound.port}`;
}

const post = (base: string, body: Buffer, headers: Record<string, string> = {}) =>
  fetch(`${base}/api/voice/transcribe`, { method: "POST", headers: { "content-type": "audio/wav", ...headers }, body });

describe("voice transcription", () => {
  it("runs muse on the clip, returns the words and deletes the clip", async () => {
    const muse = recorder({ stdout: "  Add a test.\n" });
    const clip = wav(1);
    const response = await post(await start(muse.run), clip);

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { text: "Add a test." });
    const run = muse.runs[0] as Run;
    assert.equal(run.command, "/opt/muse");
    assert.deepEqual(run.args.slice(0, -1), ["voice", "transcribe"]);
    assert.ok(run.bytes.equals(clip));
    if (process.platform !== "win32") {
      assert.equal(run.mode, 0o600);
    }
    assert.equal(existsSync(run.file), false);
    assert.equal(existsSync(dirname(run.file)), false);
  });

  it("deletes the clip when muse fails, and says why without repeating muse's output", async () => {
    const cases: [Partial<VoiceRunResult>, number, string, RegExp][] = [
      [{ exitCode: 4, stderr: "no speech credential: secret detail" }, 409, "voiceSignIn", /sign in/i],
      [{ exitCode: 6, stderr: "cannot reach the speech service: secret detail" }, 502, "voiceNetwork", /could not reach/i],
      [{ exitCode: 7, stderr: "no words heard: secret detail" }, 422, "voiceNoSpeech", /no speech/i],
      [{ exitCode: 0, stdout: " \n" }, 422, "voiceNoSpeech", /no speech/i],
      [{ exitCode: 5, stderr: "the subscription's usage limit is reached (secret detail)" }, 429, "voiceUsageLimit", /usage limit/i],
      [{ exitCode: 1, stderr: "secret detail" }, 502, "voiceFailed", /could not transcribe/i],
      [{ exitCode: null, timedOut: true }, 504, "voiceTimeout", /too long/i],
    ];
    for (const [result, status, kind, message] of cases) {
      const muse = recorder(result);
      const response = await post(await start(muse.run), wav(1));
      const body = (await response.json()) as { error: string; kind: string };
      assert.equal(response.status, status, kind);
      assert.equal(body.kind, kind);
      assert.match(body.error, message);
      assert.doesNotMatch(body.error, /secret detail/);
      assert.equal(existsSync(dirname((muse.runs[0] as Run).file)), false, kind);
    }
  });

  it("deletes the clip when muse cannot be started", async () => {
    const muse = recorder(new Error("spawn /opt/muse ENOENT"));
    const response = await post(await start(muse.run), wav(1));
    assert.equal(response.status, 502);
    assert.equal(existsSync(dirname((muse.runs[0] as Run).file)), false);
  });

  it("stops muse and deletes the clip when the page gives up", async () => {
    let stopped: (() => void) | undefined;
    const gone = new Promise<void>((done) => (stopped = done));
    let file = "";
    const base = await start(
      (_command, args, { signal }) =>
        new Promise((done) => {
          file = args.at(-1) as string;
          signal.addEventListener("abort", () => {
            done({ stdout: "", stderr: "", exitCode: null, timedOut: false });
            stopped?.();
          });
          abort.abort();
        }),
    );
    const abort = new AbortController();
    await assert.rejects(
      fetch(`${base}/api/voice/transcribe`, { method: "POST", headers: { "content-type": "audio/wav" }, body: wav(1), signal: abort.signal }),
    );
    await gone;
    for (let i = 0; i < 50 && existsSync(dirname(file)); i += 1) {
      await new Promise((done) => setTimeout(done, 10));
    }
    assert.equal(existsSync(dirname(file)), false);
  });

  it("refuses a caller without the token or from another site, before muse runs", async () => {
    const muse = recorder({ stdout: "no" });
    const locked = await start(muse.run, { token: "secret" });
    assert.equal((await post(locked, wav(1))).status, 401);
    assert.equal((await fetch(`${locked}/api/voice`)).status, 401);
    const open = await start(muse.run);
    assert.equal((await post(open, wav(1), { origin: "https://evil.example" })).status, 403);
    assert.equal(muse.runs.length, 0);
    assert.equal((await post(locked, wav(1), { authorization: "Bearer secret" })).status, 200);
  });

  it("refuses a clip that is too big or too long, before muse runs", async () => {
    const muse = recorder({ stdout: "no" });
    const base = await start(muse.run);
    assert.equal((await post(base, Buffer.alloc(3 * 1024 * 1024))).status, 413);
    assert.equal((await post(base, wav(62))).status, 413);
    assert.equal(muse.runs.length, 0);
    assert.equal((await post(base, wav(60))).status, 200);
  });

  it("refuses anything but a 16 kHz mono 16-bit WAV", async () => {
    const muse = recorder({ stdout: "no" });
    const base = await start(muse.run);
    assert.equal((await post(base, wav(1), { "content-type": "application/json" })).status, 415);
    for (const bad of [wav(1, { riff: "OggS" }), wav(1, { rate: 48_000 }), wav(1, { channels: 2 }), wav(1, { bits: 8 }), wav(0), Buffer.from("RIFF")]) {
      assert.equal((await post(base, bad)).status, 400);
    }
    assert.equal(muse.runs.length, 0);
  });

  it("is offered only by a muse new enough to have the command", async () => {
    const muse = recorder({ stdout: "yes" });
    const available = async (text: string) => {
      const base = await start(muse.run, { exec: version(text) });
      return ((await (await fetch(`${base}/api/voice`)).json()) as { available: boolean }).available;
    };
    assert.equal(await available("Muse Code 1.5.1 (1.5.1-R11278.1)"), true);
    assert.equal(await available("Muse Code 1.4.2 (1.4.2-R1.1)"), true);
    assert.equal(await available("Muse Code 1.10.0"), true);
    assert.equal(await available("Muse Code 1.4.1 (1.4.1-R1.1)"), false);
    assert.equal(await available("nonsense"), false);

    const old = await start(muse.run, { exec: version("Muse Code 1.4.1") });
    assert.equal((await post(old, wav(1))).status, 409);
    assert.equal(muse.runs.length, 0);
  });

  it("hands muse in WSL a path it can open", () => {
    const file = "C:\\Users\\Jo Smith\\AppData\\Local\\Temp\\helicon-voice-1\\clip.wav";
    assert.equal(clipPath(file, "win32", "wsl"), "/mnt/c/Users/Jo Smith/AppData/Local/Temp/helicon-voice-1/clip.wav");
    assert.equal(clipPath(file, "win32", "native"), file);
    assert.equal(clipPath("/tmp/clip.wav", "darwin", "posix"), "/tmp/clip.wav");
    // A temp folder on a network share has no path inside WSL.
    assert.equal(clipPath("\\\\server\\share\\clip.wav", "win32", "wsl"), null);
  });
});
