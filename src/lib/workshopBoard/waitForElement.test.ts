import { describe, expect, it, vi } from "vitest";
import { cardScrollTop, firstVisibleBoardCard, waitForElement, type FrameDeps } from "./waitForElement";

function fakeFrames() {
  let t = 0;
  let nextId = 1;
  const queue = new Map<number, () => void>();
  const deps: FrameDeps = {
    requestFrame: (cb) => {
      const id = nextId++;
      queue.set(id, cb);
      return id;
    },
    cancelFrame: (id) => {
      queue.delete(id);
    },
    now: () => t,
  };
  /** Runs one animation frame (16 ms later). */
  const step = () => {
    t += 16;
    const cbs = [...queue.values()];
    queue.clear();
    cbs.forEach((cb) => cb());
  };
  return { deps, step, pending: () => queue.size };
}

describe("waitForElement", () => {
  it("waits for a card that appears a few frames later (section / subcategory opening)", () => {
    const f = fakeFrames();
    let el: string | null = null;
    const onReady = vi.fn();
    waitForElement(() => el, onReady, { timeoutMs: 3000 }, f.deps);
    f.step();
    f.step();
    expect(onReady).not.toHaveBeenCalled();
    el = "card";
    f.step();
    expect(onReady).toHaveBeenCalledWith("card");
    expect(f.pending()).toBe(0);
  });

  it("finds a card that is already there on the first frame", () => {
    const f = fakeFrames();
    const onReady = vi.fn();
    waitForElement(() => "card", onReady, { timeoutMs: 3000 }, f.deps);
    expect(onReady).not.toHaveBeenCalled(); // not before the state commit
    f.step();
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("gives up after the timeout", () => {
    const f = fakeFrames();
    const onReady = vi.fn();
    const onTimeout = vi.fn();
    waitForElement(() => null, onReady, { timeoutMs: 100, onTimeout }, f.deps);
    for (let i = 0; i < 20; i++) f.step();
    expect(onReady).not.toHaveBeenCalled();
    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(f.pending()).toBe(0);
  });

  it("stops when cancelled", () => {
    const f = fakeFrames();
    let el: string | null = null;
    const onReady = vi.fn();
    const cancel = waitForElement(() => el, onReady, { timeoutMs: 3000 }, f.deps);
    f.step();
    cancel();
    el = "card";
    f.step();
    expect(onReady).not.toHaveBeenCalled();
    expect(f.pending()).toBe(0);
  });
});

describe("firstVisibleBoardCard", () => {
  const card = (name: string, connected: boolean, rects: number) => ({
    name,
    isConnected: connected,
    getClientRects: () => ({ length: rects }),
  });

  it("skips detached and hidden cards", () => {
    const found = firstVisibleBoardCard([card("a", false, 1), card("b", true, 0), card("c", true, 1)]);
    expect(found?.name).toBe("c");
  });

  it("returns null when none is laid out yet", () => {
    expect(firstVisibleBoardCard([card("a", true, 0)])).toBeNull();
    expect(firstVisibleBoardCard([])).toBeNull();
  });
});

describe("cardScrollTop", () => {
  it("centres a card that fits in the area under the sticky bars", () => {
    // Viewport 900, bars 200 → free 700; card 300 high at 1500 on the page.
    expect(cardScrollTop({ cardTop: 1000, cardHeight: 300, scrollY: 500, viewportHeight: 900, coveredTop: 200 })).toBe(1500 - 200 - 200);
  });

  it("puts a tall card's top just under the bars", () => {
    expect(cardScrollTop({ cardTop: 1000, cardHeight: 800, scrollY: 500, viewportHeight: 900, coveredTop: 200 })).toBe(1500 - 200 - 12);
  });

  it("never scrolls above the page top", () => {
    expect(cardScrollTop({ cardTop: 50, cardHeight: 100, scrollY: 0, viewportHeight: 900, coveredTop: 200 })).toBe(0);
  });
});
