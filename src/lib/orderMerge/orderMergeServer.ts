import "server-only";
import { parseStockItemLineData, stockItemDisplayNames } from "@/lib/stockItem/stockItem";
import { settleOrderPlacesInTx } from "@/lib/photoLab/orderPlaces";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { formatOrderLineItemRef } from "@/app/admin/_lib/orderLines";
import { computeOrderProductTypeFromLines } from "@/lib/computeOrderProductType";
import { renameGeneratedLayoutsInTx } from "@/lib/files/generatedLayoutName";
import { orderLineHistorySnapshot } from "@/lib/orderEditSnapshot";
import type { OrderLogEntry } from "@/lib/orderLog";
import { serializeOrderPrice, toOrderPriceDecimal } from "@/lib/orderPriceDecimal";
import { procurementMetaToJson, procurementMetaToList } from "@/lib/orderProcurement";
import { HEAVY_TX_OPTIONS, prisma } from "@/lib/prisma";
import type { Locale } from "@/lib/i18n";
import type { ProductType } from "@/lib/validations";
import { MERGE_LOG_ACTIONS } from "./orderMergeLog";
import { combinedReadMark, type MergeMessage } from "./orderMergeReads";
import {
  mergedNotes,
  mergedPrice,
  mergedStatus,
  mergeProblems,
  mergeSequence,
  notesTooLong,
  type MergeOrderFacts,
  type MergeProblem,
} from "./orderMergeRules";

/**
 * «Объединить в один заказ»: the lines, files, conversations and stock
 * movements of the absorbed orders move to the kept order, all in one
 * transaction. The absorbed orders stay as empty soft-deleted rows with
 * `mergedIntoId`, so their numbers and public links lead to the kept order.
 *
 * Stock is not touched: a movement keeps its line, quantity and
 * `orderNumber` (the number it was taken under) and only points to the kept
 * order. What an order holds is the sum of its movements, so a later edit,
 * cancel or delete of the kept order returns everything once.
 */

type Tx = Prisma.TransactionClient;

export type OrderMergeErrorCode = "not_mergeable" | "changed";

export class OrderMergeError extends Error {
  constructor(
    readonly code: OrderMergeErrorCode,
    readonly problems: MergeProblem[] = [],
  ) {
    super(code);
    this.name = "OrderMergeError";
  }
}

const MERGE_ORDER_INCLUDE = {
  orderLines: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }], include: { files: { orderBy: { id: "asc" } } } },
  studioClient: { select: { isDealer: true } },
  invoiceLineItems: { select: { invoice: { select: { status: true } } } },
} satisfies Prisma.OrderInclude;

export type MergeOrderRow = Prisma.OrderGetPayload<{ include: typeof MERGE_ORDER_INCLUDE }>;

export function loadMergeOrders(ids: readonly string[], db: Tx | typeof prisma = prisma): Promise<MergeOrderRow[]> {
  return db.order.findMany({
    where: { id: { in: [...new Set(ids)] } },
    include: MERGE_ORDER_INCLUDE,
    orderBy: { orderNumber: "asc" },
  });
}

const CATALOG_LINE_TYPES = new Set(["mug", "notebook", "pen"]);

export function mergeFactsOf(o: MergeOrderRow): MergeOrderFacts {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    phone: o.phone,
    clientId: o.clientId,
    isDealerClient: o.studioClient?.isDealer === true,
    status: o.status,
    source: o.source,
    isPaid: o.isPaid,
    paymentStatus: o.paymentStatus,
    deleted: o.deletedAt != null,
    merged: o.mergedIntoId != null,
    invoiced: o.invoiceLineItems.some((li) => li.invoice.status !== "CANCELLED"),
    price: serializeOrderPrice(o.price),
    notes: o.notes,
    waitingVariantIds: procurementMetaToList(o.procurementMeta).flatMap((m) =>
      m.kind === "stock_variant" && !m.orderLineId ? [m.variantId] : [],
    ),
    lines: o.orderLines.map((l) => ({
      id: l.id,
      productionStatus: l.productionStatus,
      catalogVariantId: CATALOG_LINE_TYPES.has(l.productType) ? l.stockVariantId : null,
      workPlace: l.workPlace,
    })),
  };
}

/** The order as the admin saw it in the dialog: a merge of anything else is refused («changed»). */
export function mergeFingerprint(o: MergeOrderRow): string {
  const seen = {
    ...mergeFactsOf(o),
    lines: o.orderLines.map((l) => [
      l.id,
      l.productType,
      l.stockVariantId,
      l.productionStatus,
      l.workPlace,
      l.labStatus,
      l.files.map((f) => [f.id, f.fileUrl, f.copies]),
    ]),
  };
  return createHash("sha256").update(JSON.stringify(seen)).digest("base64url");
}

/** One order of the dialog: the facts the rules need + what is shown. */
export interface MergePreviewOrder extends MergeOrderFacts {
  clientName: string | null;
  createdAt: string;
  items: {
    id: string;
    name: string | null;
    /** Own name of a mug / notebook / pen («Блокнот Красный A5»): the type alone does not tell two of them apart. */
    product: Record<Locale, string> | null;
    type: string;
    qty: number | null;
    fileNames: string[];
  }[];
}

function catalogName(l: MergeOrderRow["orderLines"][number]): Record<Locale, string> | null {
  const goods = parseStockItemLineData(l.stockItemData);
  if (goods) return { ...stockItemDisplayNames(goods) };
  const raw = l.mugProductSnapshot ?? l.notebookProductSnapshot ?? l.penProductSnapshot;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const name = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
  const [ru, ro, en] = [name(raw.nameRu), name(raw.nameRo), name(raw.nameEn)];
  const any = ru || ro || en;
  return any ? { ru: ru || any, ro: ro || any, en: en || any } : null;
}

export function mergePreviewOrder(o: MergeOrderRow): MergePreviewOrder {
  return {
    ...mergeFactsOf(o),
    clientName: o.clientName,
    createdAt: o.createdAt.toISOString(),
    items: o.orderLines.map((l) => {
      const snap = orderLineHistorySnapshot(l);
      return { id: l.id, name: snap.name, product: catalogName(l), type: l.productType, qty: snap.qty, fileNames: l.files.map((f) => f.fileName) };
    }),
  };
}

export interface OrderMergeResult {
  id: string;
  orderNumber: number;
  /** The same merge had been done already (a repeated click). */
  alreadyMerged: boolean;
}

export async function mergeOrders(params: {
  keepId: string;
  /** Every order of the merge (the kept one too) → {@link mergeFingerprint} of what the admin saw. */
  fingerprints: ReadonlyMap<string, string>;
  userId: string;
}): Promise<OrderMergeResult> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction((tx) => mergeOrdersInTx(tx, params), HEAVY_TX_OPTIONS);
    } catch (error) {
      // Line-first writers (roll layouts, sheet pools) may deadlock with us: nothing was written, try again.
      if (attempt < 2 && isDeadlock(error)) continue;
      throw error;
    }
  }
}

function isDeadlock(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return true;
  return error instanceof Error && /40P01|deadlock detected/i.test(error.message);
}

async function mergeOrdersInTx(
  tx: Tx,
  params: { keepId: string; fingerprints: ReadonlyMap<string, string>; userId: string },
): Promise<OrderMergeResult> {
  const { keepId, userId } = params;
  const ids = [...new Set([keepId, ...params.fingerprints.keys()])].sort();
  // Same order (by id) as every other lock on orders. NO KEY: a stock movement being
  // written for one of them (its foreign key takes KEY SHARE) is not blocked against us.
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ANY(${ids}) ORDER BY id FOR NO KEY UPDATE`;
  const found = await loadMergeOrders(ids, tx);

  const keepRow = found.find((o) => o.id === keepId);
  const others = found.filter((o) => o.id !== keepId);
  if (
    keepRow &&
    !keepRow.deletedAt &&
    others.length > 0 &&
    found.length === ids.length &&
    others.every((o) => o.mergedIntoId === keepId)
  ) {
    return { id: keepRow.id, orderNumber: keepRow.orderNumber, alreadyMerged: true };
  }

  const problems = mergeProblems(found.map(mergeFactsOf));
  if (found.length !== ids.length) problems.unshift({ code: "not_found", orderNumbers: [] });
  if (problems.length > 0 || !keepRow) throw new OrderMergeError("not_mergeable", problems);
  if (found.some((o) => mergeFingerprint(o) !== params.fingerprints.get(o.id))) throw new OrderMergeError("changed");

  const seq = mergeSequence(found, keepId);
  const absorbed = seq.slice(1);
  const absorbedIds = absorbed.map((o) => o.id);
  const keep = seq[0]!;

  const notes = mergedNotes(seq.map((o) => ({ orderNumber: o.orderNumber, notes: o.notes, lineCount: o.orderLines.length })));
  if (notesTooLong(notes)) throw new OrderMergeError("not_mergeable", [{ code: "notes_too_long", orderNumbers: [] }]);
  const price = mergedPrice(seq.map((o) => serializeOrderPrice(o.price)));
  const status = mergedStatus(seq.map((o) => o.status));

  // Lines (and per-line writers of the board) wait until the merge is done.
  const lineIds = seq.flatMap((o) => o.orderLines.map((l) => l.id)).sort();
  await tx.$queryRaw`SELECT id FROM order_lines WHERE id = ANY(${lineIds}) ORDER BY id FOR UPDATE`;

  await fillLinesFromLegacyOrderData(tx, seq);

  let sortOrder = 0;
  for (const o of seq) {
    for (const l of o.orderLines) {
      await tx.orderLine.update({ where: { id: l.id }, data: { orderId: keepId, sortOrder } });
      sortOrder += 1;
    }
  }
  const from = { orderId: { in: absorbedIds } };
  const to = { orderId: keepId };
  await tx.file.updateMany({ where: from, data: to });
  await tx.orderFileArchive.updateMany({ where: from, data: to });
  await moveConversations(tx, keepId, absorbedIds, seq.map((o) => o.id));
  // Lines of a cancelled invoice only (anything else is refused above).
  await tx.invoiceLineItem.updateMany({ where: from, data: to });

  // Read before they move: the history says which movements came from which order.
  const movements = await tx.stockMovement.findMany({ where: from, select: { id: true, orderId: true } });
  await tx.stockMovement.updateMany({ where: from, data: to });
  // Archives of the old per-product ledgers: read by nobody, kept consistent.
  await tx.mugStockMovement.updateMany({ where: from, data: to });
  await tx.notebookStockMovement.updateMany({ where: from, data: to });
  await tx.penStockMovement.updateMany({ where: from, data: to });
  await tx.inkStockMovement.updateMany({ where: from, data: to });
  await tx.lfRollStockMovement.updateMany({ where: from, data: to });
  await tx.sheetPaperStockMovement.updateMany({ where: from, data: to });
  await tx.garmentStockMovement.updateMany({ where: from, data: to });
  await tx.dtfConsumableMovement.updateMany({ where: from, data: to });

  const now = new Date();
  await tx.order.update({
    where: { id: keepId },
    data: { ...(await orderScalarsFromLines(tx, keepId)), ...mergedColumns(seq), price: toOrderPriceDecimal(price), notes, status },
  });
  await renameGeneratedLayoutsInTx(tx, keepId);

  // Orders absorbed earlier by one that is absorbed now lead straight to the kept one.
  await tx.order.updateMany({ where: { mergedIntoId: { in: absorbedIds } }, data: { mergedIntoId: keepId } });
  await tx.order.updateMany({
    where: { id: { in: absorbedIds } },
    data: {
      mergedIntoId: keepId,
      mergedAt: now,
      mergedById: userId,
      deletedAt: now,
      needsProcurement: false,
      procurementMeta: Prisma.JsonNull,
    },
  });

  // The merged order keeps the photos of all orders on the way to the lab.
  await settleOrderPlacesInTx(tx, keepId, { userId });

  await writeMergeLogs(tx, { seq, userId, price, status, movements });
  return { id: keep.id, orderNumber: keep.orderNumber, alreadyMerged: false };
}

/**
 * Old one-product orders may hold the design, item and snapshot on the order
 * itself. The kept order's own columns are rewritten from its first line, so
 * whatever a line lacks is copied to it first.
 */
async function fillLinesFromLegacyOrderData(tx: Tx, orders: readonly MergeOrderRow[]): Promise<void> {
  const json = (v: Prisma.JsonValue) => v as Prisma.InputJsonValue;
  for (const o of orders) {
    for (const l of o.orderLines) {
      const data: Prisma.OrderLineUncheckedUpdateInput = {};
      if (l.productType === "mug" && o.productType === "mug") {
        if (l.mugLayoutData == null && o.mugLayoutData != null) data.mugLayoutData = json(o.mugLayoutData);
        if (l.mugProductSnapshot == null && o.mugProductSnapshot != null) data.mugProductSnapshot = json(o.mugProductSnapshot);
        if (l.mugProductId == null && o.mugProductId != null) data.mugProductId = o.mugProductId;
      } else if (l.productType === "notebook" && o.productType === "notebook") {
        if (l.notebookLayoutData == null && o.notebookLayoutData != null) data.notebookLayoutData = json(o.notebookLayoutData);
        if (l.notebookProductSnapshot == null && o.notebookProductSnapshot != null)
          data.notebookProductSnapshot = json(o.notebookProductSnapshot);
        if (l.notebookProductId == null && o.notebookProductId != null) data.notebookProductId = o.notebookProductId;
      } else if (l.productType === "pen" && o.productType === "pen") {
        if (l.penLayoutData == null && o.penLayoutData != null) data.penLayoutData = json(o.penLayoutData);
        if (l.penProductSnapshot == null && o.penProductSnapshot != null) data.penProductSnapshot = json(o.penProductSnapshot);
        if (l.penProductId == null && o.penProductId != null) data.penProductId = o.penProductId;
      }
      if (Object.keys(data).length > 0) await tx.orderLine.update({ where: { id: l.id }, data });
    }
  }
}

/** Product columns of the order as a natively created multi-line order has them (`buildOrderDenormalizedScalars`). */
async function orderScalarsFromLines(tx: Tx, orderId: string): Promise<Prisma.OrderUncheckedUpdateInput> {
  const lines = await tx.orderLine.findMany({ where: { orderId }, orderBy: { sortOrder: "asc" } });
  // A set's box line is packaging, not a product of its own.
  const products = lines.filter((l) => l.productType !== "set_box");
  const productType = computeOrderProductTypeFromLines(products.map((l) => ({ productType: l.productType as ProductType })));
  const first = products[0];
  const pick = (type: string, v: Prisma.JsonValue | undefined) =>
    productType === type && v != null ? (v as Prisma.InputJsonValue) : Prisma.JsonNull;
  return {
    productType,
    mugLayoutData: pick("mug", first?.mugLayoutData),
    mugProductSnapshot: pick("mug", first?.mugProductSnapshot),
    mugProductId: null,
    notebookLayoutData: pick("notebook", first?.notebookLayoutData),
    notebookProductSnapshot: pick("notebook", first?.notebookProductSnapshot),
    notebookProductId: null,
    penLayoutData: Prisma.JsonNull,
    penProductSnapshot: pick("pen", first?.penProductSnapshot),
    penProductId: null,
  };
}

const latest = (dates: readonly (Date | null)[]): Date | null =>
  dates.reduce<Date | null>((a, d) => (d && (!a || d > a) ? d : a), null);

/** The other columns of the kept order. `sequence`: kept order first. */
function mergedColumns(seq: readonly MergeOrderRow[]): Prisma.OrderUncheckedUpdateInput {
  const keep = seq[0]!;
  const procurement = seq.flatMap((o) => procurementMetaToList(o.procurementMeta));
  const waits = seq.some((o) => o.needsProcurement);
  const client = seq.find((o) => o.clientId != null);
  const feedback = [...new Set(seq.flatMap((o) => (o.approvalFeedback?.trim() ? [o.approvalFeedback.trim()] : [])))];
  // Dealer «Срочно»: every fee is part of its order's price, so the fees add up with the prices.
  const urgent = seq.filter((o) => o.urgencyByDealerAt != null);
  const firstUrgent = urgent[0];
  const fees = urgent.flatMap((o) => (o.urgencyFee == null ? [] : [o.urgencyFee]));
  const allWaived = urgent.length > 0 && urgent.every((o) => o.urgencyFeeWaivedAt != null);
  return {
    // The client from the registry, when only an absorbed order was linked to one (same phone).
    ...(keep.clientId == null && client ? { clientId: client.clientId, phone: client.phone, clientName: client.clientName } : {}),
    ...(keep.clientId == null && !client ? { clientName: seq.find((o) => o.clientName)?.clientName ?? null } : {}),
    isPrio: seq.some((o) => o.isPrio),
    sentToWorkshopBy: keep.sentToWorkshopBy ?? seq.find((o) => o.sentToWorkshopBy)?.sentToWorkshopBy ?? null,
    approvalFeedback: feedback.length > 0 ? feedback.join("\n") : null,
    // The client's links work as long as the longest of them did.
    expiresAt: latest(seq.map((o) => o.expiresAt)) ?? keep.expiresAt,
    dealerEditedAt: latest(seq.map((o) => o.dealerEditedAt)),
    needsProcurement: waits,
    // One entry per shortage, never summed: receipts match them one by one.
    procurementMeta: waits && procurement.length > 0 ? procurementMetaToJson(procurement) : Prisma.JsonNull,
    ...(firstUrgent
      ? {
          urgencyFee: fees.length > 0 ? fees.reduce((a, b) => a.plus(b)) : null,
          urgencyByDealerAt: firstUrgent.urgencyByDealerAt,
          urgencySetById: firstUrgent.urgencySetById,
          urgencyFeeWaivedAt: allWaived ? firstUrgent.urgencyFeeWaivedAt : null,
          urgencyFeeWaivedById: allWaived ? firstUrgent.urgencyFeeWaivedById : null,
        }
      : {}),
  };
}

/** Comments, the client chat, photos and who read what. Before the move: `allIds` are still apart. */
async function moveConversations(tx: Tx, keepId: string, absorbedIds: string[], allIds: string[]): Promise<void> {
  const where = { orderId: { in: allIds } };
  const [comments, reads, threadReads, clientMessages, clientReads] = await Promise.all([
    tx.comment.findMany({ where, select: { orderId: true, userId: true, orderLineId: true, createdAt: true } }),
    tx.commentRead.findMany({ where }),
    tx.commentThreadRead.findMany({ where }),
    tx.clientMessage.findMany({ where, select: { orderId: true, userId: true, createdAt: true, user: { select: { role: true } } } }),
    tx.clientMessageRead.findMany({ where }),
  ]);

  const from = { orderId: { in: absorbedIds } };
  const to = { orderId: keepId };
  await tx.comment.updateMany({ where: from, data: to });
  await tx.commentThreadEvent.updateMany({ where: from, data: to });
  await tx.messageAttachment.updateMany({ where: from, data: to });
  await tx.clientMessage.updateMany({ where: from, data: to });

  const byUser = <R extends { userId: string }>(rows: readonly R[]): Map<string, R[]> => {
    const out = new Map<string, R[]>();
    for (const r of rows) out.set(r.userId, [...(out.get(r.userId) ?? []), r]);
    return out;
  };
  const lineSeen = new Map(
    threadReads.filter((r) => r.threadKey !== "").map((r) => [`${r.userId}|${r.threadKey}`, r.seenThrough.getTime()]),
  );
  const commentsFor = (userId: string): MergeMessage[] =>
    comments.map((c) => ({
      orderId: c.orderId,
      createdAt: c.createdAt,
      settled:
        c.userId === userId ||
        (c.orderLineId != null && (lineSeen.get(`${userId}|${c.orderLineId}`) ?? -Infinity) >= c.createdAt.getTime()),
    }));

  // «Весь заказ» unread marks of the staff.
  await tx.commentRead.deleteMany({ where });
  for (const [userId, rows] of byUser(reads)) {
    const readAt = combinedReadMark(commentsFor(userId), new Map(rows.map((r) => [r.orderId, r.readAt])));
    if (readAt) await tx.commentRead.create({ data: { orderId: keepId, userId, readAt } });
  }

  // Receipts («Прочитали: …»): marks of a line's own thread go with the line, «Весь заказ» marks are combined.
  await tx.commentThreadRead.updateMany({ where: { ...from, threadKey: { not: "" } }, data: to });
  await tx.commentThreadRead.deleteMany({ where: { ...where, threadKey: "" } });
  await tx.readReceiptMove.updateMany({ where: { ...from, threadKey: { not: "" } }, data: to });
  for (const [userId, rows] of byUser(threadReads.filter((r) => r.threadKey === ""))) {
    const seenThrough = combinedReadMark(commentsFor(userId), new Map(rows.map((r) => [r.orderId, r.seenThrough])));
    await moveReceiptMoves(tx, { keepId, allIds, channel: "thread", userId, seenThrough });
    if (!seenThrough) continue;
    const readAt = latest(rows.map((r) => r.readAt))!;
    await tx.commentThreadRead.create({ data: { orderId: keepId, userId, threadKey: "", seenThrough, readAt } });
  }

  // Client chat: unread = written by the other side.
  await tx.clientMessageRead.deleteMany({ where });
  const roles = await tx.user.findMany({
    where: { id: { in: [...new Set(clientReads.map((r) => r.userId))] } },
    select: { id: true, role: true },
  });
  const customers = new Set(roles.filter((u) => u.role === "customer").map((u) => u.id));
  for (const [userId, rows] of byUser(clientReads)) {
    const isCustomer = customers.has(userId);
    const messages = clientMessages.map((m) => ({
      orderId: m.orderId,
      createdAt: m.createdAt,
      settled: m.userId === userId || (m.user.role === "customer") === isCustomer,
    }));
    const readAt = combinedReadMark(messages, new Map(rows.map((r) => [r.orderId, r.readAt])));
    const seen = rows.flatMap((r) => (r.seenThrough ? [[r.orderId, r.seenThrough] as const] : []));
    const seenThrough = combinedReadMark(messages, new Map(seen));
    const dropped = await moveReceiptMoves(tx, { keepId, allIds, channel: "client", userId, seenThrough });
    if (!readAt) continue;
    const seenAt = seenThrough ? (latest(rows.map((r) => r.seenAt)) ?? readAt) : null;
    await tx.clientMessageRead.create({ data: { orderId: keepId, userId, readAt, seenThrough, seenAt } });
    if (dropped > 0 && seenThrough && seenAt) {
      // The dropped move also covered messages up to here: they stay «Прочитано».
      await tx.readReceiptMove.create({
        data: { orderId: keepId, channel: "client", threadKey: "", userId, seenThrough, movedAt: seenAt },
      });
    }
  }
  // Whatever is left of readers without a watermark row.
  await tx.readReceiptMove.deleteMany({ where: from });
}

/**
 * «Seen» log of a whole conversation: a move past the combined mark would claim
 * messages of the other orders that were never on that reader's screen, so it is dropped.
 */
async function moveReceiptMoves(
  tx: Tx,
  p: { keepId: string; allIds: string[]; channel: "thread" | "client"; userId: string; seenThrough: Date | null },
): Promise<number> {
  const where = { orderId: { in: p.allIds }, channel: p.channel, threadKey: "", userId: p.userId };
  const { count } = await tx.readReceiptMove.deleteMany({
    where: p.seenThrough ? { ...where, seenThrough: { gt: p.seenThrough } } : where,
  });
  await tx.readReceiptMove.updateMany({ where, data: { orderId: p.keepId } });
  return count;
}

async function writeMergeLogs(
  tx: Tx,
  p: {
    seq: readonly MergeOrderRow[];
    userId: string;
    price: number | null;
    status: string;
    movements: readonly { id: string; orderId: string | null }[];
  },
): Promise<void> {
  const keep = p.seq[0]!;
  const total = p.seq.reduce((n, o) => n + o.orderLines.length, 0);
  let position = 0;
  const orders = p.seq.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    price: serializeOrderPrice(o.price),
    status: o.status,
    notes: o.notes,
    lines: o.orderLines.map((l) => {
      position += 1;
      return { id: l.id, lineCode: formatOrderLineItemRef(keep.orderNumber, position, total) };
    }),
    // The movements keep the order number they were taken under as well.
    stockMovementIds: p.movements.filter((m) => m.orderId === o.id).map((m) => m.id),
  }));
  const priceText = (v: number | null) => (v == null ? null : String(v));
  const logs: OrderLogEntry[] = [
    {
      orderId: keep.id,
      userId: p.userId,
      action: MERGE_LOG_ACTIONS.kept,
      field: "price",
      oldValue: priceText(serializeOrderPrice(keep.price)),
      newValue: priceText(p.price),
      metadata: { orders } as unknown as Prisma.InputJsonValue,
    },
    ...p.seq.slice(1).map((o) => ({
      orderId: o.id,
      userId: p.userId,
      action: MERGE_LOG_ACTIONS.absorbed,
      metadata: { orderId: keep.id, orderNumber: keep.orderNumber },
    })),
  ];
  if (p.status !== keep.status) {
    logs.push({
      orderId: keep.id,
      userId: p.userId,
      action: "status_changed",
      field: "status",
      oldValue: keep.status,
      newValue: p.status,
    });
  }
  await tx.orderLog.createMany({ data: logs });
}

/** Thrown inside an order write whose order was merged into another meanwhile. */
export class OrderMergedAwayError extends Error {
  constructor() {
    super("order_merged_away");
    this.name = "OrderMergedAwayError";
  }
}

/**
 * First statement of a write that must not land on an order merged away since
 * it was read: waits for a merge in progress. «write» when the same
 * transaction updates the order itself (a shared lock would be upgraded, and
 * two such writers would deadlock), «read» when it only adds rows to it.
 */
export async function assertNotMergedAwayInTx(tx: Tx, orderId: string, lock: "read" | "write"): Promise<void> {
  const rows = await tx.$queryRaw<{ merged_into_id: string | null }[]>`
    SELECT merged_into_id FROM orders WHERE id = ${orderId}
    ${lock === "write" ? Prisma.sql`FOR NO KEY UPDATE` : Prisma.sql`FOR SHARE`}`;
  if (rows[0]?.merged_into_id) throw new OrderMergedAwayError();
}

/** Code of the answer to an edit form that was opened before a merge. */
export const ORDER_EDIT_STALE_CODE = "order_merged";

export class OrderEditStaleError extends Error {
  constructor() {
    super(ORDER_EDIT_STALE_CODE);
    this.name = "OrderEditStaleError";
  }
}

/**
 * An order edit sends every line of the order; one that is missing gets
 * removed. A form opened before other orders were merged in does not know
 * their lines, so its save is refused instead of dropping them.
 * Under the order lock. `knownLineIds`: the lines the form was opened with
 * (older open tabs: the lines it sends).
 */
export async function assertEditKnowsMergedLinesInTx(
  tx: Tx,
  orderId: string,
  knownLineIds: readonly (string | undefined)[],
): Promise<void> {
  const absorbed = await tx.order.count({ where: { mergedIntoId: orderId } });
  if (absorbed === 0) return;
  const known = new Set(knownLineIds);
  const lines = await tx.orderLine.findMany({ where: { orderId }, select: { id: true } });
  if (lines.some((l) => !known.has(l.id))) throw new OrderEditStaleError();
}
