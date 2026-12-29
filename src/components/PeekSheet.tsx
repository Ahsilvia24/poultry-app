"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { isPeekSheetTextEntry, peekSheetKeyboardPad } from "@/lib/peekSheetKeyboard";

/** A short window over the page. The farm stays visible around it. */
export function PeekSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const [keyboardPad, setKeyboardPad] = useState(0);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;

    function syncPad() {
      const vv = window.visualViewport;
      const next = peekSheetKeyboardPad({
        innerHeight: window.innerHeight,
        visualHeight: vv?.height ?? null,
        visualOffsetTop: vv?.offsetTop ?? 0,
        fieldFocused: Boolean(sheet?.contains(document.activeElement) && isPeekSheetTextEntry(document.activeElement)),
        coarsePointer: window.matchMedia?.("(pointer: coarse)")?.matches ?? false,
      });
      setKeyboardPad(next);
      const active = document.activeElement;
      if (next > 0 && active instanceof HTMLElement && sheet?.contains(active)) {
        active.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }

    const timers: number[] = [];
    const onFocusIn = () => {
      // Lift after the tap finishes. Moving the sheet during the click
      // makes the release land on the dimmed page and close the window.
      timers.push(window.setTimeout(syncPad, 60));
      timers.push(window.setTimeout(syncPad, 250));
    };
    const onFocusOut = () => {
      timers.push(window.setTimeout(syncPad, 0));
    };

    sheet.addEventListener("focusin", onFocusIn);
    sheet.addEventListener("focusout", onFocusOut);
    window.visualViewport?.addEventListener("resize", syncPad);
    window.visualViewport?.addEventListener("scroll", syncPad);
    window.addEventListener("resize", syncPad);
    syncPad();
    return () => {
      for (const id of timers) window.clearTimeout(id);
      sheet.removeEventListener("focusin", onFocusIn);
      sheet.removeEventListener("focusout", onFocusOut);
      window.visualViewport?.removeEventListener("resize", syncPad);
      window.visualViewport?.removeEventListener("scroll", syncPad);
      window.removeEventListener("resize", syncPad);
    };
  }, []);

  const lifted = keyboardPad > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/25 p-3 sm:items-center sm:p-6"
      style={lifted ? { alignItems: "flex-end" } : undefined}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[70vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-stone-200 bg-white p-5 shadow-xl"
        style={
          lifted
            ? {
                marginBottom: keyboardPad,
                maxHeight: `min(70vh, calc(100dvh - ${keyboardPad + 24}px))`,
              }
            : undefined
        }
      >
        <h2 id={titleId} className="text-lg font-bold text-stone-900">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}
