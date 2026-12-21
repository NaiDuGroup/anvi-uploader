"use client";

import { useCallback, useSyncExternalStore } from "react";

/** From this width the order column always stands beside its discussion. */
export const ORDER_COLUMN_QUERY = "(min-width: 1200px)";

/** Below this width a discussion window covers the whole screen. */
export const FULL_SCREEN_WINDOW_QUERY = "(max-width: 639.98px)";

/** Does the media query match now? False on the server and in the first client render. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
