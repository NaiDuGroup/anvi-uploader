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
 * Returns the close function for × and Esc: it goes the same way back, once, so
 * no dead entry is left — also after a turn of the phone made the window narrower
 * than the screen.
 */
export function useBackCloses(active: boolean, onClose: () => void): () => void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    // Already there: React's double mount in dev, or one window replaced by another.
    if (active && !markOnTop()) window.history.pushState({ [MARK]: true }, "");
  }, [active]);

  useEffect(() => {
    // Only a step back from our entry is about the window.
    let ours = markOnTop();
    const onPop = () => {
      if (ours && !markOnTop()) onCloseRef.current();
      ours = markOnTop();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [active]);

  const leaving = useRef(false);
  return useCallback(() => {
    if (!markOnTop()) onCloseRef.current();
    else if (!leaving.current) {
      // The entry goes a moment later: a second press must not go one more step back.
      leaving.current = true;
      window.history.back();
    }
  }, []);
}
