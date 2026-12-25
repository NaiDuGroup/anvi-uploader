import { NextRequest, NextResponse } from "next/server";
import { getCustomerSessionUser, getSessionUser } from "@/lib/auth";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import { prisma } from "@/lib/prisma";
import { stockItemPhotoKeys } from "@/lib/stock/stockItemPhotoKeys";
import { parseStockItemDescription } from "@/lib/stock/unified/itemDescription";

const ITEM_SELECT = { imageUrl: true, galleryImages: true, description: true } as const;

/**
 * Photos of a stock item as storage keys: the variant's own photo, the item
 * photo, then the gallery — plus the client-facing description. Used by the
 * big view of an order line's item plate (orders list, workshop board, «Весь
 * заказ») and by «Посмотреть товар» in the order wizard's item picker, which
 * dealers use from their cabinet too. Any staff or cabinet session; catalog
 * content only (the same photos and texts the shop shows), never prices or
 * costs.
 *
 * Asked by `sku` (item SKU frozen in a line snapshot, or a variant SKU), or by
 * `item` (stock item id) with an optional `variant` id.
 */
export async function GET(request: NextRequest) {
  const user = (await getSessionUser()) ?? (await getCustomerSessionUser());
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const params = request.nextUrl.searchParams;
  const sku: string = params.get("sku")?.trim() ?? "";
  const itemId: string = params.get("item")?.trim() ?? "";
  const variantId: string = params.get("variant")?.trim() ?? "";
  if ((!sku && !itemId) || sku.length > 120 || itemId.length > 64 || variantId.length > 64) {
    return NextResponse.json({ error: "sku_required" }, { status: 400 });
  }

  try {
    let variantImage: string | null = null;
    let item: { imageUrl: string | null; galleryImages: string[]; description: unknown } | null = null;
    if (itemId) {
      item = await prisma.stockItem.findUnique({ where: { id: itemId }, select: ITEM_SELECT });
      if (item && variantId) {
        const v = await prisma.stockVariant.findFirst({
          where: { id: variantId, itemId },
          select: { imageUrl: true },
        });
        variantImage = v?.imageUrl ?? null;
      }
    } else {
      item = await prisma.stockItem.findUnique({ where: { sku }, select: ITEM_SELECT });
      if (!item) {
        const v = await prisma.stockVariant.findUnique({
          where: { sku },
          select: { imageUrl: true, item: { select: ITEM_SELECT } },
        });
        variantImage = v?.imageUrl ?? null;
        item = v?.item ?? null;
      }
    }
    const images: string[] = item
      ? stockItemPhotoKeys({ variantImage, itemImage: item.imageUrl, gallery: item.galleryImages })
      : [];
    // Browser URLs resolved here, like the card / snapshot photos (the catalog
    // CDN setting is server-only), so the main photo matches and is not listed
    // twice; `images` keeps the storage keys for older callers.
    const urls: string[] = images.map((k) => publicAssetUrlFromStorageKey(k)).filter((u): u is string => !!u);
    const description = item ? parseStockItemDescription(item.description) : null;
    return NextResponse.json({ images, urls, description }, { headers: { "Cache-Control": "private, max-age=300" } });
  } catch (error) {
    console.error("stock item photos failed:", error);
    return NextResponse.json({ error: "Failed to load photos" }, { status: 500 });
  }
}
