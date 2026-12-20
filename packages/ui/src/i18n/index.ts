import { en } from "./en.js";
import { zhCN } from "./zh-CN.js";

/**
 * Interface locales Helicon ships. `en` is the source of truth: its keys define the
 * message catalogue, and every other catalogue is typed against it, so a missing
 * translation is a compile error rather than a runtime surprise.
 */
export type Locale = "en" | "zh-CN";

/** One entry per shipped locale, in the order the Settings picker shows them. */
export const LOCALES: readonly { value: Locale; label: string }[] = [
  { value: "en", label: "English" },
  { value: "zh-CN", label: "简体中文" },
];

export type MsgKey = keyof typeof en;

const catalogues: Record<Locale, Record<MsgKey, string>> = { en, "zh-CN": zhCN };

let current: Locale = "en";

export function getLocale(): Locale {
  return current;
}

/**
 * Point every later `t()` call at a new locale. The controller calls this whenever
 * prefs load or the language pref changes; components read `t()` during render and
 * prefs changes already re-render the app, so no subscription is needed here.
 */
export function setLocale(locale: Locale): void {
  current = locale;
}

/**
 * Look a message up in the active locale, falling back to English, then to the key
 * itself (a missing key should look wrong, not crash). `{name}` placeholders are
 * filled from `vars`; an unfilled placeholder is left as-is.
 */
export function t(key: MsgKey, vars?: Record<string, string | number | null | undefined>): string {
  const raw = catalogues[current][key] ?? en[key] ?? key;
  if (!vars) {
    return raw;
  }
  return raw.replace(/\{(\w+)\}/g, (match, name: string) => {
    if (!Object.prototype.hasOwnProperty.call(vars, name)) {
      return match;
    }
    const value = vars[name];
    return value === null || value === undefined ? "" : String(value);
  });
}
