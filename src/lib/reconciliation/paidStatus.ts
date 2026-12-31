/**
 * Paid status of fiscal (sale) invoices after bank allocations go away.
 *
 * `fiscal_invoices.paid_at` is a stored flag: auto/manual matching sets it once
 * bank allocations cover the invoice, and a fiscal receipt (B/f, cash/card at
 * the POS) sets it together with `receipt_settled_at`. Whenever allocations are
 * removed (unmatch, statement delete, …) the flag must be recomputed, or
 * «Продажи» keeps showing «Оплачено (перевод)» while debtors show the debt and
 * the invoice drops out of auto-match candidates (they filter `paidAt: null`).
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

type Db = typeof prisma | Prisma.TransactionClient;

const ZERO = new Prisma.Decimal(0);

export interface FiscalPaidInput {
  totalAmount: Prisma.Decimal | null;
  /** Settled by a fiscal receipt (cash/card at the POS) — paid regardless of bank. */
  receiptSettledAt: Date | null;
  /**
   * «Списать остаток»: the remainder the studio decided not to collect. It
   * covers the invoice like money does (but is never money received).
   */
  writtenOffAmount?: Prisma.Decimal | null;
}

/**
 * Should an invoice that is currently marked paid stay paid, given what its
 * remaining bank allocations add up to? Receipt-settled invoices always stay
 * paid; otherwise the remaining allocations must cover the full total (an
 * invoice without a total can't be proven covered). `allocated` includes any
 * bank fee written off on those allocations (`feeWriteOff`): a foreign
 * transfer that arrived short by the bank's fee still pays the invoice. A
 * written-off remainder (`writtenOffAmount`) counts as covered too, so a
 * written-off invoice is not reopened while its allocations stay as they were;
 * it reopens (with the write-off kept) only when real money is taken away.
 */
export function staysPaid(
  fi: FiscalPaidInput,
  allocated: Prisma.Decimal | null | undefined,
): boolean {
  if (fi.receiptSettledAt) return true;
  if (fi.totalAmount == null) return false;
  return (allocated ?? ZERO)
    .plus(fi.writtenOffAmount ?? ZERO)
    .greaterThanOrEqualTo(fi.totalAmount);
}

export interface ReopenedFiscalInvoice {
  id: string;
  seria: string;
  number: string;
  buyerIdno: string | null;
  totalAmount: string | null;
  /** Bank allocations still on the invoice after the change. */
  allocated: string;
}

/**
 * Clears `paidAt` on those of `fiscalInvoiceIds` that are marked paid but are
 * no longer fully covered by their remaining bank allocations (and were not
 * settled by a fiscal receipt). Call it AFTER the allocations were removed,
 * inside the same transaction. Returns the invoices that were reopened.
 */
export async function reopenUncoveredFiscalInvoices(
  db: Db,
  fiscalInvoiceIds: readonly (string | null | undefined)[],
): Promise<ReopenedFiscalInvoice[]> {
  const ids = [...new Set(fiscalInvoiceIds.filter((v): v is string => !!v))];
  if (ids.length === 0) return [];

  const paid = await db.fiscalInvoice.findMany({
    where: { id: { in: ids }, paidAt: { not: null } },
    select: {
      id: true,
      seria: true,
      number: true,
      buyerIdno: true,
      totalAmount: true,
      receiptSettledAt: true,
      writtenOffAmount: true,
    },
  });
  if (paid.length === 0) return [];

  const sums = await db.paymentAllocation.groupBy({
    by: ["fiscalInvoiceId"],
    where: { fiscalInvoiceId: { in: paid.map((f) => f.id) } },
    _sum: { amount: true, feeWriteOff: true },
  });
  const allocated = new Map(
    sums
      .filter((g) => g.fiscalInvoiceId)
      .map((g) => [
        g.fiscalInvoiceId as string,
        (g._sum.amount ?? ZERO).plus(g._sum.feeWriteOff ?? ZERO),
      ]),
  );

  const reopened = paid.filter((fi) => !staysPaid(fi, allocated.get(fi.id)));
  if (reopened.length === 0) return [];

  await db.fiscalInvoice.updateMany({
    where: { id: { in: reopened.map((f) => f.id) } },
    data: { paidAt: null },
  });
  // A fee write-off only exists to close an invoice: once the invoice is open
  // again it would be a stray credit. A new fee-tolerant confirm re-adds it.
  await db.paymentAllocation.updateMany({
    where: {
      fiscalInvoiceId: { in: reopened.map((f) => f.id) },
      feeWriteOff: { not: null },
    },
    data: { feeWriteOff: null },
  });

  return reopened.map((fi) => ({
    id: fi.id,
    seria: fi.seria,
    number: fi.number,
    buyerIdno: fi.buyerIdno,
    totalAmount: fi.totalAmount?.toFixed(2) ?? null,
    allocated: (allocated.get(fi.id) ?? ZERO).toFixed(2),
  }));
}
