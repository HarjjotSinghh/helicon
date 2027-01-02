/**
 * KaTeX lists every font three times: woff2, then woff and ttf for browsers from before 2018. Nothing
 * Helicon runs in needs those two (its own text fonts ship as woff2 alone), yet the build copied them
 * all, about a quarter of the web build. This drops them from KaTeX's stylesheet, so they are never emitted.
 */
const SHEET = /\/katex\/dist\/katex(\.min)?\.css$/;
const FALLBACK = /,\s*url\([^()]+\.(?:woff|ttf)\)\s*format\("(?:woff|truetype)"\)/g;

/** The stylesheet without its woff and ttf sources. They only go where a woff2 comes first. */
export function keepWoff2(css: string): string {
  return css.replace(/@font-face\s*\{[^}]*\}/g, (face) => (/src:\s*url\([^()]+\.woff2\)/.test(face) ? face.replace(FALLBACK, "") : face));
}

export function woff2Only() {
  return {
    name: "helicon-woff2-only",
    enforce: "pre" as const,
    transform(code: string, id: string) {
      return SHEET.test(id) ? { code: keepWoff2(code), map: null } : null;
    },
  };
}
