import { NextRequest, NextResponse } from "next/server";
import { requireStockManager, stockRoute } from "@/lib/stock/unified/apiRoute";
import { shopListingSchema } from "@/lib/storefront/shopListing";
import { loadShopListingEditor, saveShopListing } from "@/lib/storefront/shopListingAdmin";

type Ctx = { params: Promise<{ id: string }> };

/** GET: the «На сайте» section of the item card (state, checklist facts, products it may join). */
export async function GET(_request: NextRequest, { params }: Ctx) {
  return stockRoute("GET /api/admin/stock/items/[id]/shop-listing", async () => {
    await requireStockManager();
    const { id } = await params;
    return NextResponse.json(await loadShopListingEditor(id));
  });
}

/** PUT: show / hide the item on anvi.md and its shop texts; the server runs the whole checklist. */
export async function PUT(request: NextRequest, { params }: Ctx) {
  return stockRoute("PUT /api/admin/stock/items/[id]/shop-listing", async () => {
    await requireStockManager();
    const { id } = await params;
    await saveShopListing(id, shopListingSchema.parse(await request.json()));
    return NextResponse.json(await loadShopListingEditor(id));
  });
}
