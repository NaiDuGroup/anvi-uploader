import { NextResponse } from "next/server";
import { requireBookkeepingReader } from "@/lib/settlements/guard";
import { loadPurchaseReview } from "@/lib/purchasing/supplierRulesApply";

export const runtime = "nodejs";
export const maxDuration = 60;

/** «Разбор по поставщикам»: one row per supplier with open purchase invoices + all rules. Super admin + accountant read. */
export async function GET() {
  const g = await requireBookkeepingReader();
  if ("response" in g) return g.response;
  try {
    return NextResponse.json(await loadPurchaseReview());
  } catch (error) {
    console.error("GET /api/admin/bookkeeping/purchase-review:", error);
    return NextResponse.json({ error: "Failed to load" }, { status: 500 });
  }
}
