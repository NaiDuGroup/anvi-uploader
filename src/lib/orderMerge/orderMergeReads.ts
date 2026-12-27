/**
 * Read marks of merged conversations. A mark is «read up to T» per order; once
 * the messages of several orders are one conversation, a plain maximum would
 * hide a message nobody opened. So each reader's combined mark stops right
 * before their first unread message: something read later may show as unread
 * again, an unread message never disappears. Pure.
 */

export interface MergeMessage {
  /** The order it was written in. */
  orderId: string;
  createdAt: Date;
  /** Read by the reader by another mark too (own line thread), or their own: never the first unread one. */
  settled?: boolean;
}

/**
 * @param marks the reader's mark per order id (no entry = nothing read there)
 * @returns the combined mark; null = no mark (everything unread, or nothing was ever read)
 */
export function combinedReadMark(messages: readonly MergeMessage[], marks: ReadonlyMap<string, Date>): Date | null {
  if (marks.size === 0) return null;
  let firstUnread = Infinity;
  for (const m of messages) {
    if (m.settled) continue;
    const mark = marks.get(m.orderId);
    if (mark && m.createdAt.getTime() <= mark.getTime()) continue;
    firstUnread = Math.min(firstUnread, m.createdAt.getTime());
  }
  if (firstUnread === Infinity) return new Date(Math.max(...[...marks.values()].map((d) => d.getTime())));
  let best = -Infinity;
  for (const m of messages) {
    const t = m.createdAt.getTime();
    if (t < firstUnread) best = Math.max(best, t);
  }
  return best === -Infinity ? null : new Date(best);
}
