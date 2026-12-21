import type { InboxItem, InboxNotice, InboxPulse } from "./inbox";

/**
 * Which notice the corner shows after a poll of `/api/inbox/counts` (pure, no
 * DB / DOM). The answer lists the newest unread messages FOR the reader, so a
 * notice depends only on messages: never on the page, the filters or the list
 * that happens to be on screen.
 */

/**
 * A message is stamped when its transaction starts, so it can reach the next
 * poll with a time just before the previous one: such a message is still new.
 * Messages that were already listed are recognised by their key.
 */
export const NOTICE_OVERLAP_MS = 15_000;

export type NoticeState = {
  /** Server time of the last poll (null = nothing polled since the page loaded). */
  polledAt: string | null;
  /** What a poll of this tab already listed (`InboxNotice.key`). */
  knownKeys: ReadonlySet<string>;
  /** Messages the visible notice stands for, newest first (empty = no notice). */
  pending: InboxNotice[];
};

export const EMPTY_NOTICE_STATE: NoticeState = { polledAt: null, knownKeys: new Set(), pending: [] };

/** What a panel shows. `lineId`: only that line's thread; none = all of the conversation. */
export type Conversation = { orderId: string; channel: "comments" | "client"; lineId?: string | null };

/** Is the message among those on screen? One of another line's thread is not. */
export function isOnScreen(
  n: Pick<InboxNotice, "orderId" | "channel" | "orderLineId">,
  open: readonly Conversation[],
): boolean {
  return open.some((o) => o.orderId === n.orderId && o.channel === n.channel && (!o.lineId || o.lineId === n.orderLineId));
}

/**
 * The next state after an answer. `fresh` = messages that came since the last
 * poll and are worth a notice (one sound for all of them); the first poll of a
 * page never has any: those messages were already waiting.
 * - `shownElsewhere`: keys another tab of the same browser already showed;
 * - `open`: conversations on screen now — their messages are being read.
 */
export function nextNoticeState(
  state: NoticeState,
  pulse: Pick<InboxPulse, "notices" | "now">,
  opts: { shownElsewhere?: ReadonlySet<string>; open?: readonly Conversation[] } = {},
): { state: NoticeState; fresh: InboxNotice[] } {
  const isOpen = (n: InboxNotice) => isOnScreen(n, opts.open ?? []);
  const since = state.polledAt === null ? Infinity : Date.parse(state.polledAt) - NOTICE_OVERLAP_MS;
  const fresh = pulse.notices.filter(
    (n) => !state.knownKeys.has(n.key) && Date.parse(n.at) > since && !opts.shownElsewhere?.has(n.key) && !isOpen(n),
  );
  // What the visible notice stands for: read / opened messages leave it.
  const unread = new Set(pulse.notices.map((n) => n.key));
  const freshIds = new Set(fresh.map((n) => n.id));
  const pending = [...fresh, ...state.pending.filter((n) => unread.has(n.key) && !freshIds.has(n.id) && !isOpen(n))].sort((a, b) =>
    a.at < b.at ? 1 : a.at > b.at ? -1 : 0,
  );
  return {
    fresh,
    state: {
      polledAt: pulse.now,
      knownKeys: new Set([...state.knownKeys, ...pulse.notices.map((n) => n.key)]),
      pending,
    },
  };
}

/** «Ответить»: the exact conversation (and line thread) of the message in «Входящие → Для меня». */
export function inboxHref(n: Pick<InboxNotice, "orderId" | "channel" | "orderLineId">): string {
  const p = new URLSearchParams({ tab: "me", order: n.orderId, channel: n.channel });
  if (n.orderLineId) p.set("line", n.orderLineId);
  return `/admin/inbox?${p.toString()}`;
}

/**
 * Thread a row of «Входящие» opens: the one of its message, or «Весь заказ»
 * when another thread holds something unread too — nothing stays hidden.
 */
export function rowThread(i: Pick<InboxItem, "channel" | "orderLineId" | "unreadThreads">): string | null {
  if (i.channel !== "comments") return null;
  const line = i.orderLineId ?? null;
  return (i.unreadThreads ?? []).some((t) => t !== line) ? null : line;
}

/** The order's row right after `seen` was read (the next answer of the server says the same). */
export function rowAfterReading(i: InboxItem, seen: Pick<Conversation, "channel" | "lineId">): InboxItem {
  if (!i.unread) return i;
  // One row per message or per conversation: read with the conversation it opens.
  if (!i.unreadThreads) return i.channel === seen.channel && !seen.lineId ? { ...i, unread: false } : i;
  const next =
    seen.channel === "client"
      ? { ...i, unreadClientMessages: 0 }
      : { ...i, unreadThreads: seen.lineId ? i.unreadThreads.filter((t) => t !== seen.lineId) : [] };
  return { ...next, unread: next.unreadThreads!.length > 0 || next.unreadClientMessages > 0 };
}

/**
 * «Для меня» while somebody reads it: rows keep their places. A row that turned
 * read does not sink and the open one never moves; only rows with something new
 * (new ones, or an unread message newer than before) go to the top.
 */
export function stableRows<T extends { key: string; at: string; unread: boolean }>(
  prev: readonly T[] | null,
  next: readonly T[],
  selectedKey: string | null,
): T[] {
  if (!prev || prev.length === 0) return [...next];
  const place = new Map(prev.map((r, i) => [r.key, i]));
  const before = new Map(prev.map((r) => [r.key, r]));
  const moves = (r: T) => {
    if (r.key === selectedKey) return false;
    const old = before.get(r.key);
    return !old || (r.unread && r.at > old.at);
  };
  const top = next.filter(moves);
  const rest = next.filter((r) => !moves(r)).sort((a, b) => (place.get(a.key) ?? 0) - (place.get(b.key) ?? 0));
  return [...top, ...rest];
}
