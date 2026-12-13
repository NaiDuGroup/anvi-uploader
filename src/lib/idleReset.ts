/** Shared studio computer: a page left alone starts over, after a visible warning. Pure part of `useIdleReset`. */

export const IDLE_RESET_MS = 5 * 60_000;
export const IDLE_WARNING_MS = 30_000;

export interface IdleClock {
  /** Last touch, key or pointer move (ms). */
  activeAt: number;
  /** When the warning came up; null while it is not shown. */
  warnedAt: number | null;
}

/**
 * One tick: the clock and, while the warning shows, the seconds left (0: start
 * over). The warning always gets its full time, also when the device slept
 * through the five minutes. `busy` (uploading, sending) counts as activity.
 */
export function idleTick(clock: IdleClock, now: number, busy: boolean): { clock: IdleClock; secondsLeft: number | null } {
  if (busy) return { clock: { activeAt: now, warnedAt: null }, secondsLeft: null };
  if (clock.warnedAt == null) {
    if (now - clock.activeAt < IDLE_RESET_MS - IDLE_WARNING_MS) return { clock, secondsLeft: null };
    return { clock: { ...clock, warnedAt: now }, secondsLeft: IDLE_WARNING_MS / 1000 };
  }
  return { clock, secondsLeft: Math.max(0, Math.ceil((clock.warnedAt + IDLE_WARNING_MS - now) / 1000)) };
}
