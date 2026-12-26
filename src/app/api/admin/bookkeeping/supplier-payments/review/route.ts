import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { buildPaymentReview } from "@/lib/bookkeeping/supplierPaymentsLoad";
import { parseChoices, parseInvoiceIds, parsePayAgain, paymentErrorResponse } from "@/lib/bookkeeping/supplierPaymentsHttp";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Review rows for «Создать платёжки в maib» (`{ invoiceIds, choices?, payAgain? }`); writes nothing. Super admin only. */
export async function POST(request: NextRequest) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const invoiceIds = parseInvoiceIds(body?.invoiceIds);
  if (!invoiceIds) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    return NextResponse.json(await buildPaymentReview(invoiceIds, parseChoices(body?.choices), {}, parsePayAgain(body?.payAgain)));
  } catch (error) {
    return paymentErrorResponse(error, "POST /api/admin/bookkeeping/supplier-payments/review");
  }
}
