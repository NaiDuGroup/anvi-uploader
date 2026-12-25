import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf } from "@/lib/settlements/audit";
import { refreshSupplierPaymentStates } from "@/lib/bookkeeping/supplierPaymentsLoad";
import { paymentErrorResponse } from "@/lib/bookkeeping/supplierPaymentsHttp";

export const runtime = "nodejs";
export const maxDuration = 120;

/** «Проверить статус»: `{ ids?: string[] }` (none = every open order of the last 35 days). Super admin only. */
export async function POST(request: NextRequest) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const raw = body?.ids;
  let ids: string[] | undefined;
  if (raw !== undefined) {
    if (!Array.isArray(raw)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
    ids = [...new Set(raw.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64))].slice(0, 500);
    if (ids.length === 0) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  try {
    return NextResponse.json(await refreshSupplierPaymentStates({ ids, actor: actorOf(g.user) }));
  } catch (error) {
    return paymentErrorResponse(error, "POST /api/admin/bookkeeping/supplier-payments/refresh");
  }
}
