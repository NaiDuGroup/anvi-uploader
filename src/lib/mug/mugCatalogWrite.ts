import { Prisma, type PrismaClient } from "@prisma/client";
import {
  garmentPriceTiersSchema,
  parseGarmentPriceTiers,
  sortTiers,
  type GarmentPriceTier,
} from "@/lib/dtf/garmentPriceTiers";
import { parsePrintMethods, type PrintMethod } from "@/lib/stock/unified/printMethods";
import { adjustToActual } from "@/lib/stock/unified/ledger";
import { MUG_SURFACE_DEFAULTS, type MugFinish } from "./mugSurface";
import { MUG_SHAPE_DEFAULTS, parseMugBaseRound, parseMugCorkHeight, type MugHandleStyle } from "./mugShape";
import {
  MUG_VARIANT_INCLUDE,
  MUG_VARIANT_WHERE,
  mugAttributesJson,
  parseMugAttributes,
  requireMugsCategoryId,
  type MugAttributes,
  type MugVariantWithItem,
} from "./mugVariant";

/**
 * Admin mug catalog writes on the unified stock: a mug is one
 * `StockItem` in category `mugs` with exactly one `StockVariant` (same
 * sku). Balance changes go through the ledger (stocktake = `adjustToActual`).
 */

type Tx = Prisma.TransactionClient;

/** A catalog write refused for its data (HTTP 400 with `code` as the error). */
export class MugCatalogWriteError extends Error {
  constructor(readonly code: "print_size_turned") {
    super(code);
    this.name = "MugCatalogWriteError";
  }
}

/**
 * The print width runs around the mug (the wrap), the height up its side, so
 * the width is never the shorter one: a 9.6 × 21 mug would lay out one per A4
 * with the seam allowance on the wrong sides. Layouts read old data either way
 * (`normalizeMugPrintSize`); writes must have it right.
 */
export function assertPrintSizeNotTurned(size: { printWidthCm: number; printHeightCm: number }): void {
  if (size.printHeightCm > size.printWidthCm) throw new MugCatalogWriteError("print_size_turned");
}

export type MugCatalogFields = {
  sku: string;
  nameRo: string;
  nameRu: string;
  nameEn: string;
  stockQuantity: number;
  sellPrice: number | null;
  dealerPrice: number | null;
  purchaseCost: number | null;
  imageUrl: string | null;
  bodyColorHex: string;
  handleColorHex: string;
  innerColorHex: string | null;
  rimColorHex: string | null;
  printWidthCm: number;
  printHeightCm: number;
  printDpi: number;
  has3dPreview: boolean;
  /** UV-DTF sticker mug (only with print method UV). */
  uvDtf?: boolean;
  /** 3D surface; omitted = catalog defaults (glossy, no gradient). */
  finish?: MugFinish;
  gradientColorHex?: string | null;
  gradientHeightPct?: number;
  /** 3D body sizes + handle; omitted = standard 330 ml mug. */
  bodyHeightCm?: number;
  topDiameterCm?: number;
  bottomDiameterCm?: number;
  handleStyle?: MugHandleStyle;
  /** Cork cup under the ceramic (cm); null / 0 = none. */
  corkBaseHeightCm?: number | null;
  /** Rounded lower edge (cm); null / 0 = the ordinary one. */
  baseRoundCm?: number | null;
  hasLid?: boolean;
  isActive: boolean;
  sortOrder: number;
  internalNotes: string | null;
  /** Own print methods; [] = the category's (sublimation). */
  printMethods?: PrintMethod[];
  /** Run-size prices; null / [] = one price (`sellPrice`) for any quantity. */
  priceTiers?: GarmentPriceTier[] | null;
};

export type MugCatalogPatch = Partial<MugCatalogFields>;

/**
 * Run-size prices as the mug catalog API accepts them: unique «от» quantities,
 * one of them 1, every price above zero. [] / null clears the tiers.
 */
export const mugPriceTiersInputSchema = garmentPriceTiersSchema.refine(
  (tiers) => tiers.every((t) => t.priceMdl > 0),
  { message: "mug_tiers_price_positive" },
);

export const mugPriceTiersPatchSchema = mugPriceTiersInputSchema.nullable().optional();

export type MugPriceWrite = {
  /** undefined = unchanged. */
  sellPrice?: number | null;
  /** undefined = unchanged; null = cleared. */
  priceTiers?: GarmentPriceTier[] | null;
};

/**
 * Keeps «Розница» (`sellPrice`) and the single-piece tier (minQty 1) equal,
 * so editing either one changes the price the mug is actually sold at.
 *
 * - Tiers in the patch win: `sellPrice` becomes their «от 1» price.
 *   An empty list clears the tiers and keeps the patch's `sellPrice`.
 * - Only `sellPrice` in the patch: a saved «от 1» tier takes the new price.
 */
export function reconcileMugPrices(
  current: { priceTiers: unknown },
  patch: MugPriceWrite,
): MugPriceWrite {
  const out: MugPriceWrite = {};
  if (patch.priceTiers !== undefined) {
    const tiers: GarmentPriceTier[] = sortTiers(patch.priceTiers ?? []);
    if (tiers.length === 0) {
      out.priceTiers = null;
      if (patch.sellPrice !== undefined) out.sellPrice = patch.sellPrice;
      return out;
    }
    out.priceTiers = tiers;
    const single: GarmentPriceTier | undefined = tiers.find((t) => t.minQty === 1);
    if (single) out.sellPrice = single.priceMdl;
    else if (patch.sellPrice !== undefined) out.sellPrice = patch.sellPrice;
    return out;
  }
  if (patch.sellPrice === undefined) return out;
  out.sellPrice = patch.sellPrice;
  const saved: GarmentPriceTier[] = parseGarmentPriceTiers(current.priceTiers);
  const first: GarmentPriceTier | undefined = saved[0];
  if (patch.sellPrice != null && first?.minQty === 1 && first.priceMdl !== patch.sellPrice) {
    out.priceTiers = [{ minQty: 1, priceMdl: patch.sellPrice }, ...saved.slice(1)];
  }
  return out;
}

function priceTiersJson(
  tiers: readonly GarmentPriceTier[] | null,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return tiers && tiers.length > 0 ? (sortTiers(tiers) as Prisma.InputJsonValue) : Prisma.DbNull;
}

const STOCKTAKE_NOTE = "Остаток из каталога кружек";

function priceDecimal(value: number | null): Prisma.Decimal | null {
  return value == null || !Number.isFinite(value) ? null : new Prisma.Decimal(value.toFixed(2));
}

function trimmedOrNull(value: string | null | undefined): string | null {
  const t: string = value?.trim() ?? "";
  return t === "" ? null : t;
}

/** Mug SKUs are stored upper-case (as in the legacy catalog). */
function normalizedSku(sku: string): string {
  return sku.trim().toUpperCase();
}

/** Cork + lid as stored: the keys exist only on mugs that have them. */
function corkFields(corkBaseHeightCm: unknown, hasLid: unknown, bodyHeightCm: number): Pick<MugAttributes, "corkBaseHeightCm" | "hasLid"> {
  const cork: number | null = parseMugCorkHeight(corkBaseHeightCm, bodyHeightCm);
  return { ...(cork != null ? { corkBaseHeightCm: cork } : {}), ...(hasLid === true ? { hasLid: true as const } : {}) };
}

/** Rounded lower edge as stored: the key exists only on mugs that have one (never with cork). */
function roundField(baseRoundCm: unknown, a: MugAttributes): Pick<MugAttributes, "baseRoundCm"> {
  const round: number | null = a.corkBaseHeightCm ? null : parseMugBaseRound(baseRoundCm, a.bodyHeightCm, a.bottomDiameterCm);
  return round != null ? { baseRoundCm: round } : {};
}

function attributesOf(f: MugCatalogFields): MugAttributes {
  const attrs: MugAttributes = {
    bodyColorHex: f.bodyColorHex,
    handleColorHex: f.handleColorHex,
    innerColorHex: f.innerColorHex,
    rimColorHex: f.rimColorHex,
    printWidthCm: f.printWidthCm,
    printHeightCm: f.printHeightCm,
    printDpi: f.printDpi,
    has3dPreview: f.has3dPreview,
    ...(f.uvDtf ? { uvDtf: true } : {}),
    finish: f.finish ?? MUG_SURFACE_DEFAULTS.finish,
    gradientColorHex: f.gradientColorHex ?? MUG_SURFACE_DEFAULTS.gradientColorHex,
    gradientHeightPct: f.gradientHeightPct ?? MUG_SURFACE_DEFAULTS.gradientHeightPct,
    bodyHeightCm: f.bodyHeightCm ?? MUG_SHAPE_DEFAULTS.bodyHeightCm,
    topDiameterCm: f.topDiameterCm ?? MUG_SHAPE_DEFAULTS.topDiameterCm,
    bottomDiameterCm: f.bottomDiameterCm ?? MUG_SHAPE_DEFAULTS.bottomDiameterCm,
    handleStyle: f.handleStyle ?? MUG_SHAPE_DEFAULTS.handleStyle,
    ...corkFields(f.corkBaseHeightCm, f.hasLid, f.bodyHeightCm ?? MUG_SHAPE_DEFAULTS.bodyHeightCm),
  };
  return { ...attrs, ...roundField(f.baseRoundCm, attrs) };
}

export async function loadMugVariantForAdmin(
  tx: Tx | PrismaClient,
  variantId: string,
): Promise<MugVariantWithItem | null> {
  return tx.stockVariant.findFirst({
    where: { id: variantId, ...MUG_VARIANT_WHERE },
    include: MUG_VARIANT_INCLUDE,
  });
}

export async function createMugCatalogItem(
  tx: Tx,
  f: MugCatalogFields,
  createdById: string | null,
): Promise<MugVariantWithItem> {
  assertPrintSizeNotTurned(f);
  const categoryId: string = await requireMugsCategoryId(tx);
  const sku: string = normalizedSku(f.sku);
  const prices: MugPriceWrite = reconcileMugPrices(
    { priceTiers: null },
    { sellPrice: f.sellPrice, priceTiers: f.priceTiers ?? null },
  );
  const item = await tx.stockItem.create({
    data: {
      categoryId,
      sku,
      nameRo: f.nameRo.trim(),
      nameRu: f.nameRu.trim(),
      nameEn: f.nameEn.trim(),
      imageUrl: trimmedOrNull(f.imageUrl),
      attributes: mugAttributesJson(attributesOf(f)),
      isSellable: true,
      isActive: f.isActive,
      sortOrder: f.sortOrder,
      internalNotes: trimmedOrNull(f.internalNotes),
      printMethods: f.printMethods ?? [],
      variants: {
        create: {
          sku,
          options: { colorHex: f.bodyColorHex },
          sellPrice: priceDecimal(prices.sellPrice ?? null),
          priceTiers: priceTiersJson(prices.priceTiers ?? null),
          dealerPrice: priceDecimal(f.dealerPrice),
          purchaseCost: priceDecimal(f.purchaseCost),
          isActive: f.isActive,
        },
      },
    },
    select: { variants: { select: { id: true } } },
  });
  const variantId: string = item.variants[0]!.id;
  if (f.stockQuantity > 0) {
    await adjustToActual(tx, {
      variantId,
      actualQuantity: f.stockQuantity,
      note: STOCKTAKE_NOTE,
      createdById,
    });
  }
  return (await loadMugVariantForAdmin(tx, variantId))!;
}

export async function updateMugCatalogItem(
  tx: Tx,
  existing: MugVariantWithItem,
  patch: MugCatalogPatch,
  createdById: string | null,
): Promise<MugVariantWithItem> {
  const attrs: MugAttributes = { ...parseMugAttributes(existing.item.attributes) };
  if (patch.bodyColorHex !== undefined) attrs.bodyColorHex = patch.bodyColorHex;
  if (patch.handleColorHex !== undefined) attrs.handleColorHex = patch.handleColorHex;
  if (patch.innerColorHex !== undefined) attrs.innerColorHex = patch.innerColorHex;
  if (patch.rimColorHex !== undefined) attrs.rimColorHex = patch.rimColorHex;
  if (patch.printWidthCm !== undefined) attrs.printWidthCm = patch.printWidthCm;
  if (patch.printHeightCm !== undefined) attrs.printHeightCm = patch.printHeightCm;
  if (patch.printDpi !== undefined) attrs.printDpi = patch.printDpi;
  if (patch.has3dPreview !== undefined) attrs.has3dPreview = patch.has3dPreview;
  if (patch.uvDtf !== undefined) {
    if (patch.uvDtf) attrs.uvDtf = true;
    else delete attrs.uvDtf;
  }
  if (patch.finish !== undefined) attrs.finish = patch.finish;
  if (patch.gradientColorHex !== undefined) attrs.gradientColorHex = patch.gradientColorHex;
  if (patch.gradientHeightPct !== undefined) attrs.gradientHeightPct = patch.gradientHeightPct;
  if (patch.bodyHeightCm !== undefined) attrs.bodyHeightCm = patch.bodyHeightCm;
  if (patch.topDiameterCm !== undefined) attrs.topDiameterCm = patch.topDiameterCm;
  if (patch.bottomDiameterCm !== undefined) attrs.bottomDiameterCm = patch.bottomDiameterCm;
  if (patch.handleStyle !== undefined) attrs.handleStyle = patch.handleStyle;
  const cork = corkFields(
    patch.corkBaseHeightCm !== undefined ? patch.corkBaseHeightCm : attrs.corkBaseHeightCm,
    patch.hasLid !== undefined ? patch.hasLid : attrs.hasLid,
    attrs.bodyHeightCm,
  );
  delete attrs.corkBaseHeightCm;
  delete attrs.hasLid;
  Object.assign(attrs, cork);
  const round = patch.baseRoundCm !== undefined ? patch.baseRoundCm : attrs.baseRoundCm;
  delete attrs.baseRoundCm;
  Object.assign(attrs, roundField(round, attrs));
  // Only a write of the size is checked: a stored 9.6 × 21 mug can still be switched off or repriced.
  if (patch.printWidthCm !== undefined || patch.printHeightCm !== undefined) assertPrintSizeNotTurned(attrs);

  const stored: Prisma.JsonObject = { ...(existing.item.attributes as Prisma.JsonObject) };
  // Written only when set, so a cork, lid or rounding taken off must not come back from the stored card.
  delete stored.corkBaseHeightCm;
  delete stored.hasLid;
  delete stored.baseRoundCm;
  const itemData: Prisma.StockItemUpdateInput = {
    // Keep unknown attribute keys other tools may have added.
    attributes: {
      ...stored,
      ...mugAttributesJson(attrs),
    },
  };
  const variantData: Prisma.StockVariantUpdateInput = {};
  if (patch.sku !== undefined) {
    itemData.sku = normalizedSku(patch.sku);
    variantData.sku = normalizedSku(patch.sku);
  }
  if (patch.nameRo !== undefined) itemData.nameRo = patch.nameRo.trim();
  if (patch.nameRu !== undefined) itemData.nameRu = patch.nameRu.trim();
  if (patch.nameEn !== undefined) itemData.nameEn = patch.nameEn.trim();
  if (patch.imageUrl !== undefined) itemData.imageUrl = trimmedOrNull(patch.imageUrl);
  if (patch.sortOrder !== undefined) itemData.sortOrder = patch.sortOrder;
  if (patch.internalNotes !== undefined) itemData.internalNotes = trimmedOrNull(patch.internalNotes);
  if (patch.printMethods !== undefined) itemData.printMethods = patch.printMethods;
  if (patch.isActive !== undefined) {
    itemData.isActive = patch.isActive;
    variantData.isActive = patch.isActive;
  }
  const prices: MugPriceWrite = reconcileMugPrices(existing, {
    sellPrice: patch.sellPrice,
    priceTiers: patch.priceTiers,
  });
  if (prices.sellPrice !== undefined) variantData.sellPrice = priceDecimal(prices.sellPrice);
  if (prices.priceTiers !== undefined) variantData.priceTiers = priceTiersJson(prices.priceTiers);
  if (patch.dealerPrice !== undefined) variantData.dealerPrice = priceDecimal(patch.dealerPrice);
  if (patch.purchaseCost !== undefined) variantData.purchaseCost = priceDecimal(patch.purchaseCost);
  if (patch.bodyColorHex !== undefined) {
    variantData.options = {
      ...(existing.options as Prisma.JsonObject),
      colorHex: patch.bodyColorHex,
    };
  }

  await tx.stockItem.update({ where: { id: existing.itemId }, data: itemData });
  if (Object.keys(variantData).length > 0) {
    await tx.stockVariant.update({ where: { id: existing.id }, data: variantData });
  }
  if (patch.stockQuantity !== undefined) {
    await adjustToActual(tx, {
      variantId: existing.id,
      actualQuantity: patch.stockQuantity,
      note: STOCKTAKE_NOTE,
      createdById,
    });
  }
  return (await loadMugVariantForAdmin(tx, existing.id))!;
}

/** A copy is a new catalog row with zero stock (not a second pile of the same mugs). */
export async function duplicateMugCatalogItem(
  tx: Tx,
  source: MugVariantWithItem,
  sku: string,
  createdById: string | null,
): Promise<MugVariantWithItem> {
  const a: MugAttributes = parseMugAttributes(source.item.attributes);
  const num = (d: Prisma.Decimal | null): number | null => (d == null ? null : Number(d.toString()));
  return createMugCatalogItem(
    tx,
    {
      sku,
      nameRo: source.item.nameRo,
      nameRu: source.item.nameRu,
      nameEn: source.item.nameEn,
      stockQuantity: 0,
      sellPrice: num(source.sellPrice),
      dealerPrice: num(source.dealerPrice),
      purchaseCost: num(source.purchaseCost),
      imageUrl: source.item.imageUrl,
      ...a,
      isActive: source.isActive && source.item.isActive,
      sortOrder: source.item.sortOrder,
      internalNotes: source.item.internalNotes,
      printMethods: parsePrintMethods(source.item.printMethods),
      priceTiers: parseGarmentPriceTiers(source.priceTiers),
    },
    createdById,
  );
}
