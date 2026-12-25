/**
 * Small reads of the stage 4 payment orders used by «К оплате» and «Сегодня»
 * (kept apart from supplierPaymentsLoad to avoid an import cycle with payablesLoad).
 */
import { prisma } from "@/lib/prisma";
import type { PayableOrderRef } from "./payables";
import { ACTIVE_ORDER_STATUSES, WAITING_ORDER_STATUSES } from "./supplierPayments";

const cents = (v: unknown): number => Math.round(Number(v ?? 0) * 100);

/** invoice id → its active payment order (one per invoice by construction; newest wins). */
export async function loadActiveOrderInvoices(db: Pick<typeof prisma, "supplierPaymentOrderInvoice"> = prisma): Promise<Map<string, PayableOrderRef>> {
  const rows = await db.supplierPaymentOrderInvoice.findMany({
    where: { order: { status: { in: [...ACTIVE_ORDER_STATUSES] }, linkedTransactionId: null } },
    select: { purchaseInvoiceId: true, order: { select: { id: true, status: true, documentNumber: true, createdAt: true } } },
    orderBy: { order: { createdAt: "asc" } },
  });
  const out = new Map<string, PayableOrderRef>();
  for (const r of rows) out.set(r.purchaseInvoiceId, { orderId: r.order.id, status: r.order.status, documentNumber: r.order.documentNumber });
  return out;
}

/** supplier IDNO → Σ amounts of its active orders not yet matched to a statement row (MDL). */
export async function loadActiveAmountsBySupplier(db: Pick<typeof prisma, "supplierPaymentOrder"> = prisma): Promise<Map<string, number>> {
  const rows = await db.supplierPaymentOrder.groupBy({
    by: ["supplierIdno"],
    where: { status: { in: [...ACTIVE_ORDER_STATUSES] }, linkedTransactionId: null },
    _sum: { amount: true },
  });
  return new Map(rows.map((r) => [r.supplierIdno, cents(r._sum.amount) / 100]));
}

/** «Платёжки ждут подписи в maib: N на X MDL». */
export async function loadWaitingOrdersSummary(): Promise<{ count: number; total: number }> {
  const r = await prisma.supplierPaymentOrder.aggregate({
    where: { status: { in: [...WAITING_ORDER_STATUSES] } },
    _count: { _all: true },
    _sum: { amount: true },
  });
  return { count: r._count._all, total: cents(r._sum.amount) / 100 };
}
