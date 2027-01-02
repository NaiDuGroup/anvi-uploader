import "server-only";
import { prisma } from "@/lib/prisma";
import type { ResolvedAdminOrderLine } from "@/lib/adminOrderCreateHelpers";
import type { BusinessCardLineData } from "@/lib/businessCard/types";
import type { LargeFormatLineData } from "@/lib/largeFormat/types";
import type { DtfLineData } from "@/lib/dtf/types";
import type { UvLineData } from "@/lib/uv/types";
import type { SublimationLineData } from "@/lib/sublimation/types";
import type { UvCatalogJson } from "@/lib/uv/dto";
import { loadUvCatalog } from "@/lib/uv/uvCatalog";
import { buildUvLineData } from "@/lib/uv/buildUvLineData";
import { loadMugVariant } from "@/lib/mug/mugVariant";
import { mugUnitPriceMdl } from "@/lib/mug/mugUnitPrice";
import { loadNotebookVariant } from "@/lib/notebook/notebookVariant";
import { notebookLineTwoSided, notebookPieceFiles } from "@/lib/notebook/notebookSides";
import { notebookUnitPriceMdl } from "@/lib/notebook/notebookSecondSide";
import { penLineTotalMdl } from "@/lib/pen/penLineTotal";
import { parsePenProductSnapshot } from "@/lib/pen/penProductSnapshot";
import { isSheetProductType } from "@/lib/sheetProduct/sheetProductConfig";
import { round2 } from "@/lib/money";
import { CUSTOM_ITEM_PRODUCT_TYPE, parseCustomItemLineData } from "@/lib/customItem";
import { isStockItemProductType, parseStockItemLineData } from "@/lib/stockItem/stockItem";
import { parseOrderLineSetData } from "@/lib/giftSet/giftSet";
import { magnetLineTotalMdl, photoMagnetsOfFiles } from "@/lib/shop/photoLineRecord";
import { isManualUnitPriceType, storedManualLineTotalMdl } from "@/lib/orderLines/manualLinePrice";

function lineCopies(r: ResolvedAdminOrderLine): number {
  // «Другое изделие»: files are optional, the pieces are on the line.
  if (r.customItemExtras) return r.customItemExtras.customItemData.quantity;
  // «Товар со склада»: no files at all.
  if (r.stockItemExtras) return r.stockItemExtras.stockItemData.quantity;
  // A two-sided notebook: the back cover file prints the same notebooks.
  const files = r.input.productType === "notebook" ? notebookPieceFiles(r.input.files) : r.input.files;
  return files.reduce((sum, f) => sum + (Number.isFinite(f.copies) ? f.copies : 0), 0);
}

/**
 * The staff «ручная цена» of a line (an edit of a dealer order in the staff
 * wizard), as the line total; undefined when the line has none (priced by the
 * calculator). Dealers never send manual prices.
 */
function manualLineTotal(r: ResolvedAdminOrderLine, qty: number): number | null | undefined {
  const pt = r.input.productType;
  if (isManualUnitPriceType(pt)) {
    const unit = r.manualUnitPriceMdl;
    if (unit == null) return undefined;
    if (pt === "pen") return sellOrNull(penLineTotalMdl(unit, qty));
    return sellOrNull(round2(unit * qty));
  }
  const snapshot =
    r.largeFormatExtras?.largeFormatLineData ??
    r.dtfExtras?.dtfLineData ??
    r.uvExtras?.uvLineData ??
    r.sublimationExtras?.sublimationLineData ??
    r.businessCardExtras?.businessCardLineData;
  const manual = storedManualLineTotalMdl(snapshot);
  return manual == null ? undefined : sellOrNull(manual);
}

/** Dealer price per piece: the dealer price when set, else the retail one (as the wizard shows). */
function dealerUnit(prices: { sellPrice: number | null; dealerPrice: number | null } | null): number | null {
  if (!prices) return null;
  const p = prices.dealerPrice ?? prices.sellPrice;
  return p != null && Number.isFinite(p) ? round2(p) : null;
}

/** A computed sell total, or null when it is not a real price (0, negative, NaN, «not set»). */
function sellOrNull(total: number | null | undefined, priceNotSet?: boolean): number | null {
  if (priceNotSet) return null;
  return typeof total === "number" && Number.isFinite(total) && total > 0 ? total : null;
}

/**
 * Notebook / pen line priced as a UV stock line with its main print: the
 * item's run-size / dealer price per piece. Null when the item is not in the
 * UV catalog (the caller falls back to the catalog price).
 */
function designerUvUnit(
  variantId: string,
  quantity: number,
  uv: UvCatalogJson,
): number | null {
  const item = uv.items.find((i) => i.id === variantId);
  if (!item) return null;
  try {
    const data = buildUvLineData(
      {
        source: "stock",
        variantId: item.id,
        quantity,
        zones: [
          {
            id: "main",
            placement: "front",
            whiteLayers: item.printNorms.whiteLayers,
            varnish: item.printNorms.varnish,
            primer: item.printNorms.primer,
          },
        ],
      },
      "dealer",
      { item, settings: uv.settings, inkCosts: uv.inkCosts },
    );
    return round2(data.pricing.unitItemPriceMdl);
  } catch {
    return null;
  }
}

/**
 * Dealer sell total of every resolved order line, computed on the server the
 * same way the order wizard quotes it. Null for a line without a price
 * («Другое изделие», paper print other than photo magnets, «other» item,
 * item without a price, sheet paper without a price per sheet, UV /
 * sublimation print without a rate) — the studio prices it. A computed 0 is
 * never a price: it would make the line free. A staff «ручная цена» (staff
 * edit of a dealer order) wins over the calculated price.
 */
export async function dealerLineTotalsMdl(
  resolved: ResolvedAdminOrderLine[],
  lfLineTotalsMdl: Map<number, number>,
): Promise<(number | null)[]> {
  let uvCatalog: UvCatalogJson | null = null;
  const uv = async (): Promise<UvCatalogJson> => (uvCatalog ??= await loadUvCatalog());

  const out: (number | null)[] = [];
  for (let i = 0; i < resolved.length; i++) {
    const r = resolved[i]!;
    const pt = r.input.productType;
    const qty = lineCopies(r);

    if (r.giftSetExtras?.setData.role === "box") {
      // «Набор»: the box is part of the set price («входит в набор»), skipped by the total.
      out.push(0);
    } else if (r.giftSetExtras) {
      // «Набор»: the line's share of the set price (dealer price of the template).
      out.push(sellOrNull(r.giftSetExtras.setData.lineTotalMdl));
    } else if (manualLineTotal(r, qty) !== undefined) {
      out.push(manualLineTotal(r, qty) ?? null);
    } else if (pt === CUSTOM_ITEM_PRODUCT_TYPE || isStockItemProductType(pt)) {
      // «Другое изделие» / «Товар со склада»: no price until the studio sets one.
      out.push(null);
    } else if (pt === "paper_print") {
      // «Печать на бумаге» from a dealer is almost never paper (an item photo on the default
      // type): no list price — the studio prices it (owner 2026-12-12). Photo magnets do have
      // one: dealers pay the retail list (owner 2026-12-28).
      out.push(sellOrNull(magnetLineTotalMdl(r.input.files)));
    } else if (pt === "large_format_print") {
      // Grouped lines carry the group share; a line resolved on its own (one
      // roll, size preset) has its total in the line snapshot.
      const own = (r.largeFormatExtras?.largeFormatLineData as unknown as LargeFormatLineData | undefined)
        ?.totalSellPrice;
      const total: number | undefined = lfLineTotalsMdl.get(i) ?? own;
      out.push(sellOrNull(total));
    } else if (isSheetProductType(pt) && r.businessCardExtras) {
      const data = r.businessCardExtras.businessCardLineData as unknown as BusinessCardLineData;
      // Paper without a price per sheet: a line minimum alone is not a price either.
      out.push(data.pricePerSheetMdl > 0 ? sellOrNull(data.totalSellPriceMdl) : null);
    } else if (pt === "dtf_apparel" && r.dtfExtras) {
      out.push(sellOrNull((r.dtfExtras.dtfLineData as unknown as DtfLineData).pricing.totalSellPriceMdl));
    } else if (pt === "uv_print" && r.uvExtras) {
      const { pricing } = r.uvExtras.uvLineData as unknown as UvLineData;
      out.push(sellOrNull(pricing.totalSellPriceMdl, pricing.priceNotSet));
    } else if (pt === "sublimation_print" && r.sublimationExtras) {
      const { pricing } = r.sublimationExtras.sublimationLineData as unknown as SublimationLineData;
      out.push(sellOrNull(pricing.totalSellPriceMdl, pricing.priceNotSet));
    } else if (pt === "mug" && r.mugExtras?.stockVariantId && qty > 0) {
      const v = await loadMugVariant(prisma, r.mugExtras.stockVariantId);
      // Dealer price when lower than the run-size tier; no tiers: dealer ?? retail, as before.
      const raw = v
        ? mugUnitPriceMdl(
            {
              sellPrice: v.sellPrice == null ? null : Number(v.sellPrice.toString()),
              dealerPrice: v.dealerPrice == null ? null : Number(v.dealerPrice.toString()),
              priceTiers: v.priceTiers,
            },
            qty,
            "dealer",
            { dealerFallback: "retail" },
          )
        : null;
      const unit = raw == null ? null : round2(raw);
      out.push(unit == null ? null : sellOrNull(round2(unit * qty)));
    } else if (pt === "notebook" && r.notebookExtras?.stockVariantId && qty > 0) {
      const variantId = r.notebookExtras.stockVariantId;
      const uvCatalog = await uv();
      let unit = designerUvUnit(variantId, qty, uvCatalog);
      // «Печать с двух сторон»: the back cover's dealer surcharge; none on the card → the studio prices the line.
      if (notebookLineTwoSided(r.input.files)) {
        const item = uvCatalog.items.find((i) => i.id === variantId) ?? null;
        const twoSidedUnit = notebookUnitPriceMdl(unit, item, "dealer", true);
        out.push(twoSidedUnit == null ? null : sellOrNull(round2(twoSidedUnit * qty)));
        continue;
      }
      if (unit == null) {
        const v = await loadNotebookVariant(prisma, variantId);
        unit = dealerUnit(
          v
            ? {
                sellPrice: v.sellPrice == null ? null : Number(v.sellPrice.toString()),
                dealerPrice: v.dealerPrice == null ? null : Number(v.dealerPrice.toString()),
              }
            : null,
        );
      }
      out.push(unit == null ? null : sellOrNull(round2(unit * qty)));
    } else if (pt === "pen" && r.penExtras?.stockVariantId && qty > 0) {
      let unit = designerUvUnit(r.penExtras.stockVariantId, qty, await uv());
      if (unit == null) {
        const snap = parsePenProductSnapshot(r.penExtras.penProductSnapshot);
        unit = dealerUnit(snap ? { sellPrice: snap.sellPrice, dealerPrice: snap.dealerPrice } : null);
      }
      // Pens: whole lei, as the order wizard.
      out.push(unit == null ? null : sellOrNull(penLineTotalMdl(unit, qty)));
    } else {
      out.push(null);
    }
  }
  return out;
}

/** Lines {@link dealerOrderTotalMdl} leaves out: the box of a «Набор» (inside the set price). */
export function dealerFreeLines(resolved: readonly ResolvedAdminOrderLine[]): boolean[] {
  return resolved.map((r) => r.giftSetExtras?.setData.role === "box");
}

/**
 * Order price: the sum of the line totals, or null when any line has no price
 * (a 0 line counts as no price — it is never summed as free). `freeLines`
 * (by index, {@link dealerFreeLines}) are left out: a set's box.
 */
export function dealerOrderTotalMdl(
  allLineTotals: readonly (number | null)[],
  freeLines?: readonly boolean[],
): number | null {
  const lineTotals = freeLines ? allLineTotals.filter((_, i) => !freeLines[i]) : allLineTotals;
  if (lineTotals.length === 0 || lineTotals.some((t) => t == null || !(t > 0))) return null;
  const sum = lineTotals.reduce<number>((s, t) => s + (t ?? 0), 0);
  return sum > 0 ? round2(sum) : null;
}

/** A stored order line as {@link dealerStoredLineTotalsMdl} reads it. */
export interface StoredDealerPriceLine {
  productType: string;
  stockVariantId?: string | null;
  penProductSnapshot?: unknown;
  largeFormatLineData?: unknown;
  businessCardLineData?: unknown;
  dtfLineData?: unknown;
  uvLineData?: unknown;
  sublimationLineData?: unknown;
  setGroupId?: string | null;
  setData?: unknown;
  customItemData?: unknown;
  stockItemData?: unknown;
  /** Print record of a photo line: which files are magnets. */
  shopLineData: unknown;
  manualUnitPriceMdl?: number | string | { toString(): string } | null;
  files: { fileName: string; fileUrl: string; copies: number; color: string; paperType: string | null; pageCount: number | null }[];
}

/**
 * Dealer price of every STORED line of an order, the way the order was priced
 * (stored snapshots, staff prices; paper and stock items at today's list) —
 * which lines still wait for the studio («Цену назначит студия» per line in
 * the cabinet). Null = not priced. A set's box counts as priced (0).
 */
export async function dealerStoredLineTotalsMdl(lines: readonly StoredDealerPriceLine[]): Promise<(number | null)[]> {
  const resolved = lines.map((l): ResolvedAdminOrderLine => {
    const setData = l.setGroupId ? parseOrderLineSetData(l.setData) : null;
    const custom = l.productType === CUSTOM_ITEM_PRODUCT_TYPE ? parseCustomItemLineData(l.customItemData) : null;
    const goods = isStockItemProductType(l.productType) ? parseStockItemLineData(l.stockItemData) : null;
    const magnets = l.productType === "paper_print" ? photoMagnetsOfFiles(l.shopLineData, l.files) : [];
    const manual = l.manualUnitPriceMdl == null ? null : Number(l.manualUnitPriceMdl.toString());
    return {
      input: {
        productType: l.productType,
        files: l.files.map((f, i) => ({
          photoMagnet: magnets[i] ?? null,
          fileName: "",
          fileUrl: "",
          copies: f.copies,
          color: f.color === "bw" ? "bw" : "color",
          ...(f.paperType != null ? { paperType: f.paperType } : {}),
          ...(f.pageCount != null ? { pageCount: f.pageCount } : {}),
        })),
      } as ResolvedAdminOrderLine["input"],
      ...(setData && l.setGroupId ? { giftSetExtras: { setGroupId: l.setGroupId, setData } } : {}),
      ...(l.largeFormatLineData != null
        ? { largeFormatExtras: { largeFormatMaterialId: "", largeFormatLineData: l.largeFormatLineData as never } }
        : {}),
      ...(l.businessCardLineData != null
        ? { businessCardExtras: { sheetPaperId: "", businessCardLineData: l.businessCardLineData as never } }
        : {}),
      ...(l.dtfLineData != null ? { dtfExtras: { dtfLineData: l.dtfLineData as DtfLineData } } : {}),
      ...(l.uvLineData != null ? { uvExtras: { uvLineData: l.uvLineData as UvLineData } } : {}),
      ...(l.sublimationLineData != null
        ? { sublimationExtras: { sublimationLineData: l.sublimationLineData as SublimationLineData } }
        : {}),
      ...(l.productType === "mug" ? { mugExtras: { stockVariantId: l.stockVariantId ?? null, mugProductSnapshot: {} } } : {}),
      ...(l.productType === "notebook"
        ? { notebookExtras: { stockVariantId: l.stockVariantId ?? null, notebookProductSnapshot: {} } }
        : {}),
      ...(l.productType === "pen"
        ? { penExtras: { stockVariantId: l.stockVariantId ?? null, penProductSnapshot: (l.penProductSnapshot ?? {}) as never } }
        : {}),
      ...(custom ? { customItemExtras: { customItemData: custom } } : {}),
      ...(goods ? { stockItemExtras: { stockVariantId: l.stockVariantId ?? "", stockItemData: goods } } : {}),
      ...(manual != null && Number.isFinite(manual) ? { manualUnitPriceMdl: manual } : {}),
    };
  });
  const totals = await dealerLineTotalsMdl(resolved, new Map());
  const free = dealerFreeLines(resolved);
  return totals.map((t, i) => (free[i] ? 0 : t));
}
