import { chisinauDayStart } from "@/lib/chisinauDay";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canViewBookkeeping } from "@/lib/roles";
import {
  computeSuggestions,
  loadOpenReceivableIdnos,
} from "@/lib/reconciliation/autoMatch";
import {
  BANK_TRANSACTION_INCLUDE,
  toSerializableBankTransaction,
} from "@/lib/reconciliation/serialize";
import { loadOperationalIdnos } from "@/lib/reconciliation/operational";
import { QUEUE_STATUSES } from "@/lib/reconciliation/queueWhere";

export const runtime = "nodejs";

/**
 * Returns unresolved incoming (CREDIT) transactions with on-the-fly match
 * suggestions for the review UI. Optionally scoped to one statement.
 */
export async function GET(request: NextRequest) {
  const user = await getBookkeepingSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canViewBookkeeping(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const statementId = searchParams.get("statementId")?.trim() || undefined;
    const includeMatched = searchParams.get("includeMatched") === "true";
    // Set when drilling in from a creditor row to that payer's own credits.
    const payerIdno = searchParams.get("idno")?.trim() || undefined;
    // «Сегодня»: current queue (since the accounting start) / old one (before it).
    const since = chisinauDayStart(searchParams.get("since"));
    const before = chisinauDayStart(searchParams.get("before"));

    const page = Math.max(1, Number(searchParams.get("page")) || 1);
    const pageSize = Math.min(
      200,
      Math.max(1, Number(searchParams.get("pageSize")) || 50),
    );

    const operationalIdnos = [...(await loadOperationalIdnos())];

    const where = {
      direction: "CREDIT",
      ...(statementId ? { statementId } : {}),
      ...(since || before
        ? { bookingDate: { ...(since ? { gte: since } : {}), ...(before ? { lt: before } : {}) } }
        : {}),
      // A payer filter shows every status: drilling in from a creditor row
      // must never land on an empty list because the credit was ignored.
      ...(includeMatched || payerIdno
        ? {}
        : { matchStatus: { in: [...QUEUE_STATUSES] } }),
      // The filter also overrides the operational exclusion: the accountant
      // asked for this counterparty by name.
      ...(payerIdno
        ? { counterpartyIdno: payerIdno }
        : operationalIdnos.length > 0
          ? {
              OR: [
                { counterpartyIdno: null },
                { counterpartyIdno: { notIn: operationalIdnos } },
              ],
            }
          : {}),
    } as const;

    const total = await prisma.bankTransaction.count({ where });

    const transactions = await prisma.bankTransaction.findMany({
      where,
      include: BANK_TRANSACTION_INCLUDE,
      orderBy: [{ bookingDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    const openReceivableIdnos = await loadOpenReceivableIdnos(
      transactions
        .map((tx) => tx.counterpartyIdno)
        .filter((v): v is string => !!v),
    );

    // Suggestions are computed only for the current page to keep the query cheap.
    const rows = await Promise.all(
      transactions.map(async (tx) => ({
        transaction: toSerializableBankTransaction(tx),
        hasOpenReceivables: !!(
          tx.counterpartyIdno && openReceivableIdnos.has(tx.counterpartyIdno)
        ),
        suggestions:
          tx.matchStatus === "MATCHED"
            ? []
            : await computeSuggestions(prisma, {
                id: tx.id,
                direction: tx.direction,
                amount: tx.amount,
                counterpartyIdno: tx.counterpartyIdno,
                counterpartyName: tx.counterpartyName,
                purpose: tx.purpose,
                bookingDate: tx.bookingDate,
              }),
      })),
    );

    return NextResponse.json({
      rows,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (error) {
    console.error("GET /api/admin/reconciliation/queue:", error);
    return NextResponse.json(
      { error: "Failed to build reconciliation queue" },
      { status: 500 },
    );
  }
}
