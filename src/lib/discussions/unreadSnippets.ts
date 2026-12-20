/**
 * Cabinet notices about new studio messages (pure helpers, no DB / DOM):
 * the snippet of a message and which toast a poll should show.
 */

export const SNIPPET_MAX = 80;

/** One line, at most `max` characters (cut with «…»). "" for an empty / photo-only message. */
export function messageSnippet(text: string, max = SNIPPET_MAX): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1).trimEnd()}…`;
}

/** What the client reads: the snippet, or «Фото» / «Фото · 3» for a photo-only message. */
export function snippetOrPhoto(o: { snippet: string; photoCount: number }, photoLabel: (n: number) => string): string {
  return o.snippet || (o.photoCount > 0 ? photoLabel(o.photoCount) : "");
}

/** One entry of `/api/cabinet/unread` → `unreadOrders`. */
export type UnreadOrderNotice = {
  orderId: string;
  orderNumber: number;
  snippet: string;
  photoCount: number;
  createdAt: string;
  count: number;
};

export type ToastPlan =
  | { kind: "none" }
  /** New message(s) in one order: «#17958: текст…», opens that order's chat. */
  | { kind: "one"; order: UnreadOrderNotice }
  /** New messages in several orders at once: «3 новых сообщения», opens the list of unread orders. */
  | { kind: "many"; orders: number; messages: number };

/**
 * Compare two polls: orders whose newest unread studio message is newer than
 * in the previous poll (or not there before) are «new». The first poll of a
 * page (`prev` null) never toasts — those messages were already waiting.
 */
export function toastPlanFor(prev: readonly UnreadOrderNotice[] | null, next: readonly UnreadOrderNotice[]): ToastPlan {
  if (prev === null) return { kind: "none" };
  const before = new Map(prev.map((o) => [o.orderId, o]));
  const fresh = next.filter((o) => {
    const was = before.get(o.orderId);
    return !was || Date.parse(o.createdAt) > Date.parse(was.createdAt);
  });
  if (fresh.length === 0) return { kind: "none" };
  if (fresh.length === 1) return { kind: "one", order: fresh[0] };
  return { kind: "many", orders: fresh.length, messages: fresh.reduce((s, o) => s + o.count, 0) };
}
