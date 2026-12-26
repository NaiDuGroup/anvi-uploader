import { NextRequest, NextResponse } from "next/server";
import { requireBookkeepingReader, requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf } from "@/lib/settlements/audit";
import { createSupplierPayments, listSupplierPaymentOrders } from "@/lib/bookkeeping/supplierPaymentsLoad";
import { parseChoices, parseInvoiceIds, parsePayAgain, paymentErrorResponse } from "@/lib/bookkeeping/supplierPaymentsHttp";

export const runtime = "nodejs";
/** Orders are posted one by one, each up to 45 s when the bank is slow. */
export const maxDuration = 300;

/** «Платёжки»: payment orders created in maib, newest first. Super admin + accountant (read). */
export async function GET(request: NextRequest) {
  const g = await requireBookkeepingReader();
  if ("response" in g) return g.response;
  try {
    const active = request.nextUrl.searchParams.get("active") === "1";
    return NextResponse.json(await listSupplierPaymentOrders({ active }));
  } catch (error) {
    return paymentErrorResponse(error, "GET /api/admin/bookkeeping/supplier-payments");
  }
}

/**
 * «Создать» in «Создать платёжки в maib»: `{ submitId, invoiceIds, choices, payAgain? }`.
 * `payAgain`: invoices «похоже, уже оплачена» the person chose to pay anyway (others block).
 * Super admin only. Amounts / IBANs / BICs are recomputed on the server; the
 * same submitId twice creates nothing new.
 */
export async function POST(request: NextRequest) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const submitId = typeof body?.submitId === "string" ? body.submitId : "";
  const invoiceIds = parseInvoiceIds(body?.invoiceIds);
  if (!submitId || !invoiceIds) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    const result = await createSupplierPayments({
      submitId,
      invoiceIds,
      choices: parseChoices(body?.choices),
      payAgain: parsePayAgain(body?.payAgain),
      actor: actorOf(g.user),
    });
    return NextResponse.json(result);
  } catch (error) {
    return paymentErrorResponse(error, "POST /api/admin/bookkeeping/supplier-payments");
  }
}
