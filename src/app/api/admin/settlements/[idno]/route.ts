import { NextResponse } from "next/server";
import { getBookkeepingSessionUser } from "@/lib/auth";
import { canViewBookkeeping } from "@/lib/roles";
import { parseIdno } from "@/lib/settlements/guard";
import { loadSettlementLedger } from "@/lib/settlements/load";
import { parseSettlementPeriod } from "@/lib/settlements/period";

export const runtime = "nodejs";

/**
 * One counterparty's documents and payments on both sides, running balance.
 * `?from=&to=` (YYYY-MM-DD, Chișinău days) cut it to a period with opening / closing.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ idno: string }> },
) {
  const user = await getBookkeepingSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canViewBookkeeping(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const idno = parseIdno((await params).idno);
  if (!idno) {
    return NextResponse.json({ error: "invalid_idno" }, { status: 400 });
  }
  try {
    const url = new URL(request.url);
    const period = parseSettlementPeriod(url.searchParams.get("from"), url.searchParams.get("to"));
    const ledger = await loadSettlementLedger(idno, period);
    return NextResponse.json(ledger);
  } catch (error) {
    console.error("GET /api/admin/settlements/[idno]:", error);
    return NextResponse.json({ error: "Failed to load ledger" }, { status: 500 });
  }
}
