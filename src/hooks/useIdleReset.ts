"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { idleTick, type IdleClock } from "@/lib/idleReset";

const ACTIVITY = ["pointerdown", "pointermove", "touchstart", "touchmove", "wheel", "keydown", "input"] as const;

/**
 * Calls `onReset` after five minutes without activity. `secondsLeft` is set for
 * the last 30 seconds: the page shows a warning whose button calls `stay` —
 * only the button, not a chance touch, keeps the page.
 */
export function useIdleReset({ active, busy, onReset }: { active: boolean; busy: boolean; onReset: () => void }): { secondsLeft: number | null; stay: () => void } {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const clock = useRef<IdleClock>({ activeAt: 0, warnedAt: null });
  const latest = useRef({ busy, onReset });
  useEffect(() => {
    latest.current = { busy, onReset };
  });
  const stay = useCallback(() => {
    clock.current = { activeAt: Date.now(), warnedAt: null };
    setSecondsLeft(null);
  }, []);
  useEffect(() => {
    if (!active) return;
    clock.current = { activeAt: Date.now(), warnedAt: null };
    const onActivity = () => {
      if (clock.current.warnedAt == null) clock.current = { ...clock.current, activeAt: Date.now() };
    };
    const tick = () => {
      const r = idleTick(clock.current, Date.now(), latest.current.busy, document.hidden);
      clock.current = r.clock;
      setSecondsLeft(r.secondsLeft);
      if (r.secondsLeft === 0) latest.current.onReset();
    };
    for (const e of ACTIVITY) window.addEventListener(e, onActivity, { capture: true, passive: true });
    // At once when the page is left (a warning on screen is taken back) and when it is shown again.
    document.addEventListener("visibilitychange", tick);
    const timer: number = window.setInterval(tick, 1000);
    return () => {
      for (const e of ACTIVITY) window.removeEventListener(e, onActivity, { capture: true });
      document.removeEventListener("visibilitychange", tick);
      window.clearInterval(timer);
      setSecondsLeft(null);
    };
  }, [active]);
  return { secondsLeft, stay };
}
