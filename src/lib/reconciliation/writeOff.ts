/**
 * «Списать остаток»: close the small unpaid remainder of one sales fiscal
 * invoice that the studio decided not to collect (e.g. NILITAX paid 600 of a
 * 660 invoice). One write-off per invoice, stored on the invoice itself.
 *
 * The written-off amount covers the invoice in every balance (paid state,
 * auto-match remaining, debts, reminders, the act), but it is never money:
 * bank / cash / income figures do not include it.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAudit, type AuditActor } from "@/lib/settlements/audit";
import { STATEMENT_EFACTURA_STATUSES } from "./autoMatch";
import { reopenUncoveredFiscalInvoices } from "./paidStatus";

type Db = typeof prisma | Prisma.TransactionClient;

const ZERO = new Prisma.Decimal(0);

/** Never write off more than this many lei on one invoice… */
export const WRITE_OFF_MAX_LEI = new Prisma.Decimal(500);
/** …nor more than this share of the invoice total (whichever is smaller). */
export const WRITE_OFF_MAX_SHARE = new Prisma.Decimal("0.5");
/** Longest reason kept. */
export const WRITE_OFF_REASON_MAX = 300;

/** Largest remainder that may be written off on an invoice of `total`. */
export function writeOffLimit(total: Prisma.Decimal): Prisma.Decimal {
  const share = total.times(WRITE_OFF_MAX_SHARE).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
  return Prisma.Decimal.min(WRITE_OFF_MAX_LEI, share);
}

export type WriteOffError =
  | "not_found"
  | "not_receivable"
  | "no_total"
  | "receipt_settled"
  | "already_written_off"
  | "nothing_open"
  | "over_limit"
  | "reason_required"
  | "not_written_off";

export interface WriteOffInvoiceState {
  totalAmount: Prisma.Decimal | null;
  receiptSettledAt: Date | null;
  writtenOffAmount: Prisma.Decimal | null;
  eFacturaStatus: number;
}

/**
 * Pure check: what may be written off on this invoice, given what its
 * allocations (money + bank fees) already cover.
 */
export function planWriteOff(
  inv: WriteOffInvoiceState,
  allocated: Prisma.Decimal,
):
  | { ok: true; amount: Prisma.Decimal; limit: Prisma.Decimal }
  | { ok: false; error: WriteOffError; remainder?: Prisma.Decimal; limit?: Prisma.Decimal } {
  if (!(STATEMENT_EFACTURA_STATUSES as readonly number[]).includes(inv.eFacturaStatus)) {
    return { ok: false, error: "not_receivable" };
  }
  if (inv.totalAmount == null || inv.totalAmount.lessThanOrEqualTo(ZERO)) {
    return { ok: false, error: "no_total" };
  }
  if (inv.receiptSettledAt) return { ok: false, error: "receipt_settled" };
  if (inv.writtenOffAmount != null) return { ok: false, error: "already_written_off" };
  const remainder = inv.totalAmount.minus(allocated).toDecimalPlaces(2);
  if (remainder.lessThanOrEqualTo(ZERO)) return { ok: false, error: "nothing_open" };
  const limit = writeOffLimit(inv.totalAmount);
  if (remainder.greaterThan(limit)) return { ok: false, error: "over_limit", remainder, limit };
  return { ok: true, amount: remainder, limit };
}

/** Money + written-off bank fees on the invoice (what paidStatus counts). */
async function allocatedOn(db: Db, fiscalInvoiceId: string): Promise<Prisma.Decimal> {
  const sums = await db.paymentAllocation.aggregate({
    where: { fiscalInvoiceId },
    _sum: { amount: true, feeWriteOff: true },
  });
  return (sums._sum.amount ?? ZERO).plus(sums._sum.feeWriteOff ?? ZERO);
}

const SELECT = {
  id: true,
  seria: true,
  number: true,
  buyerIdno: true,
  buyerName: true,
  totalAmount: true,
  paidAt: true,
  receiptSettledAt: true,
  eFacturaStatus: true,
  writtenOffAmount: true,
  writtenOffAt: true,
  writtenOffReason: true,
} as const;

export type WriteOffResult =
  | {
      ok: true;
      invoiceId: string;
      document: string;
      amount: string;
      writtenOffAt: string | null;
      reason: string | null;
      /** Undo only: the invoice is open again (paidAt cleared). */
      reopened?: boolean;
    }
  | { ok: false; error: WriteOffError; remainder?: string; limit?: string };

/**
 * Writes off the current open remainder of one invoice and marks it paid.
 * Run inside a transaction; the journal entry is written with the same `db`.
 */
export async function writeOffRemainder(
  db: Db,
  params: { fiscalInvoiceId: string; reason: string; userId: string | null; actor: AuditActor | null; now?: Date },
): Promise<WriteOffResult> {
  const reason = params.reason.trim().slice(0, WRITE_OFF_REASON_MAX);
  if (!reason) return { ok: false, error: "reason_required" };
  const inv = await db.fiscalInvoice.findUnique({ where: { id: params.fiscalInvoiceId }, select: SELECT });
  if (!inv) return { ok: false, error: "not_found" };

  const plan = planWriteOff(inv, await allocatedOn(db, inv.id));
  if (!plan.ok) {
    return {
      ok: false,
      error: plan.error,
      ...(plan.remainder ? { remainder: plan.remainder.toFixed(2) } : {}),
      ...(plan.limit ? { limit: plan.limit.toFixed(2) } : {}),
    };
  }

  const now = params.now ?? new Date();
  await db.fiscalInvoice.update({
    where: { id: inv.id },
    data: {
      writtenOffAmount: plan.amount,
      writtenOffAt: now,
      writtenOffReason: reason,
      writtenOffById: params.userId,
      // Closed now: auto-match / debts stop treating it as open.
      ...(inv.paidAt ? {} : { paidAt: now }),
    },
  });
  const document = `${inv.seria}${inv.number}`;
  await writeAudit(
    params.actor,
    {
      action: "invoice_write_off",
      entityType: "fiscal_invoice",
      entityId: inv.id,
      counterpartyIdno: inv.buyerIdno,
      amount: plan.amount,
      details: {
        document,
        reason,
        total: inv.totalAmount?.toFixed(2) ?? null,
        buyer: inv.buyerName,
      },
    },
    db,
  );
  return { ok: true, invoiceId: inv.id, document, amount: plan.amount.toFixed(2), writtenOffAt: now.toISOString(), reason };
}

/**
 * Takes a write-off back: the remainder is open again and the paid state is
 * recomputed the normal way (reopened unless money / a receipt covers it).
 */
export async function undoWriteOff(
  db: Db,
  params: { fiscalInvoiceId: string; actor: AuditActor | null },
): Promise<WriteOffResult> {
  const inv = await db.fiscalInvoice.findUnique({ where: { id: params.fiscalInvoiceId }, select: SELECT });
  if (!inv) return { ok: false, error: "not_found" };
  if (inv.writtenOffAmount == null) return { ok: false, error: "not_written_off" };

  await db.fiscalInvoice.update({
    where: { id: inv.id },
    data: { writtenOffAmount: null, writtenOffAt: null, writtenOffReason: null, writtenOffById: null },
  });
  const reopened = await reopenUncoveredFiscalInvoices(db, [inv.id]);
  const document = `${inv.seria}${inv.number}`;
  await writeAudit(
    params.actor,
    {
      action: "invoice_write_off_undo",
      entityType: "fiscal_invoice",
      entityId: inv.id,
      counterpartyIdno: inv.buyerIdno,
      amount: inv.writtenOffAmount,
      details: { document, reason: inv.writtenOffReason, buyer: inv.buyerName },
    },
    db,
  );
  return {
    ok: true,
    invoiceId: inv.id,
    document,
    amount: inv.writtenOffAmount.toFixed(2),
    writtenOffAt: inv.writtenOffAt?.toISOString() ?? null,
    reason: inv.writtenOffReason,
    reopened: reopened.length > 0,
  };
}
