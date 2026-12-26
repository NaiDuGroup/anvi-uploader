/**
 * «Журнал» entry for «Игнорировать» / «вернуть из игнорирования» on a bank payment.
 * Pure (no Prisma): the route writes it with `writeAudit`.
 */
import type { AuditEntry } from "@/lib/settlements/audit";

export interface IgnoredPayment {
  id: string;
  matchStatus: string;
  bookingDate: Date;
  amount: { toString(): string } | number;
  direction: string;
  counterpartyName: string | null;
  counterpartyIdno: string | null;
  documentNumber: string | null;
}

export function ignoreAuditEntry(tx: IgnoredPayment, ignore: boolean, note?: string | null): AuditEntry {
  const amount = Number(tx.amount.toString());
  return {
    action: ignore ? "payment_ignored" : "payment_unignored",
    entityType: "bank_transaction",
    entityId: tx.id,
    counterpartyIdno: tx.counterpartyIdno,
    amount: Number.isFinite(amount) ? amount : null,
    details: {
      date: tx.bookingDate.toISOString().slice(0, 10),
      payer: tx.counterpartyName?.trim() || null,
      direction: tx.direction,
      paymentDocument: tx.documentNumber?.trim() || null,
      previousStatus: tx.matchStatus,
      note: note?.trim() || null,
    },
  };
}
