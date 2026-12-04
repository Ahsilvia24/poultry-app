/** Scroll Y that pins Comments to the visible top, not above the Safari keyboard. */
export function commentsScrollYForFocus(sectionY: number, visualOffsetTop = 0, pad = 8) {
  return Math.max(0, sectionY - Math.max(0, visualOffsetTop) - pad);
}

/**
 * Room below a checklist so Comments can scroll above the keyboard.
 * iOS already shrinks the list with KeyboardAvoidingView; adding the inset
 * again shoves the field. Android and web need the inset in the content.
 */
export function checklistBottomPadding(platformOS: string, keyboardInset: number, resting = 280) {
  if (platformOS === "ios") return resting;
  return Math.max(resting, Math.max(0, keyboardInset) + 48);
}

export function visualViewportOffsetTop() {
  if (typeof window === "undefined") return 0;
  return window.visualViewport?.offsetTop ?? 0;
}
