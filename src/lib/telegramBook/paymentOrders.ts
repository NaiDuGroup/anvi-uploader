/**
 * Bookkeeping bot ↔ maib payment orders (stage 4): an invoice in an active order (not cancelled /
 * refused — `ACTIVE_ORDER_STATUSES`, the same rule that blocks «Оплачено наличными» / «картой
 * фирмы» in `cashPaidLoad`) is being paid by the bank. The bot never offers it in «🛒 Купил»,
 * never asks about it in the group, and «Верно» on «Нужно перечисление» for it puts no
 * «Попросили перечислить» mark.
 */
import { prisma } from "@/lib/prisma";
import { ACTIVE_ORDER_STATUSES } from "@/lib/bookkeeping/supplierPayments";

export interface InvoiceOrderRef {
  /** Our order number (YYMMDD + counter). */
  documentNumber: string;
  status: string;
}

/** invoice id → its active payment order (newest wins); free invoices are absent. */
export async function activeOrdersOf(ids: readonly string[]): Promise<Map<string, InvoiceOrderRef>> {
  const list = [...new Set(ids.filter(Boolean))];
  if (list.length === 0) return new Map();
  const rows = await prisma.supplierPaymentOrderInvoice.findMany({
    where: { purchaseInvoiceId: { in: list }, order: { status: { in: [...ACTIVE_ORDER_STATUSES] } } },
    select: { purchaseInvoiceId: true, order: { select: { documentNumber: true, status: true, createdAt: true } } },
    orderBy: { order: { createdAt: "asc" } },
  });
  const out = new Map<string, InvoiceOrderRef>();
  for (const r of rows) out.set(r.purchaseInvoiceId, { documentNumber: r.order.documentNumber, status: r.order.status });
  return out;
}

/** «уже в платёжке maib № 261225006» (the sender and the owner read the same words). */
export const inOrderText = (o: InvoiceOrderRef | null | undefined): string =>
  `уже в платёжке maib${o?.documentNumber ? ` № ${o.documentNumber}` : ""}`;
