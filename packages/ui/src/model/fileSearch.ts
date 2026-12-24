import type { FileEntry } from "../types.js";

/** An answer slower than this is worth a spinner. Quicker ones would only make it flicker. */
const SPINNER_MS = 160;

export interface FileSearchState {
  /** Null while there is nothing to search for. The last answer stays up until the next one lands. */
  results: FileEntry[] | null;
  searching: boolean;
}

/**
 * One request at a time per finder. Send the first keystroke immediately, then only the latest query when the
 * pending request settles. Only the answer to what is in the field now is ever shown or opened.
 */
export class FileSearch {
  private words = "";
  /** Goes up with every change of the field, so an answer can tell whether it is still wanted. */
  private asked = 0;
  private pending = false;
  private openFirst = false;
  private state: FileSearchState = { results: null, searching: false };
  /** The change `state.results` answers. */
  private answered = 0;
  private spinner: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly run: (words: string) => Promise<FileEntry[]>,
    private readonly show: (state: FileSearchState) => void,
    private readonly open: (path: string) => void,
  ) {}

  set(query: string): void {
    const words = query.trim();
    if (words === this.words) {
      return;
    }
    this.words = words;
    this.asked += 1;
    this.openFirst = false;
    if (!words) {
      this.spinner = clear(this.spinner);
      this.update({ results: null, searching: false });
      return;
    }
    this.spinner ??= setTimeout(() => this.update({ ...this.state, searching: true }), SPINNER_MS);
    if (!this.pending) {
      this.send();
    }
  }

  /** Opens the best match: now if the list answers what is in the field, or as soon as that answer lands. */
  choose(): void {
    if (!this.words) {
      return;
    }
    if (this.answered !== this.asked) {
      this.openFirst = true;
      return;
    }
    const first = this.state.results?.[0];
    if (first) {
      this.open(first.path);
    }
  }

  /** Nothing is shown or opened after this, whatever is still out. */
  dispose(): void {
    this.words = "";
    this.asked += 1;
    this.openFirst = false;
    this.spinner = clear(this.spinner);
  }

  private send(): void {
    const asked = this.asked;
    this.pending = true;
    this.run(this.words)
      .catch((): FileEntry[] => [])
      .then((results) => {
        this.pending = false;
        if (asked === this.asked) {
          this.land(results);
        } else if (this.words) {
          this.send();
        }
      });
  }

  private land(results: FileEntry[]): void {
    this.answered = this.asked;
    this.spinner = clear(this.spinner);
    this.update({ results, searching: false });
    if (this.openFirst) {
      this.openFirst = false;
      this.choose();
    }
  }

  private update(state: FileSearchState): void {
    this.state = state;
    this.show(state);
  }
}

function clear(timer: ReturnType<typeof setTimeout> | null): null {
  if (timer) {
    clearTimeout(timer);
  }
  return null;
}
