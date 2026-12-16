/**
 * «Ветка · 3» chips on line cards open the staff discussion on that line's
 * thread. The chip sits deep in memoised cards, so it announces the wish on
 * `window`; the page that owns the comment panel (orders list, board) opens it.
 */
export const OPEN_LINE_THREAD_EVENT = "anvi:open-line-thread";

export type OpenLineThreadDetail = { orderId: string; orderNumber: number; lineId: string };

export function requestOpenLineThread(detail: OpenLineThreadDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<OpenLineThreadDetail>(OPEN_LINE_THREAD_EVENT, { detail }));
}

/** Subscribe; returns the unsubscribe function. */
export function onOpenLineThread(handler: (d: OpenLineThreadDetail) => void): () => void {
  const listener = (e: Event) => handler((e as CustomEvent<OpenLineThreadDetail>).detail);
  window.addEventListener(OPEN_LINE_THREAD_EVENT, listener);
  return () => window.removeEventListener(OPEN_LINE_THREAD_EVENT, listener);
}
