import { browserPlatform, defaultPrefs, mirrorLocalState, revivePrefs, type Platform, type Prefs } from "@helicon/ui";

/**
 * Prefs, drafts and panel tabs for a page an editor extension hosts. The extension's server listens on
 * a new port each start, so the page is a new origin with empty local storage every time. The server
 * keeps a copy in its database, which all of the editor's windows share, and the page starts from that.
 */

const STATE_PATH = "/api/ui-state";
const PREF = "helicon.prefs.v1/";
const SEEN = `${PREF}lastSeen/`;
const LOAD_TIMEOUT_MS = 5000;
/** Drafts are written per keystroke; this is how long they gather before going to the server. */
const SAVE_DELAY_MS = 300;
/** Browsers refuse a keepalive request over 64 KB; this stays under it at three bytes a character. */
const KEEPALIVE_MAX_CHARS = 20_000;

type Entries = Record<string, string>;

/** One entry per pref, and per thread seen, so two windows saving different ones don't undo each other. */
function toEntries({ lastSeen, ...prefs }: Prefs): Entries {
  const entries: Entries = {};
  for (const [name, value] of Object.entries(prefs)) {
    entries[PREF + name] = JSON.stringify(value);
  }
  for (const [sessionId, at] of Object.entries(lastSeen)) {
    entries[SEEN + sessionId] = JSON.stringify(at);
  }
  return entries;
}

/** The prefs in saved entries, less any that don't parse; `revivePrefs` checks the rest. */
function fromEntries(entries: Entries): Record<string, unknown> {
  const prefs: Record<string, unknown> = {};
  const lastSeen: Record<string, unknown> = {};
  for (const [key, text] of Object.entries(entries)) {
    if (!key.startsWith(PREF)) {
      continue;
    }
    try {
      const value = JSON.parse(text) as unknown;
      if (!key.startsWith(SEEN)) {
        prefs[key.slice(PREF.length)] = value;
      } else if (typeof value === "string") {
        lastSeen[key.slice(SEEN.length)] = value;
      }
    } catch {
      /* one unreadable pref goes back to its default; the others stand */
    }
  }
  return { ...prefs, lastSeen };
}

async function loadEntries(): Promise<Entries | null> {
  try {
    const res = await fetch(STATE_PATH, { signal: AbortSignal.timeout(LOAD_TIMEOUT_MS) });
    const body = res.ok ? ((await res.json()) as unknown) : null;
    if (!body || typeof body !== "object") {
      return null;
    }
    return Object.fromEntries(Object.entries(body).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  } catch {
    return null;
  }
}

/** Sends changed entries to the server, one request at a time so an older value never lands last. */
function saver() {
  let pending: Record<string, string | null> = {};
  let sending = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const send = async (): Promise<void> => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (sending || Object.keys(pending).length === 0) {
      return;
    }
    const batch = pending;
    pending = {};
    sending = true;
    let ok = false;
    try {
      const body = JSON.stringify(batch);
      const res = await fetch(STATE_PATH, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body,
        // Lets a save finish when the panel closes right after a change.
        keepalive: body.length <= KEEPALIVE_MAX_CHARS,
      });
      ok = res.ok;
    } catch {
      /* the server is restarting or gone */
    }
    sending = false;
    if (ok) {
      void send();
    } else {
      // Goes out with the next change.
      pending = { ...batch, ...pending };
    }
  };

  return {
    queue(entries: Record<string, string | null>): void {
      Object.assign(pending, entries);
      timer ??= setTimeout(() => void send(), SAVE_DELAY_MS);
    },
    send,
  };
}

/** Loads what the editor's server saved and keeps it up to date. The app mounts once this resolves. */
export async function editorPlatform(): Promise<Platform> {
  const browser = browserPlatform();
  const entries = await loadEntries();
  for (const [key, value] of Object.entries(entries ?? {})) {
    if (!key.startsWith(PREF)) {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        /* storage is off in this webview */
      }
    }
  }
  const saved = entries ? fromEntries(entries) : browser.loadPrefs();
  // What the page starts from, so only prefs that change here are sent and another window's stay put.
  let last = toEntries(revivePrefs(saved, defaultPrefs()));
  const { queue, send } = saver();
  mirrorLocalState((key, value) => queue({ [key]: value }));
  window.addEventListener("pagehide", () => void send());
  return {
    ...browser,
    loadPrefs: () => saved,
    savePrefs: (prefs) => {
      browser.savePrefs(prefs);
      const next = toEntries(prefs);
      queue(Object.fromEntries(Object.entries(next).filter(([key, value]) => last[key] !== value)));
      last = next;
      void send();
    },
  };
}
