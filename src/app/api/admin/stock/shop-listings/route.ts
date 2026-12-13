import { NextRequest, NextResponse } from "next/server";
import { requireStockManager, stockRoute } from "@/lib/stock/unified/apiRoute";
import { loadCategoryShopStates } from "@/lib/storefront/shopListingAdmin";

/** GET `?category=<code>`: which items of a stock category are on anvi.md (badges and filter of the lists). */
export async function GET(request: NextRequest) {
  return stockRoute("GET /api/admin/stock/shop-listings", async () => {
    await requireStockManager();
    const code: string = request.nextUrl.searchParams.get("category")?.trim() ?? "";
    return NextResponse.json({ items: code ? await loadCategoryShopStates(code) : [] });
  });
}
