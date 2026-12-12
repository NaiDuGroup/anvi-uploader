import { describe, expect, it, vi } from "vitest";
import { busyTransition, claimEscape, isUnclaimedEscape, parentDialogFor } from "./dialogStack";

/** A KeyboardEvent stand-in with the real preventDefault / stopImmediatePropagation semantics we rely on. */
function keyEvent(key: string) {
  const e = {
    key,
    defaultPrevented: false,
    stopped: false,
    preventDefault: vi.fn(() => {
      e.defaultPrevented = true;
    }),
    stopImmediatePropagation: vi.fn(() => {
      e.stopped = true;
    }),
  };
  return e;
}

/**
 * Dispatch like the DOM does for listeners on `document`: capture listeners first, then bubble
 * listeners, stopping when one calls stopImmediatePropagation.
 */
function dispatch(e: ReturnType<typeof keyEvent>, capture: ((ev: typeof e) => void)[], bubble: ((ev: typeof e) => void)[]) {
  for (const l of [...capture, ...bubble]) {
    if (e.stopped) break;
    l(e);
  }
}

describe("Esc in stacked dialogs", () => {
  it("the top-most confirm claims Esc; the parent modal stays open", () => {
    const closeConfirm = vi.fn();
    const closeParent = vi.fn();
    const e = keyEvent("Escape");
    dispatch(
      e,
      [(ev) => claimEscape(ev) && closeConfirm()],
      [(ev) => isUnclaimedEscape(ev) && closeParent()],
    );
    expect(closeConfirm).toHaveBeenCalledTimes(1);
    expect(closeParent).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(true);
  });

  it("even if the event reaches the parent (another listener order), a claimed Esc is ignored", () => {
    const closeParent = vi.fn();
    const e = keyEvent("Escape");
    claimEscape(e);
    e.stopped = false; // e.g. a listener registered on window in the capture phase earlier
    if (isUnclaimedEscape(e)) closeParent();
    expect(closeParent).not.toHaveBeenCalled();
  });

  it("without a confirm on top the parent closes on Esc", () => {
    const closeParent = vi.fn();
    const e = keyEvent("Escape");
    dispatch(e, [], [(ev) => isUnclaimedEscape(ev) && closeParent()]);
    expect(closeParent).toHaveBeenCalledTimes(1);
  });

  it("other keys are left alone", () => {
    const e = keyEvent("Enter");
    expect(claimEscape(e)).toBe(false);
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(e.stopImmediatePropagation).not.toHaveBeenCalled();
    expect(isUnclaimedEscape(e)).toBe(false);
  });

  it("an already claimed Esc is not claimed twice (two confirms: only the first listener closes)", () => {
    const e = keyEvent("Escape");
    expect(claimEscape(e)).toBe(true);
    expect(claimEscape(e)).toBe(false);
  });
});

describe("parentDialogFor", () => {
  class El {
    constructor(
      public name: string,
      public isConnected = true,
      public children: El[] = [],
    ) {}
    contains(other: El | null): boolean {
      if (!other) return false;
      return other === this || this.children.some((c) => c.contains(other));
    }
  }

  it("returns the top-most other open dialog", () => {
    const stock = new El("stock");
    const sizes = new El("sizes");
    const confirm = new El("confirm");
    expect(parentDialogFor([stock, sizes, confirm], confirm)?.name).toBe("sizes");
  });

  it("skips the closing dialog's own wrapper / inner card and disconnected ones", () => {
    const card = new El("card");
    const overlay = new El("overlay", true, [card]);
    const gone = new El("gone", false);
    const parent = new El("parent");
    expect(parentDialogFor([parent, gone, overlay], card)?.name).toBe("parent");
    expect(parentDialogFor([parent, card], overlay)?.name).toBe("parent");
  });

  it("returns null when there is no parent dialog", () => {
    const confirm = new El("confirm");
    expect(parentDialogFor([confirm], confirm)).toBeNull();
    expect(parentDialogFor([], null)).toBeNull();
  });
});

describe("busyTransition", () => {
  /** Runs the hook's effect over a sequence of renders, collecting when it refocuses. */
  function run(renders: { busy: boolean; open: boolean }[]) {
    let was = false;
    const refocus: boolean[] = [];
    for (const r of renders) {
      const next = busyTransition(was, r.busy, r.open);
      was = next.wasBusy;
      refocus.push(next.refocus);
    }
    return { was, refocus };
  }

  it("refocuses when a request ends with the dialog still open (failure)", () => {
    const { was, refocus } = run([
      { busy: false, open: true },
      { busy: true, open: true },
      { busy: false, open: true },
    ]);
    expect(refocus).toEqual([false, false, true]);
    expect(was).toBe(false);
  });

  it("clears the flag when the dialog closed before busy ended (success)", () => {
    const { was, refocus } = run([
      { busy: true, open: true },
      { busy: true, open: false },
      { busy: false, open: false },
      // Next open: no early refocus, so the opener is still recorded for return focus.
      { busy: false, open: true },
    ]);
    expect(refocus).toEqual([false, false, false, false]);
    expect(was).toBe(false);
  });

  it("clears the flag when close and busy-off land in one render", () => {
    const { refocus } = run([
      { busy: true, open: true },
      { busy: false, open: false },
      { busy: false, open: true },
    ]);
    expect(refocus).toEqual([false, false, false]);
  });
});
