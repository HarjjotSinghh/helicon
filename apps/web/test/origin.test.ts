import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { asOrigin } from "../src/origin.js";

describe("asOrigin", () => {
  it("returns an empty string for empty or whitespace-only input", () => {
    assert.equal(asOrigin(""), "");
    assert.equal(asOrigin("   "), "");
  });

  it("prepends http:// when no scheme is provided", () => {
    assert.equal(asOrigin("localhost:3127"), "http://localhost:3127");
    assert.equal(asOrigin("192.168.1.5:3127"), "http://192.168.1.5:3127");
    assert.equal(asOrigin("box.example:3127/"), "http://box.example:3127");
  });

  it("preserves http:// and https:// origins", () => {
    assert.equal(asOrigin("https://box.example:3127/"), "https://box.example:3127");
    assert.equal(asOrigin("http://127.0.0.1:3127"), "http://127.0.0.1:3127");
  });

  it("rejects non-http(s) schemes and invalid URLs", () => {
    assert.equal(asOrigin("ftp://x"), null);
    assert.equal(asOrigin("ws://localhost:3127"), null);
    assert.equal(asOrigin("http://"), null);
    assert.equal(asOrigin("not a valid url"), null);
  });
});
