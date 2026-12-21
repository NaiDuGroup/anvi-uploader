/**
 * Cabinet notices about new studio messages (pure helpers, no DB / DOM):
 * the snippet of a message and which toast a poll should show.
 */

export const SNIPPET_MAX = 80;

/**
 * One line, at most `max` characters (cut with «…»), counted by code points so
 * an emoji / surrogate pair is never split. "" for an empty / photo-only message.
 */
export function messageSnippet(text: string, max = SNIPPET_MAX): string {
  const chars = Array.from(text.replace(/\s+/g, " ").trim());
  if (chars.length <= max) return chars.join("");
  return `${chars.slice(0, max - 1).join("").trimEnd()}…`;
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
  | { kind: "many"; orders: number; messages: number; orderNumbers: number[]; newestAt: string };

/**
 * Compare two polls: an order is «new» when its newest unread studio message
 * is newer than every message the previous poll knew about. The answer lists
 * only the newest orders, so after reading one an OLDER order can slide into
 * the list — it must not toast. The first poll of a page (`prev` null) never
 * toasts — those messages were already waiting. An empty previous poll means
 * nothing was unread, so anything listed now is new.
 */
export function toastPlanFor(prev: readonly UnreadOrderNotice[] | null, next: readonly UnreadOrderNotice[]): ToastPlan {
  if (prev === null) return { kind: "none" };
  let seenUpTo = -Infinity;
  for (const o of prev) seenUpTo = Math.max(seenUpTo, Date.parse(o.createdAt));
  const fresh = next.filter((o) => Date.parse(o.createdAt) > seenUpTo);
  if (fresh.length === 0) return { kind: "none" };
  if (fresh.length === 1) return { kind: "one", order: fresh[0] };
  const newestAt = fresh.reduce((m, o) => (Date.parse(o.createdAt) > Date.parse(m) ? o.createdAt : m), fresh[0].createdAt);
  return {
    kind: "many",
    orders: fresh.length,
    messages: fresh.reduce((s, o) => s + o.count, 0),
    // The body of the toast lists them («#17958, #17960»): at most 5.
    orderNumbers: fresh.slice(0, 5).map((o) => o.orderNumber),
    newestAt,
  };
}
