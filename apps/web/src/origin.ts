/** Trims a typed origin into something fetchable, or null when it is not an HTTP(S) URL. */
export function asOrigin(value: string): string | null {
  const text = value.trim().replace(/\/$/, "");
  if (!text) {
    return "";
  }
  const withScheme = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(text) ? text : `http://${text}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}
