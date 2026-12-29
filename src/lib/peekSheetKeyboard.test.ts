import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assumedKeyboardHeight } from "./holdFieldInView.ts";
import { peekSheetKeyboardPad } from "./peekSheetKeyboard.ts";

describe("peekSheetKeyboardPad", () => {
  it("leaves the sheet on the bottom when no field is focused", () => {
    assert.equal(
      peekSheetKeyboardPad({
        innerHeight: 844,
        visualHeight: 844,
        visualOffsetTop: 0,
        fieldFocused: false,
        coarsePointer: true,
      }),
      0,
    );
  });

  it("uses the visual viewport when the keyboard shrinks it", () => {
    assert.equal(
      peekSheetKeyboardPad({
        innerHeight: 844,
        visualHeight: 508,
        visualOffsetTop: 0,
        fieldFocused: true,
        coarsePointer: true,
      }),
      336,
    );
  });

  it("reserves an assumed keyboard when iOS overlays the page", () => {
    assert.equal(
      peekSheetKeyboardPad({
        innerHeight: 844,
        visualHeight: 844,
        visualOffsetTop: 0,
        fieldFocused: true,
        coarsePointer: true,
      }),
      assumedKeyboardHeight(844),
    );
  });

  it("does not invent a keyboard on a desktop pointer", () => {
    assert.equal(
      peekSheetKeyboardPad({
        innerHeight: 844,
        visualHeight: 844,
        visualOffsetTop: 0,
        fieldFocused: true,
        coarsePointer: false,
      }),
      0,
    );
  });
});
