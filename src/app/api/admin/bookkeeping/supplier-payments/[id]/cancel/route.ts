import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf } from "@/lib/settlements/audit";
import { cancelSupplierPaymentLocally } from "@/lib/bookkeeping/supplierPaymentsLoad";
import { paymentErrorResponse } from "@/lib/bookkeeping/supplierPaymentsHttp";

export const runtime = "nodejs";

/** «Отметить отменённой»: local only, no bank call (unknown / never-sent orders). Super admin only. */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const { id } = await params;
  try {
    await cancelSupplierPaymentLocally(id, actorOf(g.user));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return paymentErrorResponse(error, "POST /api/admin/bookkeeping/supplier-payments/[id]/cancel");
  }
}
