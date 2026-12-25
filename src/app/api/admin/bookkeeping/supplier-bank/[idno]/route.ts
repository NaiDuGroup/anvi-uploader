import { NextRequest, NextResponse } from "next/server";
import { parseIdno, requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf } from "@/lib/settlements/audit";
import { setSupplierManualBic } from "@/lib/bookkeeping/supplierPaymentsLoad";
import { paymentErrorResponse } from "@/lib/bookkeeping/supplierPaymentsHttp";

export const runtime = "nodejs";

/** BIC typed by hand for a supplier's bank account: `{ bic: string | null }`. Super admin only. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ idno: string }> }) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const idno = parseIdno((await params).idno);
  if (!idno) return NextResponse.json({ error: "invalid_idno" }, { status: 400 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const bic = body?.bic === null ? null : typeof body?.bic === "string" && body.bic.length <= 20 ? body.bic : undefined;
  if (bic === undefined) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    await setSupplierManualBic(idno, bic, actorOf(g.user));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return paymentErrorResponse(error, "PUT /api/admin/bookkeeping/supplier-bank/[idno]");
  }
}
