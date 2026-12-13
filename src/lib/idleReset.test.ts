import { describe, expect, it } from "vitest";
import { IDLE_RESET_MS, IDLE_WARNING_MS, idleTick, type IdleClock } from "./idleReset";

const start: IdleClock = { activeAt: 0, warnedAt: null };
const warnAt = IDLE_RESET_MS - IDLE_WARNING_MS;

describe("abandoned page", () => {
  it("warns 30 seconds before five minutes are over, then starts over", () => {
    expect(idleTick(start, warnAt - 1, false).secondsLeft).toBeNull();
    const warned = idleTick(start, warnAt, false);
    expect(warned.secondsLeft).toBe(30);
    expect(idleTick(warned.clock, warnAt + 10_000, false).secondsLeft).toBe(20);
    expect(idleTick(warned.clock, IDLE_RESET_MS, false).secondsLeft).toBe(0);
  });
  it("shows the whole warning also after the device slept", () => {
    expect(idleTick(start, 3_600_000, false)).toEqual({ clock: { activeAt: 0, warnedAt: 3_600_000 }, secondsLeft: 30 });
  });
  it("waits while the page is hidden and gives the whole warning on return", () => {
    const away = idleTick(start, 3_600_000, false, true);
    expect(away).toEqual({ clock: start, secondsLeft: null });
    expect(idleTick(away.clock, 3_601_000, false, false).secondsLeft).toBe(30);
    // The warning was already up when the visitor left: taken back, then shown anew.
    const left = idleTick({ activeAt: 0, warnedAt: warnAt }, warnAt + 5_000, false, true);
    expect(left.clock.warnedAt).toBeNull();
    expect(idleTick(left.clock, 3_600_000, false, false).secondsLeft).toBe(30);
  });
  it("never during an upload or a submit, not even from the warning", () => {
    expect(idleTick({ activeAt: 0, warnedAt: warnAt }, 3_600_000, true)).toEqual({ clock: { activeAt: 3_600_000, warnedAt: null }, secondsLeft: null });
  });
});
