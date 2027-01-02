import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { keepWoff2, woff2Only } from "../src/vite/woff2Only.js";

// The installed stylesheet, found from packages/ui, which is what depends on KaTeX. Compiled to
// dist-test/test, four levels below the repo root. An update that changes its shape fails here.
const sheet = createRequire(new URL("../../../../packages/ui/package.json", import.meta.url)).resolve("katex/dist/katex.min.css");
const css = readFileSync(sheet, "utf8");
const faces = (text: string) => text.match(/@font-face\s*\{[^}]*\}/g) ?? [];

describe("keepWoff2", () => {
  it("leaves each KaTeX font with its woff2 source alone", () => {
    const before = faces(css);
    const after = faces(keepWoff2(css));
    assert.ok(before.length > 0);
    assert.equal(after.length, before.length);
    after.forEach((face, i) => {
      const woff2 = /url\([^()]+\.woff2\)/.exec(before[i]!)?.[0];
      assert.deepEqual(face.match(/url\([^()]*\)/g), [woff2]);
    });
  });

  it("changes nothing outside the font faces", () => {
    const rest = (text: string) => text.replace(/@font-face\s*\{[^}]*\}/g, "");
    assert.equal(rest(keepWoff2(css)), rest(css));
  });

  it("leaves a font that has no woff2 alone", () => {
    const old = '@font-face{font-family:Old;src:url(a.woff) format("woff"),url(a.ttf) format("truetype")}';
    assert.equal(keepWoff2(old), old);
  });
});

describe("woff2Only", () => {
  it("touches KaTeX's stylesheet and no other", () => {
    const { transform } = woff2Only();
    assert.equal(transform(css, sheet.replaceAll("\\", "/"))?.code, keepWoff2(css));
    assert.equal(transform(css, "/repo/apps/web/src/theme.css"), null);
  });
});
