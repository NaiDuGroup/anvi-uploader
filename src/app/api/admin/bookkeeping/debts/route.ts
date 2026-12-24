import { NextResponse } from "next/server";
import { requireBookkeepingReader } from "@/lib/settlements/guard";
import { loadDebtBook } from "@/lib/bookkeeping/debtBookLoad";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Debt book: clients + suppliers by the settlements balance, «Деньги без фактуры». Super admin + accountant read. */
export async function GET() {
  const g = await requireBookkeepingReader();
  if ("response" in g) return g.response;
  try {
    return NextResponse.json(await loadDebtBook());
  } catch (error) {
    console.error("GET /api/admin/bookkeeping/debts:", error);
    return NextResponse.json({ error: "Failed to build the debt book" }, { status: 500 });
  }
}
