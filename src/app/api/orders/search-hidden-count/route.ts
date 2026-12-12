import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { fetchOrderSearchHiddenCount } from "@/lib/fetchOrderSearchHiddenCount";
import { orderListFilterParamsFromSearch } from "@/lib/orderListFilterSql";

/**
 * `{ hiddenByFilters }`: how many orders matching `search` the list filters in
 * the same query string hide (the «Ещё N заказов … скрыты фильтрами — показать»
 * hint above the admin orders list). Separate from `GET /api/orders` so the
 * list answer is not slowed down; the page asks once per search / filter change.
 */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const { searchParams } = new URL(request.url);
    const startedAt = Date.now();
    const hiddenByFilters = await fetchOrderSearchHiddenCount(user, {
      ...orderListFilterParamsFromSearch(searchParams),
      search: searchParams.get("search") ?? "",
    });
    const response = NextResponse.json({ hiddenByFilters });
    response.headers.set("Server-Timing", `searchHiddenCount;dur=${(Date.now() - startedAt).toFixed(1)}`);
    return response;
  } catch (error) {
    console.error("Failed to count orders hidden by filters:", error);
    return NextResponse.json({ error: "Failed to count orders hidden by filters" }, { status: 500 });
  }
}
