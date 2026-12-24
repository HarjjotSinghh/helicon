import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { returnToDraft } from "../src/model/draft.js";

describe("a message that was not sent", () => {
  it("comes back to an empty composer as it was", () => {
    assert.equal(returnToDraft("fix the test", ""), "fix the test");
    assert.equal(returnToDraft("fix the test", " \n"), "fix the test");
  });

  it("keeps what was typed since", () => {
    assert.equal(returnToDraft("fix the test", "then push"), "fix the test\n\nthen push");
  });
});
