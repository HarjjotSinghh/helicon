import { browserPlatform, defaultPrefs, mirrorLocalState, revivePrefs, type Platform, type Prefs } from "@helicon/ui";

/**
 * Prefs, drafts and panel tabs for a page an editor extension hosts. The extension's server listens on
 * a new port each start, so the page is a new origin with empty local storage every time. The server
 * keeps a copy in its database, which all of the editor's windows share, and the page starts from that.
 */

const STATE_PATH = "/api/ui-state";
const PREF = "helicon.prefs.v1/";
const SEEN = `${PREF}lastSeen/`;
/** What the app writes through `writeLocal`, which the server therefore has in full. */
const MIRRORED = ["helicon.draft.", "helicon.panelTabs:"];
const LOAD_TIMEOUT_MS = 5000;
/** Drafts are written per keystroke; this is how long they gather before going to the server. */
const SAVE_DELAY_MS = 300;
/** Browsers allow 64 KB of keepalive requests at once. Closing can add a second one to a save under way. */
const KEEPALIVE_MAX_BYTES = 30_000;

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

function patchState(entries: Record<string, string | null>): Promise<Response> {
  const body = JSON.stringify(entries);
  return fetch(STATE_PATH, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body,
    // Lets a save finish when the panel closes right after a change.
    keepalive: new TextEncoder().encode(body).length <= KEEPALIVE_MAX_BYTES,
  });
}

/** Puts what the server has into local storage, and clears what another window removed since this page last ran. */
function restoreLocal(entries: Entries): void {
  try {
    const local = window.localStorage;
    const keys = Array.from({ length: local.length }, (_, index) => local.key(index) ?? "");
    for (const key of keys) {
      if (MIRRORED.some((prefix) => key.startsWith(prefix)) && !(key in entries)) {
        local.removeItem(key);
      }
    }
    for (const [key, value] of Object.entries(entries)) {
      if (!key.startsWith(PREF)) {
        local.setItem(key, value);
      }
    }
  } catch {
    /* storage is off in this webview, or full */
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
      ok = (await patchState(batch)).ok;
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
    /** For a page that is closing: what waits behind a save under way goes now, as nothing may run after it. */
    flush(): void {
      if (sending && Object.keys(pending).length > 0) {
        // Kept as pending too, so a page that lives on sends it again in its turn.
        void patchState(pending).catch(() => undefined);
      } else {
        void send();
      }
    },
  };
}

/** Loads what the editor's server saved and keeps it up to date. The app mounts once this resolves. */
export async function editorPlatform(): Promise<Platform> {
  const browser = browserPlatform();
  const entries = await loadEntries();
  if (entries) {
    restoreLocal(entries);
  }
  const saved = entries ? fromEntries(entries) : browser.loadPrefs();
  // What the page starts from, so only prefs that change here are sent and another window's stay put.
  let last = toEntries(revivePrefs(saved, defaultPrefs()));
  const { queue, send, flush } = saver();
  mirrorLocalState((key, value) => queue({ [key]: value }));
  window.addEventListener("pagehide", flush);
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
