import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toWslPath, type MuseRuntime } from "@helicon/daemon";

/** `muse voice transcribe` arrived in this release. An older muse would read the words as a prompt. */
const FIRST_VOICE_VERSION = [1, 4, 2] as const;

/** Muse transcribes in about the time the clip takes to play, so a long clip is a long wait. */
export const MAX_VOICE_SECONDS = 60;
const SAMPLE_RATE = 16_000;
const WAV_HEADER_BYTES = 44;
/** A second over the limit: the page stops itself at the limit, a moment late. */
const MAX_VOICE_BYTES = WAV_HEADER_BYTES + (MAX_VOICE_SECONDS + 1) * SAMPLE_RATE * 2;
const VOICE_TIMEOUT_MS = 120_000;
/** A transcript of a minute of speech is about a kilobyte. */
const MAX_VOICE_OUTPUT = 64 * 1024;

export interface VoiceRunResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
}

/** Runs `muse voice transcribe`; aborting stops it. */
export type VoiceRunner = (command: string, args: string[], options: { timeoutMs: number; signal: AbortSignal }) => Promise<VoiceRunResult>;

export class VoiceError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly kind: string,
  ) {
    super(message);
  }
}

export const runVoice: VoiceRunner = (command, args, { timeoutMs, signal }) =>
  new Promise((done, fail) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout = (stdout + chunk).slice(0, MAX_VOICE_OUTPUT)));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr = (stderr + chunk).slice(-4000)));
    let timedOut = false;
    const stop = () => child.kill("SIGKILL");
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) {
      stop();
    }
    const settle = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    };
    child.on("error", (error) => {
      settle();
      fail(error);
    });
    child.on("close", (exitCode) => {
      settle();
      done({ stdout, stderr, exitCode, timedOut });
    });
  });

/** Whether `muse --version` names a release with `muse voice transcribe`. */
export function museHasVoice(versionText: string): boolean {
  const found = /(\d+)\.(\d+)\.(\d+)/.exec(versionText);
  if (!found) {
    return false;
  }
  for (const [i, wanted] of FIRST_VOICE_VERSION.entries()) {
    const have = Number(found[i + 1]);
    if (have !== wanted) {
      return have > wanted;
    }
  }
  return true;
}

/** The clip's path as muse sees it; null when muse runs in WSL and the temp folder is not on a drive it mounts. */
export function clipPath(file: string, platform: string, runtime: MuseRuntime): string | null {
  if (platform !== "win32" || runtime === "native") {
    return file;
  }
  try {
    return toWslPath(file);
  } catch {
    return null;
  }
}

function checkWav(clip: Buffer): void {
  const isWav =
    clip.length > WAV_HEADER_BYTES &&
    clip.toString("latin1", 0, 4) === "RIFF" &&
    clip.toString("latin1", 8, 16) === "WAVEfmt " &&
    clip.readUInt16LE(20) === 1 &&
    clip.readUInt16LE(22) === 1 &&
    clip.readUInt32LE(24) === SAMPLE_RATE &&
    clip.readUInt16LE(34) === 16;
  if (!isWav) {
    throw new VoiceError(400, "The recording has to be a 16 kHz mono 16-bit WAV.", "voiceBadAudio");
  }
}

/** Reads a clip off a request, refusing by its declared size before any of it is kept. */
export async function readClip(req: IncomingMessage): Promise<Buffer> {
  if ((req.headers["content-type"] ?? "").split(";")[0]?.trim() !== "audio/wav") {
    throw new VoiceError(415, "The recording has to be sent as audio/wav.", "voiceBadAudio");
  }
  // Node holds the body to its declared length, so this also bounds what is read below.
  const size = Number(req.headers["content-length"]);
  if (!Number.isFinite(size)) {
    throw new VoiceError(411, "The recording has to say how long it is.", "voiceBadAudio");
  }
  if (size > MAX_VOICE_BYTES) {
    throw new VoiceError(413, `Recordings can be up to ${MAX_VOICE_SECONDS} seconds long.`, "voiceTooLong");
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
  }
  const clip = Buffer.concat(chunks);
  checkWav(clip);
  return clip;
}

/** What went wrong, in Helicon's words: muse's own output may quote the account or the clip. */
function failure(result: VoiceRunResult): VoiceError | null {
  if (result.timedOut) {
    return new VoiceError(504, "Transcribing took too long. Try a shorter recording.", "voiceTimeout");
  }
  if (/usage limit/i.test(result.stderr)) {
    return new VoiceError(429, "Your Muse usage limit is reached, so speech cannot be transcribed yet.", "voiceUsageLimit");
  }
  switch (result.exitCode) {
    case 0:
      return result.stdout.trim() ? null : new VoiceError(422, "No speech heard. Try again.", "voiceNoSpeech");
    case 4:
      return new VoiceError(409, "Sign in to Muse to use voice input.", "voiceSignIn");
    case 6:
      return new VoiceError(502, "Could not reach Meta's speech service. Check your connection.", "voiceNetwork");
    case 7:
      return new VoiceError(422, "No speech heard. Try again.", "voiceNoSpeech");
    default:
      return new VoiceError(502, "Muse could not transcribe the recording. Try again.", "voiceFailed");
  }
}

/** Writes the clip to a private temp folder, has muse transcribe it, and always removes it. Nothing here is logged. */
export async function transcribeClip(
  clip: Buffer,
  run: VoiceRunner,
  plan: (file: string) => { command: string; args: string[] } | null,
  signal: AbortSignal,
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "helicon-voice-"));
  try {
    const file = join(dir, "clip.wav");
    await writeFile(file, clip, { mode: 0o600 });
    const planned = plan(file);
    if (!planned) {
      throw new VoiceError(409, "Muse in WSL cannot open this computer's temp folder.", "voiceFailed");
    }
    const result = await run(planned.command, planned.args, { timeoutMs: VOICE_TIMEOUT_MS, signal }).catch(() => {
      throw new VoiceError(502, "Could not start Muse to transcribe the recording.", "voiceFailed");
    });
    const failed = failure(result);
    if (failed) {
      throw failed;
    }
    return result.stdout.trim();
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
