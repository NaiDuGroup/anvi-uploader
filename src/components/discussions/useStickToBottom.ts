"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** Distance from the bottom (px) that still counts as «at the bottom». */
const NEAR_BOTTOM_PX = 48;

/**
 * Chat scroll: open at the newest message, follow new messages and growing
 * content (photos loading) while the reader is at the bottom, never pull a
 * reader who scrolled up to read older messages.
 *
 * - first render with messages → jump (no animation) to the bottom;
 * - `count` grows → smooth scroll to the bottom if the reader was there
 *   (or `forceNext()` was called, e.g. after sending);
 * - an image inside finishes loading / the content resizes / the pane itself
 *   gets lower (the order card above it loads) → keep the bottom if the reader
 *   was there;
 * - `resetKey` changes (another order in the same panel) → start over.
 */
export function useStickToBottom(
  scrollRef: RefObject<HTMLElement | null>,
  count: number,
  resetKey: string,
): { forceNext: () => void } {
  const atBottom = useRef(true);
  const initialised = useRef(false);
  const prevCount = useRef(0);
  const force = useRef(false);
  /** Height of the pane at the last «keep»: a scroll event of a resized pane says nothing about the reader. */
  const paneHeight = useRef<number | null>(null);

  const toBottom = useCallback(
    (smooth: boolean) => {
      const el = scrollRef.current;
      if (!el) return;
      if (smooth) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      else el.scrollTop = el.scrollHeight;
      atBottom.current = true;
    },
    [scrollRef],
  );

  // Another thread in the same panel.
  useEffect(() => {
    initialised.current = false;
    prevCount.current = 0;
    atBottom.current = true;
  }, [resetKey]);

  // Track whether the reader is at the bottom.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      if (paneHeight.current !== null && paneHeight.current !== el.clientHeight) return;
      atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [scrollRef]);

  // New messages (and the very first render with messages).
  useLayoutEffect(() => {
    if (count === 0) {
      prevCount.current = 0;
      return;
    }
    if (!initialised.current) {
      initialised.current = true;
      toBottom(false);
    } else if (count > prevCount.current && (atBottom.current || force.current)) {
      toBottom(true);
    }
    force.current = false;
    prevCount.current = count;
  }, [count, toBottom]);

  // Content grows after render (photos load, fonts, quotes): keep the bottom.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const keep = () => {
      paneHeight.current = el.clientHeight;
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    };
    // `load` does not bubble, but it can be caught on the way down.
    el.addEventListener("load", keep, true);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(keep) : null;
    const observe = () => {
      ro?.observe(el);
      for (const child of Array.from(el.children)) ro?.observe(child);
    };
    observe();
    const mo =
      ro && typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            ro.disconnect();
            observe();
          })
        : null;
    mo?.observe(el, { childList: true });
    return () => {
      el.removeEventListener("load", keep, true);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [scrollRef]);

  const forceNext = useCallback(() => {
    force.current = true;
  }, []);
  return { forceNext };
}
