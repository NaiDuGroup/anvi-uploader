"use client";

import { useCallback, useEffect, useState } from "react";
import { mark3dUnavailable } from "@/lib/studio/webgl";

/** A lost drawing context that does not come back by itself: start a new one after this long. */
const RENEW_AFTER_MS = 2500;

/**
 * Watches the 3D canvases inside the element `watch` is the ref of. The browser may take a
 * context away (graphics driver restart, a phone short of memory); what three.js
 * restores itself lacks the studio light, so the 3D is mounted anew: use `round`
 * as its key and show the flat picture while `lost`.
 */
export function use3dContext(): { watch: (el: HTMLElement | null) => (() => void) | undefined; round: number; lost: boolean } {
  const [round, setRound] = useState(0);
  const [lost, setLost] = useState(false);
  const renew = useCallback(() => {
    setLost(false);
    setRound((n) => n + 1);
  }, []);
  useEffect(() => {
    if (!lost) return;
    const timer: number = window.setTimeout(renew, RENEW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [lost, renew]);
  const watch = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return undefined;
      const onLost = () => setLost(true);
      // The events do not bubble, but they are captured on the way down.
      el.addEventListener("webglcontextlost", onLost, true);
      el.addEventListener("webglcontextrestored", renew, true);
      el.addEventListener("webglcontextcreationerror", mark3dUnavailable, true);
      return () => {
        el.removeEventListener("webglcontextlost", onLost, true);
        el.removeEventListener("webglcontextrestored", renew, true);
        el.removeEventListener("webglcontextcreationerror", mark3dUnavailable, true);
      };
    },
    [renew],
  );
  return { watch, round, lost };
}
