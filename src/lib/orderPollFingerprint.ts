/**
 * Short string that changes whenever something the admin orders list or the
 * workshop sidebar shows has changed. Silent polling replaces the list only
 * when it differs, so every visible field must be part of it — including the
 * per-line production status (a line can turn «Готово» while the order
 * status stays «Печатается в цеху»).
 */
export interface PollFingerprintOrder {
  id: string;
  status: string;
  isPrio?: boolean | null;
  assignedTo?: string | null;
  isWorkshop?: boolean | null;
  needsProcurement?: boolean | null;
  commentCount?: number | null;
  unreadCommentCount?: number | null;
  /** Client chat badge: all messages / unread for the reader. */
  clientMessageCount?: number | null;
  unreadClientMessageCount?: number | null;
  /** Red «@» chip: an unseen mention of the reader. */
  hasUnseenMention?: boolean | null;
  /** «Ветка · N» / «Решено» chips on line cards. */
  lineThreads?: Record<string, { count: number; resolved: boolean }> | null;
  /** «Ещё 3 заказа с этого номера». */
  samePhoneOrders?: Array<{ id: string }> | null;
  notes?: string | null;
  issueReason?: string | null;
  price?: number | string | null;
  isPaid?: boolean | null;
  clientId?: string | null;
  /** «Дилер» chip: flips when the client's isDealer flag changes. */
  isDealerOrder?: boolean | null;
  /** «Без цены» chip: a line change can make a staff order a guarded one. */
  priceGuarded?: boolean | null;
  /** «Дилер изменил …» badge. */
  dealerEditedAt?: string | null;
  /** «Срочно» chip: fee and staff waive. */
  dealerUrgency?: { feeMdl: number; waived: boolean } | null;
  orderLines?: Array<{
    id: string;
    productionStatus?: string | null;
    /** «Нужен макет»: a flag + fix between two polls leaves the status WAITING but moves these. */
    layoutIssueAt?: string | null;
    layoutFixedAt?: string | null;
    /** Step 4: the owner replaced a waiting line's file — the status stays WAITING, this moves. */
    ownerReplacedAt?: string | null;
  }> | null;
}

function linesPart(order: PollFingerprintOrder): string {
  const lines = order.orderLines ?? [];
  return lines
    .map((l) => `${l.id}=${l.productionStatus ?? ""}/${l.layoutIssueAt ?? ""}/${l.layoutFixedAt ?? ""}/${l.ownerReplacedAt ?? ""}`)
    .join(",");
}

function threadsPart(order: PollFingerprintOrder): string {
  const lt = order.lineThreads;
  if (!lt) return "";
  return Object.keys(lt)
    .sort()
    .map((id) => `${id}=${lt[id].count}${lt[id].resolved ? "r" : ""}`)
    .join(",");
}

function dealerPart(order: PollFingerprintOrder): string {
  const u = order.dealerUrgency;
  return `${order.isDealerOrder ? 1 : 0}${order.priceGuarded ? "g" : ""}/${order.dealerEditedAt ?? ""}/${u ? `${u.feeMdl}${u.waived ? "w" : ""}` : ""}`;
}

export function orderPollFingerprint(list: readonly PollFingerprintOrder[]): string {
  return list
    .map(
      (o) =>
        `${o.id}:${o.status}:${o.isPrio}:${o.assignedTo}:${o.isWorkshop}:${o.needsProcurement ? 1 : 0}:${o.commentCount}:${o.unreadCommentCount}${o.hasUnseenMention ? "@" : ""}:${o.clientMessageCount ?? ""}/${o.unreadClientMessageCount ?? ""}:${o.notes}:${o.issueReason}:${o.price}:${o.isPaid}:${o.clientId ?? ""}:${dealerPart(o)}:${linesPart(o)}:${threadsPart(o)}:${(o.samePhoneOrders ?? []).map((x) => x.id).join(",")}`,
    )
    .join("|");
}
