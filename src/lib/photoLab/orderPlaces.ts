import type { Prisma } from "@prisma/client";
import { Prisma as PrismaNs } from "@prisma/client";
import { formatOrderLineItemRef } from "@/app/admin/_lib/orderLines";
import type { OrderLogEntry } from "@/lib/orderLog";
import { lineStatusForOrderStatus } from "@/lib/orderLineProductionStatus";
import { isUnpricedOrder, priceGuardFactsOf } from "@/lib/orderPriceGuard";
import { orderLinesStatusSyncWrite } from "@/lib/orderLineStatusSync";
import { deriveWorkshopOrderStatus, isWorkshopPhaseStatus } from "@/lib/orderStatusFromLines";
import {
  defaultLinePlace,
  isLabLine,
  isLabOutstanding,
  isWorkshopLine,
  linePlaceOf,
  type LinePlace,
} from "./linePlace";

/**
 * The places of an order's lines and what they mean for the order, inside the
 * caller's transaction. One function for every write that creates, edits,
 * hands over or finishes lines, so the rules are in one place:
 *
 * 1. a line whose place was not chosen by staff follows its product (an edit
 *    may turn a document into a photo magnet);
 * 2. an order in work has its photos in the lab queue, however it got there
 *    (status menu, dealer order, client approval, «Передать в работу»);
 * 3. the order status: nothing for the workshop → never in the workshop phase;
 *    photos added to a finished order → not finished any more.
 */

type Tx = Prisma.TransactionClient;

const SETTLE_SELECT = {
  id: true,
  orderNumber: true,
  status: true,
  deletedAt: true,
  price: true,
  source: true,
  creator: { select: { role: true } },
  studioClient: { select: { isDealer: true } },
  orderLines: {
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      productType: true,
      shopLineData: true,
      productionStatus: true,
      workPlace: true,
      workPlaceManual: true,
      labStatus: true,
      labShipmentId: true,
      labError: true,
      files: { select: { paperType: true } },
    },
  },
} as const satisfies Prisma.OrderSelect;

export interface SettleResult {
  oldStatus: string;
  newStatus: string;
}

export interface SettleOptions {
  /** Written to the history of a status that follows from the lines ("client" for a guest). */
  userId: string;
  /** Lines created by this write: placed whatever status they got from the order. */
  newLineIds?: "all" | readonly string[];
  /** Files changed: a file the lab refused may be fixed now. */
  filesChanged?: boolean;
  /** «Передать в работу»: queue the photos even when the order was not started. */
  handOver?: boolean;
  /**
   * An order without workshop lines becomes READY_IN_STUDIO once all is done. Only for
   * writes that finish a line: an order opened again by hand must not jump back.
   */
  finish?: boolean;
  /** The order is being created: its first status is not a change to write in the history. */
  created?: boolean;
  at?: Date;
}

export async function settleOrderPlacesInTx(tx: Tx, orderId: string, opts: SettleOptions): Promise<SettleResult | null> {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
  const order = await tx.order.findUnique({ where: { id: orderId }, select: SETTLE_SELECT });
  if (!order) return null;
  const same: SettleResult = { oldStatus: order.status, newStatus: order.status };
  if (order.deletedAt) return same;
  const at = opts.at ?? new Date();
  const isNew = (id: string): boolean => opts.newLineIds === "all" || opts.newLineIds?.includes(id) === true;
  const lines = order.orderLines;

  /** Lines that get the same place and status are written together. */
  const moved = new Map<string, { ids: string[]; workPlace: LinePlace; productionStatus: string }>();
  for (const l of lines) {
    if (l.workPlaceManual || l.workPlace == null || l.labShipmentId) continue;
    if (!isNew(l.id) && l.productionStatus !== "WAITING") continue;
    const place = defaultLinePlace(l);
    if (place === l.workPlace) continue;
    // A handed-over order keeps its history: only a new photo line of a delivered order counts as done.
    const productionStatus =
      place === "lab" ? (order.status === "DELIVERED" ? "DONE" : "WAITING") : workshopStatusOfMovedLine(order.status);
    Object.assign(l, { workPlace: place, productionStatus, labStatus: null });
    const key = `${place}|${productionStatus}`;
    const same = moved.get(key) ?? { ids: [], workPlace: place, productionStatus };
    same.ids.push(l.id);
    moved.set(key, same);
  }
  for (const { ids, workPlace, productionStatus } of moved.values()) {
    await tx.orderLine.updateMany({ where: { id: { in: ids } }, data: { workPlace, productionStatus, labStatus: null, labStatusAt: null } });
  }
  if (!lines.some((l) => !isWorkshopLine(l))) return same;

  if (opts.filesChanged) {
    const refused = lines.filter((l) => l.labError != null).map((l) => l.id);
    if (refused.length > 0) await tx.orderLine.updateMany({ where: { id: { in: refused } }, data: { labError: PrismaNs.DbNull } });
  }

  const inWork =
    opts.handOver === true ||
    !["NEW", "IN_PROGRESS", "ISSUE"].includes(order.status) ||
    (order.status === "IN_PROGRESS" && lines.some((l) => isLabLine(l) && l.labStatus != null));
  if (inWork) {
    const queue = lines.filter((l) => isLabOutstanding(l) && l.labStatus == null);
    if (queue.length > 0) {
      for (const l of queue) l.labStatus = "QUEUED";
      await tx.orderLine.updateMany({ where: { id: { in: queue.map((l) => l.id) } }, data: { labStatus: "QUEUED", labStatusAt: at } });
    }
  } else if (order.status === "NEW") {
    // Taken back to «Новый»: photos that have not left leave the queue too.
    await tx.orderLine.updateMany({
      where: { orderId, labStatus: "QUEUED", labShipmentId: null },
      data: { labStatus: null, labStatusAt: at },
    });
  }

  const next = statusFromPlaces(order, opts.finish === true);
  if (next === order.status) return same;
  await tx.order.update({
    where: { id: orderId },
    data: { status: next, isWorkshop: isWorkshopPhaseStatus(next), issueReason: null, issueReasonCode: null },
  });
  if (opts.created) return { oldStatus: order.status, newStatus: next };
  await tx.orderLog.create({
    data: {
      orderId,
      userId: opts.userId,
      action: "status_changed",
      field: "status",
      oldValue: order.status,
      newValue: next,
      metadata: { derived: true },
    },
  });
  return { oldStatus: order.status, newStatus: next };
}

function workshopStatusOfMovedLine(orderStatus: string): string {
  return isWorkshopPhaseStatus(orderStatus) ? "WAITING" : lineStatusForOrderStatus(orderStatus);
}

type SettleOrder = Prisma.OrderGetPayload<{ select: typeof SETTLE_SELECT }>;

function statusFromPlaces(order: SettleOrder, finish: boolean): string {
  const lines = order.orderLines;
  const workshop = lines.some(isWorkshopLine);
  const outstanding = lines.some(isLabOutstanding);
  const allDone = lines.every((l) => l.productionStatus === "DONE");
  // «Ждёт цены»: an unpriced dealer / staff order is not announced as ready.
  const canFinish = allDone && !isUnpricedOrder({ price: order.price, ...priceGuardFactsOf(order) });
  if (isWorkshopPhaseStatus(order.status)) {
    if (workshop) return deriveWorkshopOrderStatus(lines) ?? order.status;
    return finish && canFinish ? "READY_IN_STUDIO" : "IN_PROGRESS";
  }
  if ((order.status === "READY_IN_STUDIO" || order.status === "RETURNED_TO_STUDIO") && outstanding) {
    return workshop ? "WORKSHOP_PRINTING" : "IN_PROGRESS";
  }
  if (finish && !workshop && canFinish && (order.status === "NEW" || order.status === "IN_PROGRESS")) return "READY_IN_STUDIO";
  return order.status;
}

export type PlaceErrorCode =
  | "order_not_found"
  | "line_not_found"
  /** At the lab (or in a shipment being sent), received, or already printing: too late to move. */
  | "line_started"
  | "line_not_studio"
  | "order_closed"
  | "nothing_to_hand_over"
  | "price_required"
  | "line_not_lab"
  | "wrong_state";

export class PlaceError extends Error {
  constructor(
    readonly code: PlaceErrorCode,
    readonly httpStatus: number = 409,
  ) {
    super(code);
    this.name = "PlaceError";
  }
}

/** Lock the order (row lock first, like every other writer) and read it with its lines. */
export async function lockOrderForPlaces(tx: Tx, orderId: string): Promise<SettleOrder> {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
  const order = await tx.order.findUnique({ where: { id: orderId }, select: SETTLE_SELECT });
  if (!order || order.deletedAt) throw new PlaceError("order_not_found", 404);
  return order;
}

/** `#9751.1/4` of a line. */
export function lineCodeOf(order: { orderNumber: number; orderLines: readonly { id: string }[] }, lineId: string): string {
  return formatOrderLineItemRef(order.orderNumber, order.orderLines.findIndex((l) => l.id === lineId) + 1, order.orderLines.length);
}

export function labLog(
  order: { id: string; orderNumber: number; orderLines: readonly { id: string }[] },
  lineId: string,
  userId: string,
  action: "line_place_changed" | "line_lab_status" | "line_studio_done",
  oldValue: string | null,
  newValue: string,
  metadata: Record<string, unknown> = {},
): OrderLogEntry {
  return {
    orderId: order.id,
    userId,
    action,
    field: action === "line_place_changed" ? "workPlace" : "labStatus",
    oldValue,
    newValue,
    metadata: { orderLineId: lineId, lineCode: lineCodeOf(order, lineId), ...metadata } as Prisma.InputJsonObject,
  };
}

/** Staff choose where a line is made (and, for the lab, its paper when the order does not say it). */
export async function changeLinePlaceInTx(
  tx: Tx,
  params: { orderId: string; lineId: string; place: LinePlace; finish?: "glossy" | "matte" | null; userId: string; at?: Date },
): Promise<SettleResult> {
  const at = params.at ?? new Date();
  const order = await lockOrderForPlaces(tx, params.orderId);
  const line = order.orderLines.find((l) => l.id === params.lineId);
  if (!line) throw new PlaceError("line_not_found", 404);
  if (order.status === "DELIVERED") throw new PlaceError("order_closed");
  const from = linePlaceOf(line);
  const startedAtLab = line.labShipmentId != null || line.labStatus === "SENT" || line.labStatus === "RECEIVED";
  if (startedAtLab || (from !== params.place && line.productionStatus !== "WAITING")) throw new PlaceError("line_started");
  await tx.orderLine.update({
    where: { id: line.id },
    data: {
      workPlace: params.place,
      workPlaceManual: true,
      ...(params.finish !== undefined ? { labFinish: params.finish } : {}),
      labError: PrismaNs.DbNull,
      ...(from !== params.place ? { labStatus: null, labStatusAt: at, productionStatusAt: at } : {}),
    },
  });
  if (from !== params.place) {
    await tx.orderLog.create({ data: labLog(order, line.id, params.userId, "line_place_changed", from, params.place) as Prisma.OrderLogUncheckedCreateInput });
  }
  return (await settleOrderPlacesInTx(tx, order.id, { userId: params.userId, at })) ?? { oldStatus: order.status, newStatus: order.status };
}

/** «Готово» of a line the studio makes itself. */
export async function finishStudioLineInTx(tx: Tx, params: { orderId: string; lineId: string; done: boolean; userId: string; at?: Date }): Promise<SettleResult> {
  const at = params.at ?? new Date();
  const order = await lockOrderForPlaces(tx, params.orderId);
  const line = order.orderLines.find((l) => l.id === params.lineId);
  if (!line) throw new PlaceError("line_not_found", 404);
  if (linePlaceOf(line) !== "studio") throw new PlaceError("line_not_studio");
  if (order.status === "DELIVERED") throw new PlaceError("order_closed");
  const next = params.done ? "DONE" : "WAITING";
  if (line.productionStatus !== next) {
    await tx.orderLine.update({ where: { id: line.id }, data: { productionStatus: next, productionStatusAt: at } });
    await tx.orderLog.create({ data: labLog(order, line.id, params.userId, "line_studio_done", line.productionStatus, next) as Prisma.OrderLogUncheckedCreateInput });
  }
  return (await settleOrderPlacesInTx(tx, order.id, { userId: params.userId, at, finish: params.done })) ?? { oldStatus: order.status, newStatus: order.status };
}

/**
 * «Передать в работу»: workshop lines to the workshop, photos to the lab queue.
 * Pressed again it only does what is left (new photos); nothing left → an error.
 */
export async function startOrderWorkInTx(tx: Tx, params: { orderId: string; userId: string; at?: Date }): Promise<SettleResult> {
  const at = params.at ?? new Date();
  const order = await lockOrderForPlaces(tx, params.orderId);
  const before = order.status;
  const inStudio = before === "NEW" || before === "IN_PROGRESS";
  if (!inStudio && before !== "SENT_TO_WORKSHOP" && before !== "WORKSHOP_PRINTING") throw new PlaceError("order_closed");
  const toWorkshop = inStudio && order.orderLines.some(isWorkshopLine);
  const toLab = order.orderLines.some((l) => isLabOutstanding(l) && l.labStatus == null);
  const toStudio = before === "NEW" && order.orderLines.some((l) => linePlaceOf(l) === "studio");
  if (!toWorkshop && !toLab && !toStudio) throw new PlaceError("nothing_to_hand_over");
  const next = toWorkshop ? "SENT_TO_WORKSHOP" : inStudio ? "IN_PROGRESS" : before;
  if (next !== before) {
    await tx.order.update({
      where: { id: order.id },
      data: {
        status: next,
        assignedTo: params.userId,
        isWorkshop: toWorkshop,
        ...(toWorkshop ? { sentToWorkshopBy: params.userId, ...orderLinesStatusSyncWrite(next) } : {}),
      },
    });
    await tx.orderLog.create({
      data: { orderId: order.id, userId: params.userId, action: "status_changed", field: "status", oldValue: before, newValue: next },
    });
  }
  const settled = await settleOrderPlacesInTx(tx, order.id, { userId: params.userId, handOver: true, at });
  return { oldStatus: before, newStatus: settled?.newStatus ?? next };
}
