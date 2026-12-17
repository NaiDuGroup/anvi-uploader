import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { fetchOrderOverview } from "@/lib/workshopBoard/fetchOrderOverview";
import { canViewOrderInInboxSummary } from "@/lib/workshopBoard/orderOverviewAccess";

/**
 * «Входящие» → «О заказе»: the order's header and lines next to its discussion.
 * Same loader as the board's «Весь заказ» panel (scope `inbox`: any staff
 * role, any order, no history). Prices / payment only for roles that see money
 * (`canSeeOrderMoney`) — never for the workshop.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canViewOrderInInboxSummary(user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  try {
    const overview = await fetchOrderOverview(id, user, { scope: "inbox" });
    if (!overview) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    // The card has no history: keep the answer small.
    return NextResponse.json({ ...overview, history: [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("inbox order summary failed:", error);
    return NextResponse.json({ error: "Failed to load order" }, { status: 500 });
  }
}
