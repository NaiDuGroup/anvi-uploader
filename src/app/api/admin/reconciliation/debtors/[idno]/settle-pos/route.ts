import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { getSessionUser } from "@/lib/auth";
import { isSuperAdmin } from "@/lib/roles";
import { settlePosSchema } from "@/lib/validations";
import { buildManualReceiptRef } from "@/lib/reconciliation/posSettle";
import { settleFiscalInvoicesPos } from "@/lib/reconciliation/posSettleDb";

export const runtime = "nodejs";

/**
 * Manually settle selected open fiscal invoices as cash/card (POS) with a
 * receipt photo. Sets receiptSettledAt / paidAt so the debtors balance drops.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ idno: string }> },
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isSuperAdmin(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { idno: raw } = await params;
  const idno = decodeURIComponent(raw).trim();
  if (!idno) {
    return NextResponse.json({ error: "idno_required" }, { status: 400 });
  }

  try {
    const body = await request.json();
    const validated = settlePosSchema.parse(body);
    const ids = [...new Set(validated.fiscalInvoiceIds)];

    const now = new Date();
    const receiptRef = buildManualReceiptRef(validated.method, now);
    const noteSuffix = validated.note?.trim()
      ? ` · ${validated.note.trim()}`
      : "";

    const result = await settleFiscalInvoicesPos({
      ids,
      buyerIdno: idno,
      method: validated.method,
      receiptRef: `${receiptRef}${noteSuffix}`,
      photoKey: validated.photoKey,
      at: now,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    const settledAmount = result.settledAmount;

    return NextResponse.json({
      settled: ids.length,
      settledAmount: settledAmount.toFixed(2),
      method: validated.method,
      photoKey: validated.photoKey,
    });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: "Validation failed", details: error.flatten() },
        { status: 400 },
      );
    }
    console.error(
      "POST /api/admin/reconciliation/debtors/[idno]/settle-pos:",
      error,
    );
    return NextResponse.json({ error: "Settle failed" }, { status: 500 });
  }
}
