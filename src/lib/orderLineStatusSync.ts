import type { Prisma } from "@prisma/client";
import {
  lineStatusForOrderStatus,
  orderStatusKeepsLineStatuses,
  type LineProductionStatus,
} from "@/lib/orderLineProductionStatus";
import { CLEARED_LAYOUT_ISSUE_FIELDS } from "@/lib/layoutIssue";
import { deriveWorkshopOrderStatus, isWorkshopPhaseStatus } from "@/lib/orderStatusFromLines";
import { isLabOutstanding, isOutstandingElsewhere, isWorkshopLine, READY_ORDER_STATUSES, type LinePlace } from "@/lib/photoLab/linePlace";

/**
 * Keeps `OrderLine.productionStatus` in sync with `Order.status` (step 1 of
 * the per-line production status; see `src/lib/orderLineProductionStatus.ts`).
 *
 * Every write of `Order.status` goes through one of these:
 * - {@link orderLinesStatusSyncWrite}: nested write merged into the same
 *   `order.update({ data })` (Prisma runs it in one transaction). There is no
 *   bulk `order.updateMany` of `status` today; a new one must sync its lines
 *   in the same transaction too;
 * - {@link newLineProductionFields}: lines created on an existing order.
 *
 * An order going to ISSUE leaves its lines as they are, and coming back from
 * ISSUE to the workshop they go on from where they were
 * ({@link linesKeptAfterIssue}). «Нужен макет»
 * (NEEDS_LAYOUT) lines are never moved by an order-level write: in the workshop
 * phase they keep their status and flag ({@link planOrderStatusWrite}), and a
 * status outside the workshop phase is refused while any line is flagged.
 *
 * Lines at the photo lab are never moved by an order-level write (only the lab
 * page moves them), and an order with photos still out is refused a ready
 * status. Studio lines follow the studio statuses, not the workshop ones.
 */

/**
 * `productionStatus` of a line created on an order whose status is `orderStatus`.
 * Its place starts as the workshop; `settleOrderPlacesInTx` then sends photos to the lab.
 */
export function newLineProductionFields(orderStatus: string): { productionStatus: LineProductionStatus; workPlace: LinePlace } {
  return { productionStatus: lineStatusForOrderStatus(orderStatus), workPlace: "workshop" };
}

export interface OrderLinesStatusSyncWrite {
  orderLines?: {
    updateMany: {
      where: Prisma.OrderLineScalarWhereInput;
      data: Prisma.OrderLineUncheckedUpdateManyWithoutOrderInput;
    };
  };
}

/**
 * Nested `orderLines` write to spread into an `order.update({ data })` that
 * may set `status`. Empty when no status is written (`undefined`), or the
 * order goes to ISSUE. Only lines whose status actually changes get a new
 * `productionStatusAt`. «Нужен макет» (NEEDS_LAYOUT) lines are left alone —
 * status and flag (callers outside the workshop phase must refuse the write
 * first, see {@link planOrderStatusWrite}).
 */
export function orderLinesStatusSyncWrite(
  newOrderStatus: unknown,
  at: Date = new Date(),
  /** From {@link planOrderStatusWrite}: lines an order back from ISSUE keeps. */
  linesKept?: LinesKeptAfterIssue,
): OrderLinesStatusSyncWrite {
  if (typeof newOrderStatus !== "string" || orderStatusKeepsLineStatuses(newOrderStatus)) return {};
  if (linesKept === "all") return {};
  const productionStatus = lineStatusForOrderStatus(newOrderStatus);
  const notMoved: LinePlace[] = isWorkshopPhaseStatus(newOrderStatus) ? ["lab", "studio"] : ["lab"];
  return {
    orderLines: {
      updateMany: {
        where: {
          productionStatus: { notIn: [productionStatus, "NEEDS_LAYOUT", ...(linesKept === "done" ? ["DONE"] : [])] },
          // Null (a line from before the photo lab) is a workshop line; SQL `NOT IN` alone would skip it.
          OR: [{ workPlace: null }, { workPlace: { notIn: notMoved } }],
        },
        data: { productionStatus, productionStatusAt: at, ...CLEARED_LAYOUT_ISSUE_FIELDS },
      },
    },
  };
}

/** `all` = no line moves; `done` = printed lines stay printed, the others follow the order. */
export type LinesKeptAfterIssue = "all" | "done";

/**
 * An order in ISSUE goes back to the workshop: what was printed must not queue
 * again (owner, 2026-12-30). «Передан в цех» keeps every line, «Печатается»
 * keeps the printed ones. Not when EVERY line is printed: sending such an
 * order back means a reprint, so its lines start over as before.
 */
export function linesKeptAfterIssue(
  currentStatus: string | undefined,
  requestedStatus: string,
  lines: readonly { productionStatus: string }[],
): LinesKeptAfterIssue | undefined {
  if (currentStatus !== "ISSUE" || lines.every((l) => l.productionStatus === "DONE")) return undefined;
  if (requestedStatus === "SENT_TO_WORKSHOP") return "all";
  if (requestedStatus === "WORKSHOP_PRINTING") return "done";
  return undefined;
}

export type OrderStatusWritePlan =
  /** Refused: these lines wait for a layout and the target is outside the workshop phase. */
  | { ok: false; needsLayoutLineIds: string[] }
  /** Refused: these lines are still made elsewhere (photos not back), the order cannot be ready. */
  | { ok: false; needsLayoutLineIds: []; outstandingLineIds: string[] }
  /**
   * Allowed: store `status` (in the workshop phase the one derived from the
   * lines after the write, which may differ from the requested one);
   * `keptLineIds` are the NEEDS_LAYOUT lines the write leaves as they are.
   */
  | { ok: true; status: string; keptLineIds: string[]; linesKept?: LinesKeptAfterIssue };

/**
 * What an order-level status write (`PATCH /api/orders/[id]`, layout save
 * roll-back, …) may do to an order with these lines. Pure.
 *
 * - ISSUE: allowed as requested, lines untouched;
 * - workshop phase: every line but NEEDS_LAYOUT ones follows the target; the
 *   stored status is derived from the resulting lines (NEEDS_LAYOUT counts as
 *   WAITING, so e.g. WORKSHOP_READY with a flagged line → WORKSHOP_PRINTING);
 *   from ISSUE (`currentStatus`) see {@link linesKeptAfterIssue}, judged by the
 *   workshop's own lines: photos at the lab do not turn a reprint into «go on»;
 * - any other status: refused while a line is NEEDS_LAYOUT;
 * - a ready status (READY_IN_STUDIO, RETURNED_TO_STUDIO, DELIVERED): refused while
 *   photos are not back from the lab. WORKSHOP_READY is derived, so it is stored as
 *   WORKSHOP_PRINTING then;
 * - a workshop status for an order with nothing to make there (photos only):
 *   stored as IN_PROGRESS, it never enters the workshop.
 */
export function planOrderStatusWrite(
  requestedStatus: string,
  lines: readonly { id: string; productionStatus: string; workPlace?: string | null }[],
  currentStatus?: string,
): OrderStatusWritePlan {
  if (orderStatusKeepsLineStatuses(requestedStatus)) return { ok: true, status: requestedStatus, keptLineIds: [] };
  const flagged = lines.filter((l) => l.productionStatus === "NEEDS_LAYOUT").map((l) => l.id);
  if ((READY_ORDER_STATUSES as readonly string[]).includes(requestedStatus)) {
    const nothingInWorkshop = !lines.some(isWorkshopLine);
    const open = lines.filter(nothingInWorkshop && requestedStatus === "WORKSHOP_READY" ? isOutstandingElsewhere : isLabOutstanding);
    if (open.length > 0 && (requestedStatus !== "WORKSHOP_READY" || nothingInWorkshop)) {
      return { ok: false, needsLayoutLineIds: [], outstandingLineIds: open.map((l) => l.id) };
    }
  }
  if (!isWorkshopPhaseStatus(requestedStatus)) {
    return flagged.length > 0
      ? { ok: false, needsLayoutLineIds: flagged }
      : { ok: true, status: requestedStatus, keptLineIds: [] };
  }
  if (lines.length > 0 && !lines.some(isWorkshopLine)) return { ok: true, status: "IN_PROGRESS", keptLineIds: flagged };
  const target = lineStatusForOrderStatus(requestedStatus);
  const linesKept = linesKeptAfterIssue(currentStatus, requestedStatus, lines.filter(isWorkshopLine));
  const stays = (l: { productionStatus: string; workPlace?: string | null }) =>
    !isWorkshopLine(l) ||
    l.productionStatus === "NEEDS_LAYOUT" ||
    linesKept === "all" ||
    (linesKept === "done" && l.productionStatus === "DONE");
  const next = lines.map((l) => ({ productionStatus: stays(l) ? l.productionStatus : target, workPlace: l.workPlace }));
  return {
    ok: true,
    status: deriveWorkshopOrderStatus(next) ?? requestedStatus,
    keptLineIds: flagged,
    ...(linesKept ? { linesKept } : {}),
  };
}
