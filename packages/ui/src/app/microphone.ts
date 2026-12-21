import { VOICE_SAMPLE_RATE, type Recording } from "../model/dictation.js";
import { isEditorHosted } from "./host.js";

/** Whether this page may open a microphone at all: never over plain http to another machine, nor inside an editor's webview. */
export function canRecord(): boolean {
  if (typeof window === "undefined" || !window.isSecureContext || isEditorHosted()) {
    return false;
  }
  const policy = (document as { featurePolicy?: { allowsFeature(name: string): boolean } }).featurePolicy;
  return (
    typeof navigator.mediaDevices?.getUserMedia === "function" &&
    typeof MediaRecorder === "function" &&
    typeof OfflineAudioContext === "function" &&
    policy?.allowsFeature("microphone") !== false
  );
}

/** Decodes whatever the browser recorded, resampled to what Muse takes and mixed down to one channel. */
async function toSamples(clip: Blob): Promise<Float32Array> {
  if (clip.size === 0) {
    return new Float32Array(0);
  }
  const audio = await new OfflineAudioContext(1, 1, VOICE_SAMPLE_RATE).decodeAudioData(await clip.arrayBuffer());
  const mono = new Float32Array(audio.length);
  for (let channel = 0; channel < audio.numberOfChannels; channel += 1) {
    audio.getChannelData(channel).forEach((sample, i) => {
      mono[i] = (mono[i] as number) + sample / audio.numberOfChannels;
    });
  }
  return mono;
}

/** Asks for the microphone and records until told to stop. */
export async function openMicrophone(onEnded: () => void): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const release = () => stream.getTracks().forEach((track) => track.stop());
  try {
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.addEventListener("dataavailable", (event) => chunks.push(event.data));
    // Also fires when the microphone is unplugged or its permission is taken back.
    const stopped = new Promise<void>((done) => recorder.addEventListener("stop", () => done()));
    void stopped.then(onEnded);
    const stop = () => {
      if (recorder.state !== "inactive") {
        recorder.stop();
      }
      release();
    };
    recorder.start();
    return {
      close: stop,
      finish: async () => {
        stop();
        await stopped;
        return toSamples(new Blob(chunks, { type: recorder.mimeType }));
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}
