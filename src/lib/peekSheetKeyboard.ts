import { assumedKeyboardHeight, FIELD_KEYBOARD_LIFT_PX } from "./holdFieldInView";

const SKIP_INPUT_TYPES = new Set([
  "hidden",
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "file",
  "image",
  "range",
  "color",
]);

/** True when the focused control opens the phone keyboard. */
export function isPeekSheetTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement) return !target.disabled && !target.readOnly;
  if (!(target instanceof HTMLInputElement)) return false;
  if (target.disabled || target.readOnly) return false;
  return !SKIP_INPUT_TYPES.has((target.type || "text").toLowerCase());
}

/**
 * How far to lift a bottom sheet so the phone keyboard does not cover the hours.
 * iOS home-screen Safari often overlays the keyboard without shrinking the viewport.
 */
export function peekSheetKeyboardPad(metrics: {
  innerHeight: number;
  visualHeight: number | null;
  visualOffsetTop: number;
  fieldFocused: boolean;
  coarsePointer: boolean;
}): number {
  const visualHeight =
    metrics.visualHeight == null || metrics.visualHeight <= 0
      ? metrics.innerHeight
      : metrics.visualHeight;
  const lift = Math.max(
    0,
    metrics.innerHeight - visualHeight - Math.max(0, metrics.visualOffsetTop),
  );
  if (lift > FIELD_KEYBOARD_LIFT_PX) return Math.round(lift);
  if (metrics.fieldFocused && metrics.coarsePointer) {
    return assumedKeyboardHeight(metrics.innerHeight);
  }
  return 0;
}
