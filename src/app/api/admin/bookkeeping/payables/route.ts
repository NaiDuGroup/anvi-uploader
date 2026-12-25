import { NextResponse } from "next/server";
import { requireBookkeepingReader } from "@/lib/settlements/guard";
import { loadPayables } from "@/lib/bookkeeping/payablesLoad";

export const runtime = "nodejs";
export const maxDuration = 60;

/** «Поставщики → К оплате»: whom we owe, the invoices behind it, pending payment links. Super admin + accountant read. */
export async function GET() {
  const g = await requireBookkeepingReader();
  if ("response" in g) return g.response;
  try {
    return NextResponse.json(await loadPayables());
  } catch (error) {
    console.error("GET /api/admin/bookkeeping/payables:", error);
    return NextResponse.json({ error: "Failed to load" }, { status: 500 });
  }
}
