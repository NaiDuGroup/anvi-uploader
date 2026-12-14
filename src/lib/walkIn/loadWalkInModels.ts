import "server-only";
import { getMaybeCustomerUser } from "@/lib/auth";
import { parseGarmentPriceTiers, type GarmentPriceTier } from "@/lib/dtf/garmentPriceTiers";
import { mugUnitPriceMdl, mugViewerPriceTiers } from "@/lib/mug/mugUnitPrice";
import { listActiveMugVariants, mugVariantFields } from "@/lib/mug/mugVariant";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import { listActiveNotebookVariants, notebookVariantFields } from "@/lib/notebook/notebookVariant";
import { listActivePenVariants, penVariantFields } from "@/lib/pen/penVariant";
import { pickProductPrice } from "@/lib/pricing";
import { prisma } from "@/lib/prisma";
import { SHOP_LANGS, type ShopLang } from "@/lib/storefront/i18n";
import { loadShopConfig } from "@/lib/storefront/shopConfigServer";
import type { ShopPriceTier, ShopProduct } from "@/lib/storefront/types";
import { buildWalkInModels, type WalkInModelKind, type WalkInModelRow } from "./walkInModels";

interface Card {
  id: string;
  sku: string;
  nameRo: string;
  nameRu: string;
  nameEn: string;
  imageUrl: string | null;
  sellPrice: number | null;
  dealerPrice: number | null;
}

const tierRows = (raw: readonly GarmentPriceTier[]): ShopPriceTier[] => raw.map((t, i) => ({ minQty: t.minQty, maxQty: raw[i + 1] ? raw[i + 1]!.minQty - 1 : null, price: t.priceMdl }));

/** The rows with the prices `POST /api/orders` will use for this visitor: a dealer's, else retail, with the card's run-size prices. */
async function loadRows(kind: WalkInModelKind, isDealer: boolean): Promise<WalkInModelRow[]> {
  const row = (f: Card, galleryImages: readonly string[], hex: string, price: number | null, tiers: ShopPriceTier[] = []): WalkInModelRow => ({
    id: f.id,
    sku: f.sku,
    name: { ro: f.nameRo, ru: f.nameRu, en: f.nameEn },
    hex,
    images: [f.imageUrl, ...galleryImages].map((k) => publicAssetUrlFromStorageKey(k)).filter((u): u is string => !!u),
    price,
    tiers,
  });
  const runRow = (f: Card, galleryImages: readonly string[], hex: string, price: number | null, priceTiers: unknown): WalkInModelRow => {
    const tiers = tierRows(parseGarmentPriceTiers(priceTiers));
    return { ...row(f, galleryImages, hex, price, tiers), ...(isDealer && tiers.length > 0 && f.dealerPrice != null ? { dealerPrice: f.dealerPrice } : {}) };
  };
  if (kind === "mug") {
    return (await listActiveMugVariants(prisma)).map((v) => {
      const f = mugVariantFields(v);
      const viewer = isDealer ? "dealer" : "retail";
      return row(f, v.item.galleryImages, f.bodyColorHex, mugUnitPriceMdl(f, 1, viewer), tierRows(mugViewerPriceTiers(f, viewer)));
    });
  }
  if (kind === "notebook") {
    return (await listActiveNotebookVariants(prisma)).map((v) => {
      const f = notebookVariantFields(v);
      return runRow(f, v.item.galleryImages, f.coverColorHex, pickProductPrice(f, isDealer).displayPrice, v.priceTiers);
    });
  }
  return (await listActivePenVariants(prisma)).map((v) => {
    const f = penVariantFields(v);
    return runRow(f, v.item.galleryImages, f.bodyColorHex, pickProductPrice(f, isDealer).displayPrice, v.priceTiers);
  });
}

/** The models of a walk-in page in the three languages (the page switches language in place). */
export async function loadWalkInModels(kind: WalkInModelKind): Promise<Record<ShopLang, ShopProduct[]>> {
  const customer = await getMaybeCustomerUser();
  const [rows, config] = await Promise.all([loadRows(kind, customer?.studioCustomer?.isDealer === true), loadShopConfig(true)]);
  return Object.fromEntries(SHOP_LANGS.map((l) => [l, buildWalkInModels(kind, rows, config.products, l)])) as Record<ShopLang, ShopProduct[]>;
}
