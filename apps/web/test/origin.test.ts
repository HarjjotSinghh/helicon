import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { asOrigin } from "../src/origin.js";

describe("connect origin", () => {
  it("normalizes HTTP and HTTPS origins and defaults bare addresses to http://", () => {
    assert.equal(asOrigin(""), "");
    assert.equal(asOrigin("   "), "");
    assert.equal(asOrigin("localhost:3127"), "http://localhost:3127");
    assert.equal(asOrigin("192.168.1.5:3127"), "http://192.168.1.5:3127");
    assert.equal(asOrigin("https://box.example:3127/"), "https://box.example:3127");
  });

  it("rejects non-HTTP(S) schemes and invalid URLs", () => {
    assert.equal(asOrigin("ftp://x"), null);
    assert.equal(asOrigin("ws://localhost:3127"), null);
    assert.equal(asOrigin("not a url"), null);
  });
});
