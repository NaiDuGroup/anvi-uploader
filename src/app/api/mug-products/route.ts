import { NextResponse } from "next/server";
import { publicProductMedia } from "@/lib/stock/unified/publicMedia";
import { prisma } from "@/lib/prisma";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import { listActiveMugVariants, mugVariantFields } from "@/lib/mug/mugVariant";
import { getMaybeCustomerUser } from "@/lib/auth";
import { pickProductPrice } from "@/lib/pricing";
import { mugViewerPriceTiers } from "@/lib/mug/mugUnitPrice";

/**
 * Active mug SKUs for public mug flow + studio order creation.
 *
 * Session-aware: when the request carries a valid customer cookie and the
 * linked StudioCustomer has `isDealer = true`, each product carries the
 * dealer price as `displayPrice`. Anonymous + non-dealer customers always see
 * the retail price. We never expose `dealerPrice` to non-dealers, even as a
 * sibling field.
 */
export async function GET() {
  try {
    const customer = await getMaybeCustomerUser();
    const isDealer = customer?.studioCustomer?.isDealer === true;

    // Active mugs of the unified «Кружки» category; `id` = variant id.
    const rows = await listActiveMugVariants(prisma);

    const items = rows.map((v) => {
      const r = mugVariantFields(v);
      const { displayPrice, priceTier } = pickProductPrice(
        { sellPrice: r.sellPrice, dealerPrice: r.dealerPrice },
        isDealer,
      );
      return {
        id: r.id,
        sku: r.sku,
        nameRo: r.nameRo,
        nameRu: r.nameRu,
        nameEn: r.nameEn,
        imagePublicUrl: publicAssetUrlFromStorageKey(r.imageUrl),
        ...publicProductMedia(v.item),
        bodyColorHex: r.bodyColorHex,
        handleColorHex: r.handleColorHex,
        innerColorHex: r.innerColorHex,
        rimColorHex: r.rimColorHex,
        printWidthCm: r.printWidthCm,
        printHeightCm: r.printHeightCm,
        printDpi: r.printDpi,
        has3dPreview: r.has3dPreview,
        finish: r.finish,
        gradientColorHex: r.gradientColorHex,
        gradientHeightPct: r.gradientHeightPct,
        bodyHeightCm: r.bodyHeightCm,
        topDiameterCm: r.topDiameterCm,
        bottomDiameterCm: r.bottomDiameterCm,
        handleStyle: r.handleStyle,
        corkBaseHeightCm: r.corkBaseHeightCm,
        baseRoundCm: r.baseRoundCm,
        hasLid: r.hasLid,
        /** Tier-correct price for the current viewer (retail or dealer). */
        displayPrice,
        priceTier,
        /**
         * Run-size prices as this viewer pays them (dealer steps capped by the
         * dealer price); [] for a mug with one price.
         */
        priceTiers: mugViewerPriceTiers(
          { sellPrice: r.sellPrice, dealerPrice: r.dealerPrice, priceTiers: r.priceTiers },
          isDealer ? "dealer" : "retail",
        ),
        /**
         * Back-compat: existing public flows read `sellPrice`. We mirror
         * `displayPrice` here so they don't have to be migrated in the same
         * change. Dealer viewers therefore see dealer prices via `sellPrice`
         * too — that is intentional, since `sellPrice` was always the
         * "price shown to this user" semantically.
         */
        sellPrice: displayPrice,
      };
    });

    return NextResponse.json({ items, viewerTier: isDealer ? "dealer" : "retail" });
  } catch (e) {
    console.error("GET /api/mug-products:", e);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
