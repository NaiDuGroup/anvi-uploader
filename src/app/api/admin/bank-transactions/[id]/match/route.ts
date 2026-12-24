import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/roles";
import { matchTransactionSchema } from "@/lib/validations";
import { applyAllocation, applyReplanForTx } from "@/lib/reconciliation/autoMatch";
import { reopenUncoveredFiscalInvoices } from "@/lib/reconciliation/paidStatus";
import { actorOf, writeAudit, type AuditEntry } from "@/lib/settlements/audit";
import {
  BANK_TRANSACTION_INCLUDE,
  toSerializableBankTransaction,
} from "@/lib/reconciliation/serialize";

export const runtime = "nodejs";

const ZERO = new Prisma.Decimal(0);

function unauthorized(user: Awaited<ReturnType<typeof getSessionUser>>) {
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isSuperAdmin(user.role))
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return null;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  const denied = unauthorized(user);
  if (denied) return denied;
  const { id } = await params;

  try {
    const body = await request.json();
    const validated = matchTransactionSchema.parse(body);

    // Re-plan confirmed by a person: free the cited invoice from AUTO
    // allocations of other payments, then give it to this payment whole.
    const replanItem = validated.allocations.find((a) => a.releaseAuto);
    if (replanItem) {
      const outcome = await prisma.$transaction((dbtx) =>
        applyReplanForTx(dbtx, id, {
          requireAuto: false,
          matchedBy: "MANUAL",
          matchedById: user!.id,
          note: validated.note ?? null,
        }),
      );
      if (outcome && outcome.invoiceId === replanItem.fiscalInvoiceId) {
        await writeAudit(actorOf(user), outcome.audit);
        const updated = await prisma.bankTransaction.findUniqueOrThrow({
          where: { id },
          include: BANK_TRANSACTION_INCLUDE,
        });
        return NextResponse.json({ transaction: toSerializableBankTransaction(updated) });
      }
      // The situation changed since the queue loaded (nothing to release):
      // fall through to a plain match of what is asked.
    }

    const tx = await prisma.bankTransaction.findUnique({
      where: { id },
      include: { allocations: true },
    });
    if (!tx) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const alreadyAllocated = tx.allocations.reduce(
      (s, a) => s.plus(a.amount),
      ZERO,
    );
    let remainingOnTx = tx.amount.minus(alreadyAllocated);

    const fiscalIds = validated.allocations.map((a) => a.fiscalInvoiceId);
    const fiscalInvoices = await prisma.fiscalInvoice.findMany({
      where: { id: { in: fiscalIds } },
      select: { id: true, totalAmount: true, seria: true, number: true, buyerIdno: true },
    });
    const fiscalMap = new Map(fiscalInvoices.map((i) => [i.id, i]));
    const allocSums = await prisma.paymentAllocation.groupBy({
      by: ["fiscalInvoiceId"],
      where: { fiscalInvoiceId: { in: fiscalIds } },
      _sum: { amount: true },
    });
    const paidMap = new Map(
      allocSums
        .filter((g) => g.fiscalInvoiceId)
        .map((g) => [g.fiscalInvoiceId as string, g._sum.amount ?? ZERO]),
    );

    const log: AuditEntry[] = [];
    await prisma.$transaction(async (dbtx) => {
      for (const a of validated.allocations) {
        const fi = fiscalMap.get(a.fiscalInvoiceId);
        if (!fi) continue;
        const fiRemaining =
          fi.totalAmount != null
            ? fi.totalAmount.minus(paidMap.get(a.fiscalInvoiceId) ?? ZERO)
            : null;
        let requested =
          a.amount != null
            ? new Prisma.Decimal(a.amount)
            : fiRemaining ?? remainingOnTx;
        // A re-plan that no longer applies must not over-fill the invoice.
        if (a.releaseAuto && fiRemaining != null) {
          requested = Prisma.Decimal.min(requested, fiRemaining);
        }
        const amount = Prisma.Decimal.min(
          requested,
          remainingOnTx.greaterThan(0) ? remainingOnTx : requested,
        );
        if (amount.lessThanOrEqualTo(0)) continue;
        await applyAllocation(dbtx, {
          bankTransactionId: id,
          fiscalInvoiceId: a.fiscalInvoiceId,
          amount: amount.toFixed(2),
          matchedBy: "MANUAL",
          matchedById: user!.id,
          note: validated.note ?? null,
          feeTolerant: a.feeTolerant === true,
        });
        remainingOnTx = remainingOnTx.minus(amount);
        log.push({
          action: "match",
          entityType: "bank_transaction",
          entityId: id,
          counterpartyIdno: fi.buyerIdno ?? tx.counterpartyIdno,
          amount: amount.toFixed(2),
          details: {
            fiscalInvoiceId: fi.id,
            document: `${fi.seria}${fi.number}`,
            paymentDocument: tx.documentNumber,
            note: validated.note ?? null,
            ...(a.feeTolerant ? { feeTolerant: true } : {}),
          },
        });
      }
    });
    await writeAudit(actorOf(user), log);

    const updated = await prisma.bankTransaction.findUniqueOrThrow({
      where: { id },
      include: BANK_TRANSACTION_INCLUDE,
    });
    return NextResponse.json({
      transaction: toSerializableBankTransaction(updated),
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", details: error.flatten() },
        { status: 400 },
      );
    }
    console.error("POST /api/admin/bank-transactions/[id]/match:", error);
    return NextResponse.json({ error: "Match failed" }, { status: 500 });
  }
}

/** Clears all allocations for a transaction and reverts affected receivables. */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  const denied = unauthorized(user);
  if (denied) return denied;
  const { id } = await params;

  try {
    const allocations = await prisma.paymentAllocation.findMany({
      where: { bankTransactionId: id },
      select: {
        fiscalInvoiceId: true,
        amount: true,
        fiscalInvoice: { select: { seria: true, number: true, buyerIdno: true } },
        bankTransaction: { select: { counterpartyIdno: true, documentNumber: true } },
      },
    });
    const fiscalIds = [
      ...new Set(allocations.map((a) => a.fiscalInvoiceId).filter((v): v is string => !!v)),
    ];

    await prisma.$transaction(async (dbtx) => {
      await dbtx.paymentAllocation.deleteMany({ where: { bankTransactionId: id } });

      // Revert fiscal invoices no longer fully covered.
      await reopenUncoveredFiscalInvoices(dbtx, fiscalIds);

      await dbtx.bankTransaction.update({
        where: { id },
        data: { matchStatus: "UNMATCHED" },
      });
    });
    if (allocations.length > 0) {
      const first = allocations[0]!;
      await writeAudit(actorOf(user), {
        action: "unmatch",
        entityType: "bank_transaction",
        entityId: id,
        counterpartyIdno: first.fiscalInvoice?.buyerIdno ?? first.bankTransaction.counterpartyIdno,
        amount: allocations.reduce((s, a) => s.plus(a.amount), ZERO).toFixed(2),
        details: {
          documents: allocations.map((a) => (a.fiscalInvoice ? `${a.fiscalInvoice.seria}${a.fiscalInvoice.number}` : "—")),
          paymentDocument: first.bankTransaction.documentNumber,
        },
      });
    }

    const updated = await prisma.bankTransaction.findUniqueOrThrow({
      where: { id },
      include: BANK_TRANSACTION_INCLUDE,
    });
    return NextResponse.json({
      transaction: toSerializableBankTransaction(updated),
    });
  } catch (error) {
    console.error("DELETE /api/admin/bank-transactions/[id]/match:", error);
    return NextResponse.json({ error: "Unmatch failed" }, { status: 500 });
  }
}
