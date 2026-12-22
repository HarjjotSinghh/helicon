type Mirror = (key: string, value: string | null) => void;

let mirror: Mirror | null = null;

/** Also hands every write below to `next`, for a host whose page starts with empty local storage each run. */
export function mirrorLocalState(next: Mirror | null): void {
  mirror = next;
}

/** Saves a value in local storage, or removes it when null. Best effort: storage can be off in some webviews. */
export function writeLocal(key: string, value: string | null): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    /* the value then lasts for the session only */
  }
  mirror?.(key, value);
}
