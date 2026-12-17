/**
 * «Прочитали: Иван, Виктор · 15:42» receipts of the staff discussion
 * (pure helpers, no DB — shared by the API, the panel and the tests).
 *
 * Reads are WATERMARKS per thread (`comment_thread_reads`): `through` = the
 * newest message of the thread that was on the user's screen, `at` = when the
 * watermark last moved (the time shown). Thread key = the line id, or `""` for
 * the «Весь заказ» view, which shows every message and so covers every thread.
 *
 * A user has seen a message when the watermark of its thread — or of
 * «Весь заказ» — is not older than the message (`createdAt <= through`).
 */

/** Thread key of «Весь заказ» (no line). */
export const WHOLE_ORDER_THREAD_KEY = "";

/** `comment_thread_reads.thread_key` for a line id (null = «Весь заказ»). */
export function threadKeyOf(orderLineId: string | null | undefined): string {
  return orderLineId ?? WHOLE_ORDER_THREAD_KEY;
}

/** One watermark: seen up to `through`, which it reached at `at` (ISO times). */
export type ReadMark = { through: string; at: string };

/** threadKey → userId → watermark. Sent once per load, not per message. */
export type ThreadReads = Record<string, Record<string, ReadMark>>;

const ms = (iso: string | Date) => (typeof iso === "string" ? Date.parse(iso) : iso.getTime());

/** The watermarks that apply to messages of `orderLineId`: its own thread + «Весь заказ». */
function marksFor(reads: ThreadReads, userId: string, orderLineId: string | null | undefined): ReadMark[] {
  const out: ReadMark[] = [];
  const whole = reads[WHOLE_ORDER_THREAD_KEY]?.[userId];
  if (whole) out.push(whole);
  if (orderLineId) {
    const own = reads[orderLineId]?.[userId];
    if (own) out.push(own);
  }
  return out;
}

/** How far `userId` has seen the messages of the thread of `orderLineId` (null = nothing yet). */
export function effectiveSeenThrough(
  reads: ThreadReads,
  userId: string,
  orderLineId: string | null | undefined,
): string | null {
  let best: string | null = null;
  for (const m of marksFor(reads, userId, orderLineId)) if (!best || ms(m.through) > ms(best)) best = m.through;
  return best;
}

export type ReadStatus = { kind: "read"; at: string } | { kind: "unread" } | { kind: "unknown" };

/**
 * Has `userId` seen `msg`? `read.at` = the earliest move among the watermarks
 * that cover it. `unknown`: a «Весь заказ» message the user may have seen in a
 * line thread that has since been deleted (its messages fell back to
 * «Весь заказ») — neither claimed read nor «not seen».
 */
export function readStatus(
  reads: ThreadReads,
  userId: string,
  msg: { createdAt: string; orderLineId?: string | null },
  liveLineIds?: ReadonlySet<string>,
): ReadStatus {
  const created = ms(msg.createdAt);
  let at: string | null = null;
  for (const m of marksFor(reads, userId, msg.orderLineId)) {
    if (ms(m.through) >= created && (!at || ms(m.at) < ms(at))) at = m.at;
  }
  if (at) return { kind: "read", at };
  if (!msg.orderLineId && liveLineIds) {
    for (const [key, byUser] of Object.entries(reads)) {
      if (key === WHOLE_ORDER_THREAD_KEY || liveLineIds.has(key)) continue;
      const m = byUser[userId];
      if (m && ms(m.through) >= created) return { kind: "unknown" };
    }
  }
  return { kind: "unread" };
}

export function hasReadMessage(
  reads: ThreadReads,
  userId: string,
  msg: { createdAt: string; orderLineId?: string | null },
): boolean {
  return readStatus(reads, userId, msg).kind === "read";
}

/**
 * The panel is about to load while showing `view` (a line id, null =
 * «Весь заказ»): the watermark to send (`through`), or null when nothing on
 * screen is newer than what the reader has already seen there (no write).
 */
export function viewWatermarkToSend(input: {
  reads: ThreadReads;
  meId: string;
  view: string | null;
  messages: readonly { createdAt: string; orderLineId?: string | null }[];
}): string | null {
  const { reads, meId, view, messages } = input;
  let newest: string | null = null;
  for (const m of messages) {
    if (view && (m.orderLineId ?? null) !== view) continue;
    if (!newest || ms(m.createdAt) > ms(newest)) newest = m.createdAt;
  }
  if (!newest) return null;
  // «Весь заказ» moves only its own watermark; a line view is already covered by a newer «Весь заказ» one.
  const current = view ? effectiveSeenThrough(reads, meId, view) : (reads[WHOLE_ORDER_THREAD_KEY]?.[meId]?.through ?? null);
  return current && ms(current) >= ms(newest) ? null : newest;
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

/**
 * Read / unread split of `people` for one message (people with an `unknown`
 * status are left out). Null when there is nobody to report on.
 */
export function receiptFor(
  msg: { createdAt: string; orderLineId?: string | null },
  people: readonly { userId: string; name: string }[],
  reads: ThreadReads,
  liveLineIds?: ReadonlySet<string>,
): Receipt | null {
  const read: ReceiptPerson[] = [];
  const unread: ReceiptPerson[] = [];
  for (const p of people) {
    const st = readStatus(reads, p.userId, msg, liveLineIds);
    if (st.kind === "read") read.push({ ...p, readAt: st.at });
    else if (st.kind === "unread") unread.push({ ...p, readAt: null });
  }
  if (read.length === 0 && unread.length === 0) return null;
  read.sort((a, b) => ms(a.readAt!) - ms(b.readAt!));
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

/** «14:20» — 24 h clock in local time, the same in every language (bubble times). */
export function formatClockTime(at: string | Date): string {
  const d = typeof at === "string" ? new Date(at) : at;
  if (!Number.isFinite(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Client chat (one channel per order, no threads): when the other side first
 * saw `target` — the earliest move among their watermarks that cover it
 * (null = not yet).
 */
export function chatSeenAt(
  target: { createdAt: string | Date },
  marks: readonly { seenThrough: string | Date; seenAt: string | Date }[],
): string | null {
  const created = ms(target.createdAt);
  let at: number | null = null;
  for (const m of marks) {
    if (ms(m.seenThrough) >= created && (at === null || ms(m.seenAt) < at)) at = ms(m.seenAt);
  }
  return at === null ? null : new Date(at).toISOString();
}

/** The newest `createdAt` of `messages`, capped by `cap` (messages after it were not on screen). */
export function newestCreatedAt(
  messages: readonly { createdAt: string | Date }[],
  cap?: Date | null,
): Date | null {
  let best: number | null = null;
  const limit = cap ? cap.getTime() : Infinity;
  for (const m of messages) {
    const t = ms(m.createdAt);
    if (t <= limit && (best === null || t > best)) best = t;
  }
  return best === null ? null : new Date(best);
}

/** Id of the last message matching `pred` (the receipt goes under it). */
export function lastMessageId<T extends { id: string }>(messages: readonly T[], pred: (m: T) => boolean): string | null {
  for (let i = messages.length - 1; i >= 0; i--) if (pred(messages[i])) return messages[i].id;
  return null;
}
