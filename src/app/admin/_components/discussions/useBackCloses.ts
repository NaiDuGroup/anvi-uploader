"use client";

import { useCallback, useEffect, useRef } from "react";

/** Our mark on the history entry that stands for an open full-screen window. */
const MARK = "anviDiscussion";

function markOnTop(): boolean {
  return Boolean((window.history.state as Record<string, unknown> | null)?.[MARK]);
}

/** State for a `replaceState` of the page: keeps our mark (Next adds its own part). */
export function historyStateToKeep(): Record<string, unknown> | null {
  return markOnTop() ? { [MARK]: true } : null;
}

/** The entry on top stands for an open window: a navigation should replace it, not add one more. */
export function windowEntryOnTop(): boolean {
  return typeof window !== "undefined" && markOnTop();
}

/**
 * Phones: the browser's «Back» closes the full-screen window, not the page
 * under it. An extra history entry with the same address stands for the window
 * (Next.js patches `pushState` and restores such an entry from its cache).
 * Returns the close function for × and Esc: it goes the same way back, so no
 * dead entry is left.
 */
export function useBackCloses(active: boolean, onClose: () => void): () => void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!active) return;
    // Already there: React's double mount in dev, or one window replaced by another.
    if (!markOnTop()) window.history.pushState({ [MARK]: true }, "");
    const onPop = () => onCloseRef.current();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [active]);

  return useCallback(() => {
    if (active && markOnTop()) window.history.back();
    else onCloseRef.current();
  }, [active]);
}
