import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getBookkeepingSessionUser, getSessionUser } from "@/lib/auth";
import { canViewBookkeeping, isSuperAdmin } from "@/lib/roles";
import {
  BANK_STATEMENT_INCLUDE,
  BANK_TRANSACTION_INCLUDE,
  toSerializableBankStatement,
  toSerializableBankTransaction,
} from "@/lib/reconciliation/serialize";
import { reopenUncoveredFiscalInvoices } from "@/lib/reconciliation/paidStatus";
import { actorOf, writeAudit } from "@/lib/settlements/audit";

export const runtime = "nodejs";

/** GET (read-only): super admin + accountant. */
function requireReader(user: Awaited<ReturnType<typeof getBookkeepingSessionUser>>) {
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canViewBookkeeping(user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return null;
}

function requireStaff(user: Awaited<ReturnType<typeof getSessionUser>>) {
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isSuperAdmin(user.role)) {
    return NextResponse.json(
      { error: "Forbidden: studio admin only" },
      { status: 403 },
    );
  }
  return null;
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getBookkeepingSessionUser();
  const denied = requireReader(user);
  if (denied) return denied;

  const { id } = await params;
  try {
    const statement = await prisma.bankStatement.findUnique({
      where: { id },
      include: BANK_STATEMENT_INCLUDE,
    });
    if (!statement) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const transactions = await prisma.bankTransaction.findMany({
      where: { statementId: id },
      include: BANK_TRANSACTION_INCLUDE,
      orderBy: [{ bookingDate: "asc" }, { createdAt: "asc" }],
    });
    return NextResponse.json({
      statement: toSerializableBankStatement(statement),
      transactions: transactions.map(toSerializableBankTransaction),
    });
  } catch (error) {
    console.error("GET /api/admin/bank-statements/[id]:", error);
    return NextResponse.json(
      { error: "Failed to load statement" },
      { status: 500 },
    );
  }
}

/**
 * Deletes a statement with its transactions (their bank and supplier
 * allocations cascade). In the same DB transaction every fiscal invoice those
 * allocations touched gets its paid status recomputed: it is reopened unless
 * still covered by other payments or settled by a fiscal receipt. One entry
 * goes to «Журнал».
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  const denied = requireStaff(user);
  if (denied) return denied;

  const { id } = await params;
  try {
    const result = await prisma.$transaction(
      async (dbtx) => {
        const statement = await dbtx.bankStatement.findUnique({
          where: { id },
          select: {
            id: true,
            fileName: true,
            accountIban: true,
            currency: true,
            periodFrom: true,
            periodTo: true,
            _count: { select: { transactions: true } },
          },
        });
        if (!statement) return null;

        const allocations = await dbtx.paymentAllocation.findMany({
          where: { bankTransaction: { statementId: id } },
          select: { fiscalInvoiceId: true, amount: true },
        });
        const supplierLinks = await dbtx.supplierPaymentAllocation.count({
          where: { bankTransaction: { statementId: id } },
        });

        // Transactions cascade-delete; their allocations cascade in turn.
        await dbtx.bankStatement.delete({ where: { id } });

        const reopened = await reopenUncoveredFiscalInvoices(
          dbtx,
          allocations.map((a) => a.fiscalInvoiceId),
        );
        return { statement, allocations, supplierLinks, reopened };
      },
      { timeout: 60_000 },
    );
    if (!result) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const { statement, allocations, supplierLinks, reopened } = result;
    const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
    const fiscalAllocations = allocations.filter((a) => a.fiscalInvoiceId);
    await writeAudit(actorOf(user), {
      action: "statement_deleted",
      entityType: "bank_statement",
      entityId: statement.id,
      counterpartyIdno: null,
      amount: fiscalAllocations
        .reduce((s, a) => s.plus(a.amount), new Prisma.Decimal(0))
        .toFixed(2),
      details: {
        fileName: statement.fileName,
        accountIban: statement.accountIban,
        currency: statement.currency,
        periodFrom: day(statement.periodFrom),
        periodTo: day(statement.periodTo),
        transactions: statement._count.transactions,
        allocations: fiscalAllocations.length,
        supplierLinks,
        reopened: reopened.map((r) => `${r.seria}${r.number}`),
        reopenedInvoices: reopened,
      },
    });

    return NextResponse.json({
      ok: true,
      transactions: statement._count.transactions,
      reopened: reopened.map((r) => ({ id: r.id, document: `${r.seria}${r.number}` })),
    });
  } catch (error) {
    console.error("DELETE /api/admin/bank-statements/[id]:", error);
    return NextResponse.json(
      { error: "Failed to delete statement" },
      { status: 500 },
    );
  }
}
