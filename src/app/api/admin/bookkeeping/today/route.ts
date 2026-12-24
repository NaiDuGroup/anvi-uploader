import { NextResponse } from "next/server";
import { requireBookkeepingReader } from "@/lib/settlements/guard";
import { loadToday } from "@/lib/bookkeeping/debtBookLoad";

export const runtime = "nodejs";
export const maxDuration = 60;

/** «Сегодня»: the morning task list (one settlements load per request). Super admin + accountant read. */
export async function GET() {
  const g = await requireBookkeepingReader();
  if ("response" in g) return g.response;
  try {
    return NextResponse.json(await loadToday());
  } catch (error) {
    console.error("GET /api/admin/bookkeeping/today:", error);
    return NextResponse.json({ error: "Failed to build today" }, { status: 500 });
  }
}
