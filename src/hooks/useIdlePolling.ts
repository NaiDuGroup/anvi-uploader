"use client";

import { useEffect, useRef, useState } from "react";
// Side effect: starts the input listeners of the read receipts early.
import "@/lib/discussions/attention";

/**
 * Polling that stops when nobody is looking.
 *
 * The production database sleeps after a few minutes without queries. A tab
 * left open overnight (or the workshop board on a wall monitor) that keeps
 * polling the API keeps it awake around the clock. Polling is allowed only
 * while the tab is visible AND someone touched the page (mouse, key, touch,
 * scroll, focus) within the idle timeout. On resume — tab shown again or the
 * first movement after the pause — the poll runs once right away so the
 * screen is fresh.
 */

export const DEFAULT_IDLE_MS = 20 * 60 * 1000;

const ACTIVITY_EVENTS = [
  "mousemove",
  "pointerdown",
  "keydown",
  "wheel",
  "touchstart",
  "scroll",
  "focus",
] as const;

export interface IdleTrackerDeps {
  now(): number;
  isHidden(): boolean;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface IdleTracker {
  /** Visible and active within the idle timeout. */
  isAllowed(): boolean;
  /** Call on any user input. Cheap: only state changes notify. */
  activity(): void;
  /** Call on `visibilitychange`; becoming visible counts as activity. */
  visibilityChanged(): void;
  dispose(): void;
}

/**
 * Pure idle/visibility state machine (no DOM), so it can be unit-tested.
 * One timer at a time, armed for "last activity + idleMs" and re-armed only
 * when it fires early — mousemove storms never touch the timer.
 */
export function createIdleTracker(
  idleMs: number,
  deps: IdleTrackerDeps,
  onChange: (allowed: boolean) => void,
): IdleTracker {
  let lastActivity = deps.now();
  let hidden = deps.isHidden();
  let idle = false;
  let timer: unknown = null;
  let disposed = false;

  const allowed = () => !hidden && !idle;

  const emitIfChanged = (prev: boolean) => {
    const cur = allowed();
    if (cur !== prev && !disposed) onChange(cur);
  };

  const onTimer = () => {
    timer = null;
    if (disposed) return;
    if (deps.now() - lastActivity >= idleMs) {
      const prev = allowed();
      idle = true;
      emitIfChanged(prev);
    } else {
      arm();
    }
  };

  const arm = () => {
    if (timer !== null || disposed) return;
    const wait = Math.max(0, lastActivity + idleMs - deps.now());
    timer = deps.setTimeout(onTimer, wait);
  };

  const touch = () => {
    lastActivity = deps.now();
    idle = false;
    arm();
  };

  arm();

  return {
    isAllowed: allowed,
    activity() {
      const prev = allowed();
      touch();
      emitIfChanged(prev);
    },
    visibilityChanged() {
      const prev = allowed();
      hidden = deps.isHidden();
      if (!hidden) touch();
      emitIfChanged(prev);
    },
    dispose() {
      disposed = true;
      if (timer !== null) deps.clearTimeout(timer);
      timer = null;
    },
  };
}

/** True while the tab is visible and the user was active within `idleMs`. */
export function usePollingAllowed(idleMs: number = DEFAULT_IDLE_MS): boolean {
  const [allowed, setAllowed] = useState(true);

  useEffect(() => {
    const tracker = createIdleTracker(
      idleMs,
      {
        now: () => Date.now(),
        isHidden: () => document.hidden,
        setTimeout: (fn, ms) => window.setTimeout(fn, ms),
        clearTimeout: (h) => window.clearTimeout(h as number),
      },
      setAllowed,
    );
    // State starts `true` (same on server and client); a tab that mounts
    // hidden (opened in the background) is corrected right after mount.
    const initial = window.setTimeout(() => setAllowed(tracker.isAllowed()), 0);

    const onActivity = () => tracker.activity();
    const onVisibility = () => tracker.visibilityChanged();
    const opts: AddEventListenerOptions = { passive: true, capture: true };
    for (const ev of ACTIVITY_EVENTS) window.addEventListener(ev, onActivity, opts);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      for (const ev of ACTIVITY_EVENTS) window.removeEventListener(ev, onActivity, opts);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearTimeout(initial);
      tracker.dispose();
    };
  }, [idleMs]);

  return allowed;
}

/**
 * Runs `refresh` once when polling becomes allowed again after a pause (or as
 * soon as `enabled` turns true after a pause). For SWR hooks: pass
 * `refreshInterval: allowed ? ms : 0` and `() => void mutate()` here.
 */
export function useRefreshOnResume(allowed: boolean, refresh: () => void, enabled = true): void {
  const refreshRef = useRef(refresh);
  const missedRef = useRef(false);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (!allowed) {
      missedRef.current = true;
      return;
    }
    if (enabled && missedRef.current) {
      missedRef.current = false;
      refreshRef.current();
    }
  }, [allowed, enabled]);
}

export interface IdlePollingOptions {
  /** Extra switch, e.g. off while a draft is being edited. Default true. */
  enabled?: boolean;
  idleMs?: number;
}

/**
 * Calls `poll` every `intervalMs` while polling is allowed (see above).
 * When it becomes allowed again after a pause, `poll` runs once immediately
 * (or as soon as `enabled` turns true). The initial load is the caller's job.
 * Returns `paused` — true while the tab is hidden or the user is idle.
 */
export function useIdlePolling(
  poll: () => void,
  intervalMs: number,
  { enabled = true, idleMs = DEFAULT_IDLE_MS }: IdlePollingOptions = {},
): { paused: boolean } {
  const allowed = usePollingAllowed(idleMs);
  const pollRef = useRef(poll);

  useEffect(() => {
    pollRef.current = poll;
  }, [poll]);

  useRefreshOnResume(allowed, poll, enabled);

  useEffect(() => {
    if (!enabled || !allowed) return;
    const id = window.setInterval(() => pollRef.current(), intervalMs);
    return () => window.clearInterval(id);
  }, [enabled, allowed, intervalMs]);

  return { paused: !allowed };
}
