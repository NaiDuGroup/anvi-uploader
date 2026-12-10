import { describe, expect, it } from "vitest";
import { createIdleTracker, DEFAULT_IDLE_MS } from "./useIdlePolling";

function fakeEnv(hidden = false) {
  const env = {
    t: 0,
    hidden,
    timers: new Map<number, { at: number; fn: () => void }>(),
    nextId: 1,
    changes: [] as boolean[],
  };
  const deps = {
    now: () => env.t,
    isHidden: () => env.hidden,
    setTimeout: (fn: () => void, ms: number) => {
      const id = env.nextId++;
      env.timers.set(id, { at: env.t + ms, fn });
      return id;
    },
    clearTimeout: (h: unknown) => {
      env.timers.delete(h as number);
    },
  };
  /** Moves the clock, firing due timers in order. */
  const advance = (ms: number) => {
    const end = env.t + ms;
    for (;;) {
      let due: [number, { at: number; fn: () => void }] | null = null;
      for (const entry of env.timers) {
        if (entry[1].at <= end && (!due || entry[1].at < due[1].at)) due = entry;
      }
      if (!due) break;
      env.timers.delete(due[0]);
      env.t = due[1].at;
      due[1].fn();
    }
    env.t = end;
  };
  return { env, deps, advance };
}

const IDLE = 20 * 60 * 1000;

describe("createIdleTracker", () => {
  it("defaults to 20 minutes", () => {
    expect(DEFAULT_IDLE_MS).toBe(IDLE);
  });

  it("allows polling at start, pauses after the idle timeout", () => {
    const { env, deps, advance } = fakeEnv();
    const tracker = createIdleTracker(IDLE, deps, (a) => env.changes.push(a));
    expect(tracker.isAllowed()).toBe(true);
    advance(IDLE - 1);
    expect(tracker.isAllowed()).toBe(true);
    advance(1);
    expect(tracker.isAllowed()).toBe(false);
    expect(env.changes).toEqual([false]);
  });

  it("activity pushes the pause back and resumes after idle", () => {
    const { env, deps, advance } = fakeEnv();
    const tracker = createIdleTracker(IDLE, deps, (a) => env.changes.push(a));
    advance(15 * 60 * 1000);
    tracker.activity();
    advance(15 * 60 * 1000); // 30 min since start, 15 since activity
    expect(tracker.isAllowed()).toBe(true);
    advance(5 * 60 * 1000);
    expect(tracker.isAllowed()).toBe(false);
    tracker.activity();
    expect(tracker.isAllowed()).toBe(true);
    expect(env.changes).toEqual([false, true]);
  });

  it("does not notify or re-arm timers on a storm of activity", () => {
    const { env, deps } = fakeEnv();
    const tracker = createIdleTracker(IDLE, deps, (a) => env.changes.push(a));
    for (let i = 0; i < 1000; i++) {
      env.t += 10;
      tracker.activity();
    }
    expect(env.changes).toEqual([]);
    expect(env.timers.size).toBe(1);
  });

  it("pauses while hidden and resumes on visible", () => {
    const { env, deps, advance } = fakeEnv();
    const tracker = createIdleTracker(IDLE, deps, (a) => env.changes.push(a));
    env.hidden = true;
    tracker.visibilityChanged();
    expect(tracker.isAllowed()).toBe(false);
    advance(8 * 60 * 60 * 1000); // overnight
    expect(tracker.isAllowed()).toBe(false);
    env.hidden = false;
    tracker.visibilityChanged();
    expect(tracker.isAllowed()).toBe(true);
    expect(env.changes).toEqual([false, true]);
    advance(IDLE);
    expect(tracker.isAllowed()).toBe(false);
  });

  it("starts paused in a hidden tab", () => {
    const { deps } = fakeEnv(true);
    const tracker = createIdleTracker(IDLE, deps, () => {});
    expect(tracker.isAllowed()).toBe(false);
  });

  it("dispose clears the timer and stops notifications", () => {
    const { env, deps, advance } = fakeEnv();
    const tracker = createIdleTracker(IDLE, deps, (a) => env.changes.push(a));
    tracker.dispose();
    expect(env.timers.size).toBe(0);
    advance(IDLE * 2);
    tracker.activity();
    expect(env.changes).toEqual([]);
  });
});
