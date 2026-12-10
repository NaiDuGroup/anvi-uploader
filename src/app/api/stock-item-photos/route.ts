import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/**
 * Photos of a stock item for the big view of an order line's item plate
 * (orders list, workshop board, «Весь заказ»): storage keys of the main photo
 * then the gallery. Any staff session (workshop included) — photos only, never
 * prices or costs. `sku` is the item SKU frozen in the line snapshot; a
 * variant SKU is accepted too.
 */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sku: string = request.nextUrl.searchParams.get("sku")?.trim() ?? "";
  if (!sku || sku.length > 120) {
    return NextResponse.json({ error: "sku_required" }, { status: 400 });
  }

  try {
    const select = { imageUrl: true, galleryImages: true } as const;
    const item =
      (await prisma.stockItem.findUnique({ where: { sku }, select })) ??
      (await prisma.stockVariant.findUnique({ where: { sku }, select: { item: { select } } }))?.item ??
      null;
    // Storage keys, not URLs: the client resolves them with the same helper as
    // the snapshot photo, so the main photo is not listed twice.
    const images: string[] = item
      ? [...new Set([item.imageUrl, ...item.galleryImages])].filter((k): k is string => !!k)
      : [];
    return NextResponse.json({ images }, { headers: { "Cache-Control": "private, max-age=300" } });
  } catch (error) {
    console.error("stock item photos failed:", error);
    return NextResponse.json({ error: "Failed to load photos" }, { status: 500 });
  }
}
