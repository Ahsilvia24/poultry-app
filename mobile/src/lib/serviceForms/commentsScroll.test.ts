import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checklistBottomPadding, commentsScrollYForFocus } from "./commentsScroll.ts";

describe("commentsScrollYForFocus", () => {
  it("pins Comments just under the layout top when the visual viewport has not shifted", () => {
    assert.equal(commentsScrollYForFocus(1200, 0), 1192);
  });

  it("scrolls less when Safari shifts the visual viewport down for the keyboard", () => {
    assert.equal(commentsScrollYForFocus(1200, 280), 912);
  });

  it("never scrolls above zero", () => {
    assert.equal(commentsScrollYForFocus(10, 40), 0);
  });
});

describe("checklistBottomPadding", () => {
  it("keeps the iOS resting pad so KeyboardAvoidingView is not doubled", () => {
    assert.equal(checklistBottomPadding("ios", 360), 280);
  });

  it("grows the list on Android and web by the keyboard inset", () => {
    assert.equal(checklistBottomPadding("android", 0), 280);
    assert.equal(checklistBottomPadding("web", 320), 368);
    assert.equal(checklistBottomPadding("android", 400), 448);
  });
});
