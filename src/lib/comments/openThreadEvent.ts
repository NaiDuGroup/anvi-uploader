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

/** The panel's line threads changed (message, resolve, reopen): cards update without a refetch. */
export const LINE_THREADS_CHANGED_EVENT = "anvi:line-threads-changed";

export type LineThreadsChangedDetail = {
  orderId: string;
  /** Lines with messages only; a line missing here has no thread chip. */
  lineThreads: Record<string, { count: number; resolved: boolean }>;
  /** All messages of the order («Весь заказ · N»). */
  total?: number;
};

export function notifyLineThreadsChanged(detail: LineThreadsChangedDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<LineThreadsChangedDetail>(LINE_THREADS_CHANGED_EVENT, { detail }));
}

export function onLineThreadsChanged(handler: (d: LineThreadsChangedDetail) => void): () => void {
  const listener = (e: Event) => handler((e as CustomEvent<LineThreadsChangedDetail>).detail);
  window.addEventListener(LINE_THREADS_CHANGED_EVENT, listener);
  return () => window.removeEventListener(LINE_THREADS_CHANGED_EVENT, listener);
}
