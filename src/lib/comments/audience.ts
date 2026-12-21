import { isWorkshopPhaseStatus } from "@/lib/orderStatusFromLines";
import { isMentionableRole } from "./mentions";

/**
 * Who a message of an order's discussion is FOR (pure, no DB).
 *
 * One rule for every place that notifies: the red badges of the orders list,
 * the ЦЕХ column and the board, «Входящие → Для меня», the nav counter, the
 * notice in the corner and the «Получат: …» line of the composer. Its SQL twin
 * is `audienceDb.ts`; `tests/integration/comment-audience.test.ts` checks that
 * both say the same.
 *
 * Staff comment — for me (never my own) when any holds:
 * - I am @mentioned in it, or it answers my message;
 * - I take part in the order: I created it, sent it to the workshop, wrote in
 *   its comments / to its client, or was mentioned there before;
 * - I am the workshop, the order is in the workshop, and the author is not;
 * - I am an admin and no admin takes part in the order (the author and the
 *   people of this very message count): dealer and storefront orders, which
 *   nobody in the studio «owns» until somebody writes.
 *
 * Client's message — for me (never for the workshop) when I take part in the
 * order, or no admin does, or the client has been waiting for an answer for
 * more than {@link CLIENT_ESCALATE_MS}.
 *
 * A tag adds people, it never removes a participant. Accountants and clients
 * are nobody here: only staff roles count (the app has no «deactivated» users).
 */

/** The client waits longer than this without a studio reply → every admin is told. */
export const CLIENT_ESCALATE_MS = 30 * 60 * 1000;

export type AudienceReason =
  | "mention"
  | "reply"
  | "created"
  | "sent"
  | "wrote"
  | "mentionedBefore"
  | "workshop"
  | "unowned"
  | "clientWaiting";

/** Most personal first: the first one is the reason shown on the notice. */
export const REASON_ORDER: readonly AudienceReason[] = [
  "mention",
  "reply",
  "created",
  "sent",
  "wrote",
  "mentionedBefore",
  "workshop",
  "unowned",
  "clientWaiting",
];

export function sortReasons(reasons: Iterable<AudienceReason>): AudienceReason[] {
  const set = new Set(reasons);
  return REASON_ORDER.filter((r) => set.has(r));
}

export type AudienceUser = { id: string; role: string };

/** What the rule needs to know about an order. */
export type AudienceOrder = {
  /** May be a client's user (dealer order) or null (storefront): then it is nobody of the staff. */
  createdBy: string | null;
  sentToWorkshopBy: string | null;
  /** The order is in the workshop now ({@link orderInWorkshop}). */
  inWorkshop: boolean;
  /** Everyone who wrote an internal comment or a message in the client chat. */
  writerIds: readonly string[];
  /** Everyone mentioned (or answered) in its internal comments. */
  mentionedIds: readonly string[];
};

/** Staff admins (studio admin, super admin): they answer clients and own orders. */
export function isStudioAdminRole(role: string): boolean {
  return role === "admin" || role === "superadmin";
}

/** The workshop does not answer clients: no client messages, «Клиенты ждут» tab or count for them. */
export function seesWaitingClients(role: string): boolean {
  return role !== "workshop";
}

/** «In the workshop» as the board and the ЦЕХ column see it: the workshop flag + a workshop-phase status. */
export function orderInWorkshop(order: { isWorkshop: boolean; status: string }): boolean {
  return order.isWorkshop && isWorkshopPhaseStatus(order.status);
}

/** How the user takes part in the order (empty = not at all). */
export function participationReasons(order: AudienceOrder, userId: string): AudienceReason[] {
  const out: AudienceReason[] = [];
  if (order.createdBy === userId) out.push("created");
  if (order.sentToWorkshopBy === userId) out.push("sent");
  if (order.writerIds.includes(userId)) out.push("wrote");
  if (order.mentionedIds.includes(userId)) out.push("mentionedBefore");
  return out;
}

/** Does any admin take part in the order (`also`: people of the message being judged)? */
export function hasAdminParticipant(
  order: AudienceOrder,
  staff: readonly AudienceUser[],
  also: readonly (string | null | undefined)[] = [],
): boolean {
  return staff.some(
    (u) => isStudioAdminRole(u.role) && (also.includes(u.id) || participationReasons(order, u.id).length > 0),
  );
}

export type CommentFacts = {
  authorId: string;
  authorRole: string;
  /** Mentioned in this message. */
  mentionedIds: readonly string[];
  /** Author of the message this one answers. */
  replyToUserId?: string | null;
};

/** Why a staff comment is for the reader; empty = it is not. */
export function commentReasons(
  reader: AudienceUser,
  comment: CommentFacts,
  order: AudienceOrder,
  staff: readonly AudienceUser[],
): AudienceReason[] {
  if (!isMentionableRole(reader.role) || comment.authorId === reader.id) return [];
  const out = new Set<AudienceReason>(participationReasons(order, reader.id));
  const answered = comment.replyToUserId === reader.id;
  if (answered) out.add("reply");
  // The answered author gets a mention row too: «Вам ответили» says it better.
  if (!answered && comment.mentionedIds.includes(reader.id)) out.add("mention");
  if (reader.role === "workshop" && order.inWorkshop && comment.authorRole !== "workshop") out.add("workshop");
  if (
    isStudioAdminRole(reader.role) &&
    !hasAdminParticipant(order, staff, [comment.authorId, comment.replyToUserId, ...comment.mentionedIds])
  ) {
    out.add("unowned");
  }
  // «Вас отмечали здесь» adds nothing next to a fresh mention / answer.
  if (out.has("mention") || out.has("reply")) out.delete("mentionedBefore");
  return sortReasons(out);
}

/** The client waits since: their first message after the studio's last one (null = answered; a delivered order never waits). */
export function clientWaitingSince(
  messages: readonly { createdAt: Date; fromClient: boolean }[],
  orderStatus?: string,
): Date | null {
  if (orderStatus === "DELIVERED") return null;
  let lastStudio = -Infinity;
  for (const m of messages) if (!m.fromClient) lastStudio = Math.max(lastStudio, m.createdAt.getTime());
  let since: Date | null = null;
  for (const m of messages) {
    if (m.fromClient && m.createdAt.getTime() > lastStudio && (!since || m.createdAt < since)) since = m.createdAt;
  }
  return since;
}

/** Why a client's message is for the reader; empty = it is not. */
export function clientMessageReasons(
  reader: AudienceUser,
  message: { createdAt: Date; waitingSince: Date | null },
  order: AudienceOrder,
  staff: readonly AudienceUser[],
  now: Date,
): AudienceReason[] {
  if (!isMentionableRole(reader.role) || !seesWaitingClients(reader.role)) return [];
  const out = new Set<AudienceReason>(participationReasons(order, reader.id));
  if (!hasAdminParticipant(order, staff)) out.add("unowned");
  const w = message.waitingSince;
  if (w && message.createdAt >= w && now.getTime() - w.getTime() > CLIENT_ESCALATE_MS) out.add("clientWaiting");
  return sortReasons(out);
}

/**
 * When the message became a notice for the reader: at once for a participant,
 * after the 30 minutes for the admins it was escalated to.
 */
export function clientNoticeAt(message: { createdAt: Date; waitingSince: Date | null }, reasons: readonly AudienceReason[]): Date {
  if (reasons.length !== 1 || reasons[0] !== "clientWaiting" || !message.waitingSince) return message.createdAt;
  const due = message.waitingSince.getTime() + CLIENT_ESCALATE_MS;
  return new Date(Math.max(due, message.createdAt.getTime()));
}

export type Recipient<U extends AudienceUser = AudienceUser> = { user: U; reasons: AudienceReason[] };

/** Everyone a staff comment would notify («Получат: …»), in the order of `staff`. */
export function commentAudience<U extends AudienceUser>(
  comment: CommentFacts,
  order: AudienceOrder,
  staff: readonly U[],
): Recipient<U>[] {
  return staff
    .map((user) => ({ user, reasons: commentReasons(user, comment, order, staff) }))
    .filter((r) => r.reasons.length > 0);
}

/** Reasons a list row shows: a tag / answer, and the first other one («Вас отметили», «Вы создали заказ»). */
export function rowReasons(reasons: readonly AudienceReason[]): AudienceReason[] {
  const tagged = reasons.find((r) => r === "mention" || r === "reply");
  const other = reasons.find((r) => r !== "mention" && r !== "reply");
  return [tagged, other].filter((r): r is AudienceReason => r !== undefined);
}

/** A chip of the «Получат» line. */
export type RecipientChip<U> =
  | { kind: "user"; user: U }
  | { kind: "allAdmins"; count: number; users: U[] }
  | { kind: "workshop"; count: number; users: U[] }
  | { kind: "more"; count: number; users: U[] };

/** More names than this are cut to «ещё N». */
export const MAX_RECIPIENT_CHIPS = 4;

/**
 * «Получат» shortened: when everyone of a group (but the author) gets it, one
 * chip «Все менеджеры · 5» / «Цех · 3» (from two people up); the rest by name,
 * at most {@link MAX_RECIPIENT_CHIPS} chips.
 */
export function recipientChips<U extends AudienceUser>(
  recipients: readonly U[],
  staff: readonly U[],
  authorId: string | null,
): RecipientChip<U>[] {
  const ids = new Set(recipients.map((u) => u.id));
  const groupIn = (match: (role: string) => boolean): U[] | null => {
    const all = staff.filter((u) => u.id !== authorId && match(u.role));
    return all.length >= 2 && all.every((u) => ids.has(u.id)) ? all : null;
  };
  const admins = groupIn(isStudioAdminRole);
  const workshop = groupIn((r) => r === "workshop");
  const grouped = new Set([...(admins ?? []), ...(workshop ?? [])].map((u) => u.id));
  const out: RecipientChip<U>[] = [];
  if (admins) out.push({ kind: "allAdmins", count: admins.length, users: admins });
  if (workshop) out.push({ kind: "workshop", count: workshop.length, users: workshop });
  const single = recipients.filter((u) => !grouped.has(u.id));
  const room = MAX_RECIPIENT_CHIPS - out.length;
  const shown = single.length > room ? single.slice(0, room - 1) : single;
  for (const user of shown) out.push({ kind: "user", user });
  const rest = single.slice(shown.length);
  if (rest.length > 0) out.push({ kind: "more", count: rest.length, users: rest });
  return out;
}
