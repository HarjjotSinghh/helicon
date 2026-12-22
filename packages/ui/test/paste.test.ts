import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { filesFromClipboard } from "../src/components/composer/attachments.js";

type FakeItem = { kind: string; getAsFile: () => File | null };

function clipboard(files: File[], items: FakeItem[] = []) {
  return { files, items } as unknown as DataTransfer;
}

describe("paste from clipboard", () => {
  it("takes files straight from the clipboard", () => {
    const file = new File(["bytes"], "shot.png", { type: "image/png" });
    assert.deepEqual(filesFromClipboard(clipboard([file])), [file]);
  });

  it("takes images other apps expose as clipboard items, not files", () => {
    // Wayland screenshot and browser "copy image" flows land here: files is
    // empty while items holds the image. This is the Omarchy paste failure.
    const pasted = new File(["bytes"], "image.png", { type: "image/png" });
    const clip = clipboard([], [{ kind: "file", getAsFile: () => pasted }]);
    assert.deepEqual(filesFromClipboard(clip), [pasted]);
  });

  it("combines files and items without taking text", () => {
    const a = new File(["a"], "a.png", { type: "image/png" });
    const b = new File(["b"], "b.png", { type: "image/png" });
    const clip = clipboard(
      [a],
      [
        { kind: "string", getAsFile: () => null },
        { kind: "file", getAsFile: () => b },
        { kind: "file", getAsFile: () => null },
      ],
    );
    assert.deepEqual(filesFromClipboard(clip), [a, b]);
  });

  it("keeps one copy when files and items hold the same image", () => {
    // Chromium exposes the paste both ways as two distinct File objects, and
    // the two reads can straddle a millisecond boundary, so timestamps differ.
    const viaFiles = new File(["bytes"], "image.png", { type: "image/png", lastModified: 42 });
    const viaItems = new File(["bytes"], "image.png", { type: "image/png", lastModified: 43 });
    assert.notEqual(viaFiles, viaItems);
    const clip = clipboard([viaFiles], [{ kind: "file", getAsFile: () => viaItems }]);
    assert.deepEqual(filesFromClipboard(clip), [viaFiles]);
  });

  it("preserves same-named files within one source", () => {
    const a = new File(["red"], "report.txt", { type: "text/plain", lastModified: 7 });
    const b = new File(["blu"], "report.txt", { type: "text/plain", lastModified: 7 });
    assert.deepEqual(filesFromClipboard(clipboard([a, b])), [a, b]);
  });

  it("takes nothing when the clipboard holds neither", () => {
    assert.deepEqual(filesFromClipboard(null), []);
    assert.deepEqual(filesFromClipboard(undefined), []);
    assert.deepEqual(filesFromClipboard(clipboard([], [{ kind: "string", getAsFile: () => null }])), []);
  });
});
