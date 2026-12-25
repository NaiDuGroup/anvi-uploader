import { NextRequest, NextResponse } from "next/server";
import { isDayKey } from "@/lib/shop/report/period";
import { requireSuperAdmin } from "@/lib/settlements/guard";
import { actorOf } from "@/lib/settlements/audit";
import { setStockStartDate } from "@/lib/purchasing/supplierRulesApply";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * «До начала учёта склада»: `{ day: "YYYY-MM-DD" | null, dryRun? }`. Open purchase
 * lines of invoices issued before the day are set aside (restorable: a later or
 * cleared date puts them back). Super admin only.
 */
export async function POST(request: NextRequest) {
  const g = await requireSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  const day = body.day === null ? null : isDayKey(body.day) && body.day >= "2000-01-01" && body.day <= "2100-12-31" ? body.day : undefined;
  if (day === undefined) return NextResponse.json({ error: "invalid_date" }, { status: 400 });
  try {
    return NextResponse.json(await setStockStartDate({ day, actor: actorOf(g.user), dryRun: body.dryRun === true }));
  } catch (error) {
    console.error("POST /api/admin/bookkeeping/stock-start:", error);
    return NextResponse.json({ error: "Failed" }, { status: 500 });
  }
}
