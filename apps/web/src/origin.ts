/** Trims a typed origin into something fetchable, or null when it is not a URL at all. */
export function asOrigin(value: string): string | null {
  const text = value.trim().replace(/\/+$/, "");
  if (!text) {
    return "";
  }
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(text) ? text : `http://${text}`;
  try {
    const parsed = new URL(withScheme);
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
      return null;
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}
