/**
 * «Показать на доске»: the card of the order may not exist yet — its section /
 * UV-DTF block / subcategory was collapsed and opens in the same moment, and
 * React may render that big list over several frames. So look for the card on
 * every animation frame until it is there (or give up after `timeoutMs`).
 */

export interface FrameDeps {
  requestFrame: (cb: () => void) => number;
  cancelFrame: (id: number) => void;
  now: () => number;
}

const browserFrames = (): FrameDeps => ({
  requestFrame: (cb) => window.requestAnimationFrame(() => cb()),
  cancelFrame: (id) => window.cancelAnimationFrame(id),
  now: () => performance.now(),
});

/**
 * Calls `find` on each frame; the first non-null result goes to `onReady`.
 * After `timeoutMs` without a result `onTimeout` runs. Returns a cancel function.
 */
export function waitForElement<T>(
  find: () => T | null,
  onReady: (el: T) => void,
  opts: { timeoutMs: number; onTimeout?: () => void },
  deps: FrameDeps = browserFrames(),
): () => void {
  const start = deps.now();
  let frame: number | null = null;
  let done = false;
  const tick = () => {
    frame = null;
    if (done) return;
    const el = find();
    if (el != null) {
      done = true;
      onReady(el);
      return;
    }
    if (deps.now() - start >= opts.timeoutMs) {
      done = true;
      opts.onTimeout?.();
      return;
    }
    frame = deps.requestFrame(tick);
  };
  frame = deps.requestFrame(tick);
  return () => {
    done = true;
    if (frame != null) deps.cancelFrame(frame);
    frame = null;
  };
}

interface CardLike {
  isConnected: boolean;
  getClientRects(): { length: number };
}

/** The first card of the order that is in the page and laid out (not inside a hidden block). */
export function firstVisibleBoardCard<E extends CardLike>(cards: Iterable<E>): E | null {
  for (const el of cards) {
    if (el.isConnected && el.getClientRects().length > 0) return el;
  }
  return null;
}

/**
 * Page scroll that shows a found card below the sticky admin header (and the
 * board's own sticky bars): centred in the free area when it fits, else its
 * top just under the bars, so the card's code and status are seen first.
 */
export function cardScrollTop(m: {
  cardTop: number;
  cardHeight: number;
  scrollY: number;
  viewportHeight: number;
  /** Height covered at the top by sticky bars (admin header, queue chips, item header). */
  coveredTop: number;
}): number {
  const free = Math.max(1, m.viewportHeight - m.coveredTop);
  const absTop = m.cardTop + m.scrollY;
  const offset = m.cardHeight + 24 <= free ? (free - m.cardHeight) / 2 : 12;
  return Math.max(0, Math.round(absTop - m.coveredTop - offset));
}
