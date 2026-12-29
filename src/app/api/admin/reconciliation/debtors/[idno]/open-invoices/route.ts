import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canViewBookkeeping } from "@/lib/roles";
import { STATEMENT_EFACTURA_STATUSES } from "@/lib/reconciliation/autoMatch";
import { excludeNonDeliveryWhere } from "@/lib/reconciliation/fiscalFlags";
import { writeOffLimit } from "@/lib/reconciliation/writeOff";

export const runtime = "nodejs";

const ZERO = new Prisma.Decimal(0);

/**
 * Open (unpaid, not receipt-settled) fiscal invoices for a buyer — used by the
 * debtors "Close cash/card" modal — with what is still open on each (money and
 * a written-off remainder deducted) and the «Закрыть остаток» limit, plus the
 * buyer's closed remainders (for «Отменить»).
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ idno: string }> },
) {
  const user = await getBookkeepingSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canViewBookkeeping(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { idno: raw } = await params;
  const idno = decodeURIComponent(raw).trim();
  if (!idno) {
    return NextResponse.json({ error: "idno_required" }, { status: 400 });
  }

  try {
    const rows = await prisma.fiscalInvoice.findMany({
      where: {
        buyerIdno: idno,
        paidAt: null,
        receiptSettledAt: null,
        eFacturaStatus: { in: STATEMENT_EFACTURA_STATUSES },
        AND: [excludeNonDeliveryWhere()],
      },
      orderBy: [{ issueDate: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        seria: true,
        number: true,
        totalAmount: true,
        issueDate: true,
        currency: true,
        writtenOffAmount: true,
      },
    });

    const [sums, writtenOff] = await Promise.all([
      rows.length === 0
        ? Promise.resolve([])
        : prisma.paymentAllocation.groupBy({
            by: ["fiscalInvoiceId"],
            where: { fiscalInvoiceId: { in: rows.map((r) => r.id) } },
            _sum: { amount: true, feeWriteOff: true },
          }),
      prisma.fiscalInvoice.findMany({
        where: { buyerIdno: idno, writtenOffAmount: { not: null } },
        orderBy: [{ writtenOffAt: "desc" }],
        select: {
          id: true,
          seria: true,
          number: true,
          totalAmount: true,
          writtenOffAmount: true,
          writtenOffAt: true,
          writtenOffReason: true,
          writtenOffKind: true,
        },
      }),
    ]);
    const allocated = new Map(
      sums.map((g) => [g.fiscalInvoiceId, (g._sum.amount ?? ZERO).plus(g._sum.feeWriteOff ?? ZERO)]),
    );

    return NextResponse.json({
      invoices: rows.map((r) => {
        const paid = allocated.get(r.id) ?? ZERO;
        const open =
          r.totalAmount == null
            ? null
            : Prisma.Decimal.max(ZERO, r.totalAmount.minus(paid).minus(r.writtenOffAmount ?? ZERO));
        return {
          id: r.id,
          fullNumber: `${r.seria}${r.number}`,
          totalAmount: r.totalAmount?.toFixed(2) ?? null,
          issueDate: r.issueDate?.toISOString() ?? null,
          currency: r.currency,
          paid: paid.toFixed(2),
          open: open?.toFixed(2) ?? null,
          writeOffLimit: r.totalAmount ? writeOffLimit(r.totalAmount).toFixed(2) : null,
          writtenOffAmount: r.writtenOffAmount?.toFixed(2) ?? null,
        };
      }),
      writtenOff: writtenOff.map((w) => ({
        id: w.id,
        fullNumber: `${w.seria}${w.number}`,
        totalAmount: w.totalAmount?.toFixed(2) ?? null,
        amount: w.writtenOffAmount!.toFixed(2),
        at: w.writtenOffAt?.toISOString() ?? null,
        reason: w.writtenOffReason,
        kind: w.writtenOffKind,
      })),
    });
  } catch (error) {
    console.error(
      "GET /api/admin/reconciliation/debtors/[idno]/open-invoices:",
      error,
    );
    return NextResponse.json({ error: "Failed to list open invoices" }, { status: 500 });
  }
}
