import { useEffect, useRef, useState, type RefObject } from "react";
import { announce } from "../../app/a11y.js";
import { useController, useNow } from "../../app/context.js";
import { canRecord, openMicrophone } from "../../app/microphone.js";
import type { HeliconClient } from "../../client.js";
import { Dictation, formatTimer, type DictationState } from "../../model/dictation.js";
import { MicrophoneIcon, SquareIcon, WarningCircleIcon, XIcon } from "../ui/icons.js";
import { Tip } from "../ui/overlays.js";
import { IconButton, Spinner } from "../ui/primitives.js";

/** The last answer from each client, so a composer that mounts again shows the button from its first frame. */
const known = new WeakMap<HeliconClient, boolean>();

export interface VoiceInput {
  state: DictationState;
  toggle(): void;
  cancel(): void;
}

/**
 * Voice input for one composer, or null where it cannot work. Changing `draftKey` or unmounting drops
 * the take and releases the microphone. Escape does too, from the composer or with nothing focused.
 */
export function useVoiceInput(options: {
  draftKey: string;
  disabled: boolean;
  root: RefObject<HTMLElement | null>;
  onText: (text: string) => void;
}): VoiceInput | null {
  const { draftKey, disabled, root } = options;
  const { client } = useController();
  const [available, setAvailable] = useState(() => known.get(client) ?? false);
  const [state, setState] = useState<DictationState>({ phase: "idle" });
  const onText = useRef(options.onText);
  onText.current = options.onText;

  useEffect(() => {
    let live = true;
    const ask = client.transcribe && client.voiceAvailable ? client.voiceAvailable().catch(() => false) : Promise.resolve(false);
    void ask.then((yes) => {
      known.set(client, yes);
      if (live) {
        setAvailable(yes);
      }
    });
    return () => {
      live = false;
    };
  }, [client]);

  const [dictation] = useState(
    () =>
      new Dictation({
        open: openMicrophone,
        transcribe: (wav, signal) => client.transcribe?.(new Blob([wav], { type: "audio/wav" }), signal) ?? Promise.reject(new Error("Voice input is not available.")),
        onState: (next) => {
          setState(next);
          if (next.phase === "recording") {
            announce("Recording");
          } else if (next.phase === "transcribing") {
            announce("Transcribing");
          } else if (next.phase === "error") {
            announce(next.message);
          }
        },
        onText: (text) => {
          onText.current(text);
          announce("Transcript added to your message");
        },
      }),
  );

  useEffect(() => () => dictation.cancel(), [dictation, draftKey, disabled]);

  const active = state.phase === "starting" || state.phase === "recording" || state.phase === "transcribing";
  useEffect(() => {
    if (!active) {
      return;
    }
    // On the window: Safari does not focus a clicked button, so the key may land on nothing at all.
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as Node | null;
      if (event.key === "Escape" && !event.isComposing && (target === document.body || root.current?.contains(target))) {
        event.preventDefault();
        event.stopPropagation();
        dictation.cancel();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, dictation, root]);

  if (!available || disabled || !canRecord()) {
    return null;
  }
  return { state, toggle: () => dictation.toggle(), cancel: () => dictation.cancel() };
}

function Elapsed(props: { since: number }) {
  const now = useNow(200);
  return (
    <span role="timer" aria-label="Recording length" className="flex items-center gap-1.5 px-1 text-xs font-medium text-danger-text tabular-nums">
      <span aria-hidden="true" className="attention-pulse size-2 rounded-full bg-danger" />
      {formatTimer(now - props.since)}
    </span>
  );
}

/** The microphone button, with the timer and cancel button that stand beside it while a take is under way. */
export function VoiceButton(props: { voice: VoiceInput; onCancelled: () => void }) {
  const { state, toggle, cancel } = props.voice;
  const recording = state.phase === "recording";
  const waiting = state.phase === "starting" || state.phase === "transcribing";
  const label = recording
    ? "Stop recording and transcribe"
    : state.phase === "starting"
      ? "Waiting for the microphone"
      : state.phase === "transcribing"
        ? "Transcribing"
        : "Voice input";
  return (
    <>
      {recording ? <Elapsed since={state.startedAt} /> : null}
      {state.phase === "transcribing" ? (
        <span className="px-1 text-xs text-muted">
          Transcribing
          {/* It takes about as long as the clip; say so once that is long enough to wonder about. */}
          {state.seconds >= 8 ? <span className="tabular-nums">, about {state.seconds}s</span> : null}
        </span>
      ) : null}
      {recording || waiting ? (
        <Tip label="Cancel voice input" shortcut={["Esc"]}>
          <IconButton
            size="md"
            label="Cancel voice input"
            onClick={() => {
              cancel();
              props.onCancelled();
            }}
          >
            <XIcon size={14} />
          </IconButton>
        </Tip>
      ) : null}
      <Tip label={recording || waiting ? label : "Voice input, transcribed by Meta"}>
        <IconButton
          size="md"
          label={label}
          aria-disabled={waiting || undefined}
          aria-busy={waiting || undefined}
          className={recording ? "bg-danger-soft text-danger-text hover:bg-danger-soft hover:text-danger-text" : undefined}
          onClick={toggle}
        >
          {waiting ? <Spinner size={13} /> : recording ? <SquareIcon weight="fill" size={11} /> : <MicrophoneIcon size={16} />}
        </IconButton>
      </Tip>
    </>
  );
}

/** Why the last take came to nothing, until it is dismissed, typed over or tried again. */
export function VoiceError(props: { voice: VoiceInput; onDismissed: () => void }) {
  if (props.voice.state.phase !== "error") {
    return null;
  }
  return (
    <div className="flex items-start gap-1.5 px-4 pb-1.5 text-xs text-danger-text">
      <WarningCircleIcon size={14} className="mt-px shrink-0" />
      <span className="min-w-0 flex-1">{props.voice.state.message}</span>
      <IconButton
        size="xs"
        label="Dismiss"
        className="-my-1"
        onClick={() => {
          props.voice.cancel();
          props.onDismissed();
        }}
      >
        <XIcon size={12} />
      </IconButton>
    </div>
  );
}
