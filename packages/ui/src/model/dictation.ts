import { errorMessage } from "../client.js";

/** What Muse transcribes best, and the only shape the server takes. */
export const VOICE_SAMPLE_RATE = 16_000;
/** Matches the server's limit. Transcribing takes about as long as the clip, so this also bounds the wait. */
export const MAX_RECORDING_MS = 60_000;
/** Quieter than this at its loudest is a muted or dead microphone, not a quiet voice. */
const SILENT_PEAK = 0.004;

const NO_SPEECH = "No speech heard. Check your microphone and try again.";

/** Mono samples in -1..1 as a 16-bit PCM WAV file. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (at: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(at + i, text.charCodeAt(i));
    }
  };
  ascii(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i] as number));
    view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return bytes;
}

/** The draft with a transcript in place of the selection, spaced from the words beside it, and where the caret goes. */
export function insertTranscript(text: string, start: number, end: number, transcript: string): { text: string; caret: number } {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lead = before && !/[\s([{"'`]$/.test(before) ? " " : "";
  const trail = after && !/^[\s.,;:!?)\]}"'`]/.test(after) ? " " : "";
  const upTo = `${before}${lead}${transcript}`;
  return { text: `${upTo}${trail}${after}`, caret: upTo.length };
}

/** A recording's length as `0:07`. */
export function formatTimer(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Why the microphone would not open, and what to do about it. */
export function microphoneProblem(error: unknown): string {
  switch ((error as { name?: unknown } | null)?.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Microphone access is blocked. Allow it in your browser or system settings, then try again.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No microphone found. Connect one and try again.";
    case "NotReadableError":
      return "The microphone is not responding. Another app may be using it.";
    default:
      return "Could not start recording. Try again.";
  }
}

/** An open microphone. `close` releases it and drops the sound; `finish` stops and gives back the samples. */
export interface Recording {
  finish(): Promise<Float32Array>;
  close(): void;
}

export type DictationState =
  | { phase: "idle" }
  | { phase: "starting" }
  | { phase: "recording"; startedAt: number }
  | { phase: "transcribing"; seconds: number }
  | { phase: "error"; message: string };

export interface DictationOptions {
  /** Opens the microphone; `onEnded` fires if it goes away by itself. */
  open(onEnded: () => void): Promise<Recording>;
  transcribe(wav: Uint8Array<ArrayBuffer>, signal: AbortSignal): Promise<string>;
  onState(state: DictationState): void;
  onText(text: string): void;
  maxMs?: number;
}

/** One composer's voice input: microphone to text. It never holds the microphone while waiting for the text. */
export class Dictation {
  state: DictationState = { phase: "idle" };
  /** Bumped by every start and cancel, so an answer to an earlier take is dropped. */
  private take = 0;
  private recording: Recording | null = null;
  private limit: ReturnType<typeof setTimeout> | null = null;
  private request: AbortController | null = null;

  constructor(private readonly options: DictationOptions) {}

  /** The button: starts, or stops and transcribes. While transcribing it does nothing. */
  toggle(): void {
    if (this.state.phase === "idle" || this.state.phase === "error") {
      void this.start();
    } else if (this.state.phase === "recording") {
      void this.finish();
    }
  }

  /** Drops the take, whatever it is up to, and releases the microphone. */
  cancel(): void {
    this.take += 1;
    this.release();
    this.request?.abort();
    this.request = null;
    if (this.state.phase !== "idle") {
      this.set({ phase: "idle" });
    }
  }

  private async start(): Promise<void> {
    const take = ++this.take;
    this.set({ phase: "starting" });
    let recording: Recording;
    try {
      recording = await this.options.open(() => {
        if (this.take === take) {
          void this.finish();
        }
      });
    } catch (error) {
      this.fail(take, microphoneProblem(error));
      return;
    }
    if (this.take !== take) {
      recording.close();
      return;
    }
    this.recording = recording;
    this.limit = setTimeout(() => void this.finish(), this.options.maxMs ?? MAX_RECORDING_MS);
    this.set({ phase: "recording", startedAt: Date.now() });
  }

  private async finish(): Promise<void> {
    const recording = this.recording;
    if (this.state.phase !== "recording" || !recording) {
      return;
    }
    const take = this.take;
    this.set({ phase: "transcribing", seconds: Math.round((Date.now() - this.state.startedAt) / 1000) });
    let samples: Float32Array;
    try {
      samples = await recording.finish();
    } catch {
      this.fail(take, "Could not read the recording. Try again.");
      return;
    } finally {
      if (this.take === take) {
        this.release();
      }
    }
    if (this.take !== take) {
      return;
    }
    if (!samples.some((sample) => Math.abs(sample) > SILENT_PEAK)) {
      this.fail(take, NO_SPEECH);
      return;
    }
    const request = new AbortController();
    this.request = request;
    try {
      const text = (await this.options.transcribe(encodeWav(samples, VOICE_SAMPLE_RATE), request.signal)).trim();
      if (this.take === take) {
        this.set({ phase: "idle" });
        this.options.onText(text);
      }
    } catch (error) {
      this.fail(take, errorMessage(error));
    }
  }

  private fail(take: number, message: string): void {
    if (this.take === take) {
      this.release();
      this.set({ phase: "error", message });
    }
  }

  private release(): void {
    if (this.limit) {
      clearTimeout(this.limit);
      this.limit = null;
    }
    this.recording?.close();
    this.recording = null;
  }

  private set(state: DictationState): void {
    this.state = state;
    this.options.onState(state);
  }
}
