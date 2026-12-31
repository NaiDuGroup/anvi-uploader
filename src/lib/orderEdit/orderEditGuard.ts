import "server-only";
import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import type { prisma } from "@/lib/prisma";
import { URGENCY_LOG_ACTIONS } from "@/lib/dealerUrgency";
import { orderEditRu } from "@/lib/i18n/orderEdit/ru";
import { ORDER_CHANGED_CODE, type OrderChangedBody, type OrderChangedBy } from "@/lib/orderEditCodes";
import { MERGE_LOG_ACTIONS } from "@/lib/orderMerge/orderMergeLog";
import { assertEditKnowsMergedLinesInTx } from "@/lib/orderMerge/orderMergeServer";
import {
  ORDER_EDIT_VERSION_SELECT,
  orderEditVersion,
  orderEditVersionMatches,
  parseOrderEditVersion,
  type OrderEditVersionRow,
} from "./orderEditVersion";

type Db = Prisma.TransactionClient | typeof prisma;

/** History entries of an edit of the content (`orderEditVersion.ts`); status changes, 🔥 and workshop flags are not. */
const EDIT_LOG: Prisma.OrderLogWhereInput = {
  OR: [
    {
      action: {
        in: [
          "file_added",
          "file_removed",
          "file_updated",
          "dealer_edited",
          "line_file_replaced",
          "line_layout_fixed",
          "line_canvas_edge",
          MERGE_LOG_ACTIONS.kept,
          ...Object.values(URGENCY_LOG_ACTIONS),
        ],
      },
    },
    {
      action: "field_updated",
      field: { in: ["price", "clientId", "notes", "order_structure"] },
    },
    // With a linked client these only follow its card, whoever clicked.
    { action: "field_updated", field: { in: ["phone", "clientName"] }, order: { clientId: null } },
  ],
};

function lastEditLog(db: Db, orderId: string) {
  return db.orderLog.findFirst({
    where: { orderId, ...EDIT_LOG },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, userId: true, createdAt: true },
  });
}

/**
 * Version for the form that opens now. Read BEFORE the rows the form shows: an
 * edit in between is then a needless question, never a silent loss.
 */
export async function loadOrderEditVersion(db: Db, orderId: string): Promise<string | null> {
  const log = await lastEditLog(db, orderId);
  const order = await db.order.findUnique({ where: { id: orderId }, select: ORDER_EDIT_VERSION_SELECT });
  return order ? orderEditVersion(order, log?.id ?? null) : null;
}

/** The order was edited by somebody else (or in another tab) while the form was open. */
export class OrderChangedError extends Error {
  constructor(readonly body: OrderChangedBody) {
    super(ORDER_CHANGED_CODE);
    this.name = "OrderChangedError";
  }
}

export function orderChangedResponse(error: OrderChangedError): NextResponse {
  return NextResponse.json(error.body, { status: 409 });
}

/** Who saves: staff see names; a dealer never learns who in the studio it was. */
export interface OrderEditViewer {
  userId: string;
  kind: "staff" | "dealer";
}

async function changedBy(db: Db, userId: string, viewer: OrderEditViewer): Promise<OrderChangedBy> {
  if (viewer.kind === "staff" && userId === viewer.userId) return { who: "self" };
  if (userId === "client") return viewer.kind === "dealer" ? { who: "cabinet" } : { who: "client" };
  const u = await db.user.findUnique({
    where: { id: userId },
    select: {
      name: true,
      displayName: true,
      role: true,
      studioCustomer: { select: { isDealer: true, companyName: true, personName: true } },
    },
  });
  if (viewer.kind === "dealer") return { who: u?.role === "customer" ? "cabinet" : "studio" };
  if (!u) return { who: "unknown" };
  if (u.role !== "customer") return { who: "staff", name: u.displayName ?? u.name };
  return {
    who: u.studioCustomer?.isDealer ? "dealer" : "client",
    name: u.studioCustomer?.companyName ?? u.studioCustomer?.personName ?? u.displayName ?? u.name,
  };
}

/**
 * Refuses a save of a form that does not know the order as it is now. `sent`:
 * the version the form was opened with; none (a page opened before the
 * release): saved as before. `order`: the row to compare, inside the save
 * transaction the one read under the lock.
 *
 * A merge comes first: its lines may not be dropped even by «save anyway»
 * (`assertEditKnowsMergedLinesInTx`).
 */
export async function assertOrderNotChanged(
  db: Db,
  params: {
    orderId: string;
    order: OrderEditVersionRow;
    sent: string | null | undefined;
    knownLineIds: readonly (string | undefined)[];
    viewer: OrderEditViewer;
  },
): Promise<void> {
  const { orderId, order, viewer } = params;
  const sent = parseOrderEditVersion(params.sent);
  if (!sent || orderEditVersionMatches(order, sent)) return;
  await assertEditKnowsMergedLinesInTx(db as Prisma.TransactionClient, orderId, params.knownLineIds);

  const log = await lastEditLog(db, orderId);
  // The newest entry was there when the form opened: the history does not know this change.
  const known = log != null && log.id !== sent.lastEditLogId;
  throw new OrderChangedError({
    error: orderEditRu.changedShort,
    code: ORDER_CHANGED_CODE,
    changedBy: known ? await changedBy(db, log.userId, viewer) : { who: "unknown" },
    changedAt: known ? log.createdAt.toISOString() : null,
    // Only the staff may save over it, and only over what the refusal showed.
    ...(viewer.kind === "staff"
      ? {
          version: orderEditVersion(order, log?.id ?? null),
          lineIds: order.orderLines.map((l) => l.id),
          fileIds: order.orderLines.flatMap((l) => l.files.map((f) => f.id)),
        }
      : {}),
  });
}
