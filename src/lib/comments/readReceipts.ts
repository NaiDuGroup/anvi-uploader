/**
 * «Прочитали: Иван, Виктор · 15:42» receipts of the staff discussion
 * (pure helpers, no DB — shared by the API, the panel and the tests).
 *
 * Reads are kept per THREAD (`comment_thread_reads`): the time a user last
 * viewed one line's thread, or the «Весь заказ» view (thread key `""`), which
 * shows every message of the order and so reads every thread.
 *
 * A user has read a message when their read of the message's thread — or of
 * «Весь заказ» — is not older than the message.
 */

/** Thread key of «Весь заказ» (no line). */
export const WHOLE_ORDER_THREAD_KEY = "";

/** `comment_thread_reads.thread_key` for a line id (null = «Весь заказ»). Same rule as the DB CHECK. */
export function threadKeyOf(orderLineId: string | null | undefined): string {
  return orderLineId ?? WHOLE_ORDER_THREAD_KEY;
}

/** threadKey → userId → readAt (ISO). Sent once per load, not per message. */
export type ThreadReads = Record<string, Record<string, string>>;

/** The latest of two ISO times (either may be missing). */
function laterIso(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

/**
 * When `userId` last saw the messages of the thread of `orderLineId`: their
 * read of that thread or of «Весь заказ», whichever is later. A message
 * without a line is seen only in «Весь заказ».
 */
export function effectiveReadAt(reads: ThreadReads, userId: string, orderLineId: string | null | undefined): string | null {
  const whole = reads[WHOLE_ORDER_THREAD_KEY]?.[userId];
  if (!orderLineId) return whole ?? null;
  return laterIso(reads[orderLineId]?.[userId], whole);
}

export function hasReadMessage(
  reads: ThreadReads,
  userId: string,
  msg: { createdAt: string; orderLineId?: string | null },
): boolean {
  const at = effectiveReadAt(reads, userId, msg.orderLineId);
  return at !== null && Date.parse(at) >= Date.parse(msg.createdAt);
}

export type ReceiptMessage = {
  id: string;
  createdAt: string;
  userId?: string;
  userName: string;
  userRole: string;
  orderLineId?: string | null;
  mentions?: { userId: string; name: string }[];
};

export type ReceiptEvent = {
  orderLineId: string;
  byUserId?: string | null;
  byName: string | null;
};

/**
 * Who should see this message, in first-seen order:
 * - `mode: "mentions"`: only the people @mentioned in it (`@цех` already expanded to workshop users);
 * - `mode: "thread"`: the mentioned people + everyone who wrote in its thread + who resolved /
 *   reopened it. The thread of a message without a line is «Весь заказ», i.e. the whole order.
 *
 * Never the author, never `excludeUserIds` (the reader), never a customer.
 */
export function relevantPeople(input: {
  msg: ReceiptMessage;
  messages: readonly ReceiptMessage[];
  events: readonly ReceiptEvent[];
  mode: "thread" | "mentions";
  excludeUserIds?: readonly string[];
}): { userId: string; name: string }[] {
  const { msg, messages, events, mode } = input;
  const skip = new Set<string>(input.excludeUserIds ?? []);
  if (msg.userId) skip.add(msg.userId);
  const out = new Map<string, string>();
  const add = (userId: string | null | undefined, name: string | null | undefined, role?: string) => {
    if (!userId || skip.has(userId) || out.has(userId) || role === "customer") return;
    out.set(userId, (name ?? "").trim() || "—");
  };
  for (const m of msg.mentions ?? []) add(m.userId, m.name);
  if (mode === "thread") {
    const line = msg.orderLineId ?? null;
    for (const m of messages) {
      if (line && (m.orderLineId ?? null) !== line) continue;
      add(m.userId, m.userName, m.userRole);
    }
    for (const e of events) {
      if (line && e.orderLineId !== line) continue;
      add(e.byUserId, e.byName);
    }
  }
  return [...out].map(([userId, name]) => ({ userId, name }));
}

export type ReceiptPerson = { userId: string; name: string; readAt: string | null };

export type Receipt = {
  /** Read it, earliest first. */
  read: ReceiptPerson[];
  /** Have not seen it yet, by name. */
  unread: ReceiptPerson[];
  /** Latest read time among `read` (null when nobody read it). */
  lastReadAt: string | null;
};

/** Read / unread split of `people` for one message. Null when there is nobody to report on. */
export function receiptFor(
  msg: { createdAt: string; orderLineId?: string | null },
  people: readonly { userId: string; name: string }[],
  reads: ThreadReads,
): Receipt | null {
  if (people.length === 0) return null;
  const read: ReceiptPerson[] = [];
  const unread: ReceiptPerson[] = [];
  for (const p of people) {
    const at = effectiveReadAt(reads, p.userId, msg.orderLineId);
    if (at !== null && Date.parse(at) >= Date.parse(msg.createdAt)) read.push({ ...p, readAt: at });
    else unread.push({ ...p, readAt: null });
  }
  read.sort((a, b) => Date.parse(a.readAt!) - Date.parse(b.readAt!));
  unread.sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const lastReadAt = read.length ? read[read.length - 1].readAt : null;
  return { read, unread, lastReadAt };
}

/**
 * Which messages of the shown timeline get a receipt line, and how:
 * the last message (its thread's people) and every other message with
 * @mentions (only the mentioned people).
 */
export function receiptTargets(visible: readonly ReceiptMessage[]): Map<string, "thread" | "mentions"> {
  const out = new Map<string, "thread" | "mentions">();
  for (const m of visible) if (m.mentions?.length) out.set(m.id, "mentions");
  const last = visible[visible.length - 1];
  if (last) out.set(last.id, "thread");
  return out;
}

/**
 * Names for the one-line summary: up to `max` names, then «и ещё N».
 * `more(n)` comes from the dictionary.
 */
export function namesSummary(names: readonly string[], more: (n: number) => string, max = 3): string {
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max).join(", ")} ${more(names.length - max)}`;
}

/** «14:20» today, «05.11 14:20» on another day (local time) — same as the other chat times. */
export function formatReadTime(at: string | Date, now: Date = new Date()): string {
  const d = typeof at === "string" ? new Date(at) : at;
  if (!Number.isFinite(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const sameDay =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return sameDay ? time : `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${time}`;
}

/**
 * Client chat (one channel per order, no threads): did the other side read
 * `msg`? `otherReadAt` = the latest read of the other side (client / studio).
 */
export function chatReadAt(msg: { createdAt: string | Date }, otherReadAt: string | null | undefined): string | null {
  if (!otherReadAt) return null;
  return Date.parse(otherReadAt) >= new Date(msg.createdAt).getTime() ? otherReadAt : null;
}

/** Id of the last message matching `pred` (the receipt goes under it). */
export function lastMessageId<T extends { id: string }>(messages: readonly T[], pred: (m: T) => boolean): string | null {
  for (let i = messages.length - 1; i >= 0; i--) if (pred(messages[i])) return messages[i].id;
  return null;
}
