import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  Dictation,
  encodeWav,
  formatTimer,
  insertTranscript,
  microphoneProblem,
  type DictationState,
  type Recording,
} from "../src/model/dictation.js";

describe("wav encoding", () => {
  it("writes a 16 kHz mono 16-bit PCM header that matches the data", () => {
    const bytes = encodeWav(new Float32Array(8), 16_000);
    const view = new DataView(bytes.buffer);
    const ascii = (at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));
    assert.equal(bytes.length, 44 + 16);
    assert.equal(ascii(0, 4), "RIFF");
    assert.equal(view.getUint32(4, true), bytes.length - 8);
    assert.equal(ascii(8, 8), "WAVEfmt ");
    assert.equal(view.getUint32(16, true), 16);
    assert.equal(view.getUint16(20, true), 1, "PCM");
    assert.equal(view.getUint16(22, true), 1, "mono");
    assert.equal(view.getUint32(24, true), 16_000);
    assert.equal(view.getUint32(28, true), 32_000, "bytes a second");
    assert.equal(view.getUint16(32, true), 2, "bytes a frame");
    assert.equal(view.getUint16(34, true), 16, "bits");
    assert.equal(ascii(36, 4), "data");
    assert.equal(view.getUint32(40, true), 16);
  });

  it("scales samples to 16 bits and clips what is out of range instead of wrapping it", () => {
    const view = new DataView(encodeWav(Float32Array.of(0, 1, -1, 0.5, 1.7, -1.7), 16_000).buffer);
    const samples = Array.from({ length: 6 }, (_, i) => view.getInt16(44 + i * 2, true));
    assert.deepEqual(samples, [0, 32767, -32768, 16383, 32767, -32768]);
  });
});

describe("inserting a transcript", () => {
  it("fills an empty box and leaves the caret after it", () => {
    assert.deepEqual(insertTranscript("", 0, 0, "Add a test."), { text: "Add a test.", caret: 11 });
  });

  it("goes in at the cursor, keeps the text around it, and spaces itself", () => {
    assert.deepEqual(insertTranscript("Fix the bug", 7, 7, "login"), { text: "Fix the login bug", caret: 13 });
    assert.deepEqual(insertTranscript("Fix the bug", 11, 11, "now"), { text: "Fix the bug now", caret: 15 });
    assert.deepEqual(insertTranscript("bug", 0, 0, "Fix the"), { text: "Fix the bug", caret: 7 });
  });

  it("adds no second space, and none beside a line break or before punctuation", () => {
    assert.deepEqual(insertTranscript("Fix ", 4, 4, "this"), { text: "Fix this", caret: 8 });
    assert.deepEqual(insertTranscript("One\n", 4, 4, "two"), { text: "One\ntwo", caret: 7 });
    assert.deepEqual(insertTranscript("Fix.", 3, 3, "it"), { text: "Fix it.", caret: 6 });
    assert.deepEqual(insertTranscript("call ()", 6, 6, "it"), { text: "call (it)", caret: 8 });
  });

  it("replaces only what is selected", () => {
    assert.deepEqual(insertTranscript("Fix the old bug", 8, 11, "new"), { text: "Fix the new bug", caret: 11 });
  });
});

it("shows a recording's length as minutes and seconds", () => {
  assert.deepEqual([0, 999, 9_000, 60_000, 75_500, -5].map(formatTimer), ["0:00", "0:00", "0:09", "1:00", "1:15", "0:00"]);
});

it("says what to do about a microphone that will not open", () => {
  const named = (name: string) => Object.assign(new Error("raw detail"), { name });
  assert.match(microphoneProblem(named("NotAllowedError")), /blocked/i);
  assert.match(microphoneProblem(named("NotFoundError")), /no microphone/i);
  assert.match(microphoneProblem(named("NotReadableError")), /another app/i);
  assert.doesNotMatch(microphoneProblem(named("Whatever")), /raw detail/);
});

/** A dictation over a fake microphone, noting every state, transcript and release. */
function rig(options: { open?: () => Promise<Recording>; samples?: Float32Array; transcribe?: (wav: Uint8Array, signal: AbortSignal) => Promise<string>; maxMs?: number } = {}) {
  const states: DictationState[] = [];
  const texts: string[] = [];
  const log = { closed: 0, sent: 0, signals: [] as AbortSignal[] };
  const recording: Recording = {
    finish: async () => options.samples ?? new Float32Array(16_000).fill(0.3),
    close: () => {
      log.closed += 1;
    },
  };
  let ended = () => {};
  const dictation = new Dictation({
    open: (onEnded) => {
      ended = onEnded;
      return options.open ? options.open() : Promise.resolve(recording);
    },
    transcribe: (wav, signal) => {
      log.sent += 1;
      log.signals.push(signal);
      return options.transcribe ? options.transcribe(wav, signal) : Promise.resolve("hello there");
    },
    onState: (state) => states.push(state),
    onText: (text) => texts.push(text),
    maxMs: options.maxMs ?? 60_000,
  });
  return { dictation, states, texts, log, recording, unplug: () => ended(), phases: () => states.map((s) => s.phase) };
}

const settle = () => new Promise((done) => setTimeout(done, 5));

describe("dictation", () => {
  it("records, transcribes and hands over the text, releasing the microphone before it waits", async () => {
    let closedWhenSent = -1;
    const r = rig({
      transcribe: async () => {
        closedWhenSent = r.log.closed;
        return "hello there";
      },
    });
    r.dictation.toggle();
    // Synchronous, so the button answers the click before the browser asks about the microphone.
    assert.deepEqual(r.phases(), ["starting"]);
    await settle();
    r.dictation.toggle();
    await settle();
    assert.deepEqual(r.phases(), ["starting", "recording", "transcribing", "idle"]);
    assert.deepEqual(r.texts, ["hello there"]);
    assert.equal(closedWhenSent, 1);
  });

  it("cancels a recording without sending it", async () => {
    const r = rig();
    r.dictation.toggle();
    await settle();
    r.dictation.cancel();
    await settle();
    assert.equal(r.dictation.state.phase, "idle");
    assert.equal(r.log.closed, 1);
    assert.equal(r.log.sent, 0);
    assert.deepEqual(r.texts, []);
  });

  it("releases a microphone that opens after it was cancelled", async () => {
    let open: (recording: Recording) => void = () => {};
    const r = rig({ open: () => new Promise((done) => (open = done)) });
    r.dictation.toggle();
    r.dictation.cancel();
    open(r.recording);
    await settle();
    assert.equal(r.log.closed, 1);
    assert.equal(r.dictation.state.phase, "idle");
  });

  it("drops a transcript that arrives after it was cancelled, and aborts the request", async () => {
    let answer: (text: string) => void = () => {};
    const r = rig({ transcribe: () => new Promise((done) => (answer = done)) });
    r.dictation.toggle();
    await settle();
    r.dictation.toggle();
    await settle();
    r.dictation.cancel();
    answer("too late");
    await settle();
    assert.equal(r.log.signals[0]?.aborted, true);
    assert.deepEqual(r.texts, []);
    assert.equal(r.dictation.state.phase, "idle");
  });

  it("stops by itself at the limit, and when the microphone goes away", async () => {
    const limited = rig({ maxMs: 1 });
    limited.dictation.toggle();
    await new Promise((done) => setTimeout(done, 30));
    assert.deepEqual(limited.texts, ["hello there"]);

    const unplugged = rig();
    unplugged.dictation.toggle();
    await settle();
    unplugged.unplug();
    await settle();
    assert.deepEqual(unplugged.texts, ["hello there"]);
  });

  it("reports silence itself instead of sending it", async () => {
    const r = rig({ samples: new Float32Array(16_000) });
    r.dictation.toggle();
    await settle();
    r.dictation.toggle();
    await settle();
    assert.equal(r.log.sent, 0);
    assert.deepEqual(r.dictation.state, { phase: "error", message: "No speech heard. Check your microphone and try again." });
  });

  it("shows a failure and starts again from it", async () => {
    const r = rig({ transcribe: () => Promise.reject(new Error("Sign in to Muse to use voice input.")) });
    r.dictation.toggle();
    await settle();
    r.dictation.toggle();
    await settle();
    assert.deepEqual(r.dictation.state, { phase: "error", message: "Sign in to Muse to use voice input." });
    r.dictation.toggle();
    await settle();
    assert.equal(r.dictation.state.phase, "recording");
    r.dictation.cancel();
  });
});
