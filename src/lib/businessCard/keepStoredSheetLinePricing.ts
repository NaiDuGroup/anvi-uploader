/**
 * Order edit: a sheet-product line (business cards, flyers) whose run did not
 * change keeps the price it was sold at.
 *
 * The admin edit re-resolves every line, so without this an unrelated save
 * (a phone, a note, another line) would silently re-price an old line at
 * today's rate and rule. Only a change to what drives the price (paper,
 * quantity, sides, tier, size, finishing, product, the item of a price
 * exception) re-prices the line.
 * A postcard also keeps the sheet it was laid out on: the order may be printed
 * already, and the price picks the sheet of new lines only.
 */

import type { BusinessCardLineData } from "./types";
import { businessCardTrimSize } from "./parseBusinessCardLineData";
import { postcardPackSheetsOfLine, postcardSpiralKey, samePostcardPricing } from "@/lib/postcard/postcard";
import { postcardPackSheetCount } from "@/lib/postcard/postcardPack";
import { stickerLineKaymaMm, stickerPackSizesKey } from "@/lib/stickerSheet/stickerSheet";

/** Fields that carry the line's sold price and cost, frozen at order time. */
const PRICING_KEYS = [
  "paperSnapshot",
  "pricePerSheetMdl",
  "totalSellPriceMdl",
  "paperCostMdl",
  "avgPaperCostPerSheetSnapshot",
  "estimatedProfitMdl",
  "pricingSource",
  "pricePerCardMdl",
  "minimumLineTotalSettingMdl",
  "minimumLineUpliftMdl",
  "flyerLamination",
  "sheetPricing",
] as const satisfies readonly (keyof BusinessCardLineData)[];

/** The sheets a postcard was laid out on. */
const POSTCARD_LAYOUT_KEYS = ["layout", "cardsPerSheet", "sheetsUsed"] as const satisfies readonly (keyof BusinessCardLineData)[];

const sameCm = (a: number, b: number): boolean => Math.abs(a - b) < 0.001;

/**
 * Sticker sheets: shape, cut, sheet format and the kayma (fewer per sheet) drive the price too;
 * a pack of mixed sizes also by its sizes and their pieces (they decide its sheets).
 */
function sameSticker(
  a: BusinessCardLineData["stickerSheet"],
  b: BusinessCardLineData["stickerSheet"],
): boolean {
  if (!a || !b) return !a && !b;
  return (
    a.shape === b.shape &&
    a.cut === b.cut &&
    a.format === b.format &&
    stickerLineKaymaMm(a) === stickerLineKaymaMm(b) &&
    stickerPackSizesKey(a) === stickerPackSizesKey(b)
  );
}

/**
 * «Пакет файлов» is priced by the sheets of its plan: other sets or copies may
 * take more sheets for the same number of cards. File names and sets alone do
 * not count. Both are counted on the stored line's sheet. A calendar / block
 * is priced by its spirals too.
 */
function samePackPlan(next: BusinessCardLineData, prev: BusinessCardLineData): boolean {
  if (!next.postcard?.pack && !prev.postcard?.pack) return true;
  if (!next.postcard?.pack || !prev.postcard?.pack) return false;
  const sheets = (d: BusinessCardLineData): number =>
    postcardPackSheetCount(postcardPackSheetsOfLine({ postcard: d.postcard, cardsPerSheet: prev.cardsPerSheet }));
  return sheets(next) === sheets(prev) && postcardSpiralKey(next.postcard.pack, next.paperSnapshot.gsm) === postcardSpiralKey(prev.postcard.pack, prev.paperSnapshot.gsm);
}

/**
 * Postcards: the purpose is only a label while neither line is priced by a
 * price exception; otherwise another purpose is another price. An unchanged
 * line keeps its sold price even after its exception was changed or removed
 * in the settings. (A storefront invitation / menu is a flyer line: its item
 * never changes.)
 */
function samePriceItem(next: BusinessCardLineData, prev: BusinessCardLineData): boolean {
  if (!next.postcard || !prev.postcard) return true;
  if (!next.sheetPricing?.exception && !prev.sheetPricing?.exception) return true;
  return next.postcard.purpose === prev.postcard.purpose;
}

/** Flyers: the lamination finish (a storefront line's `shopPrint.lamination` counts). */
function laminationOf(d: BusinessCardLineData): string | null {
  return d.flyerLamination?.finish ?? d.shopPrint?.lamination ?? null;
}

/** True when nothing that drives the price differs between the stored and the re-resolved line. */
export function sheetLineRunUnchanged(
  next: BusinessCardLineData,
  prev: BusinessCardLineData,
): boolean {
  const nt = businessCardTrimSize(next);
  const pt = businessCardTrimSize(prev);
  return (
    next.paperSnapshot.id === prev.paperSnapshot.id &&
    next.quantity === prev.quantity &&
    next.sides === prev.sides &&
    next.customerType === prev.customerType &&
    sameCm(nt.widthCm, pt.widthCm) &&
    sameCm(nt.heightCm, pt.heightCm) &&
    sameSticker(next.stickerSheet, prev.stickerSheet) &&
    samePostcardPricing(next.postcard, prev.postcard) &&
    samePackPlan(next, prev) &&
    samePriceItem(next, prev) &&
    laminationOf(next) === laminationOf(prev)
  );
}

/**
 * `next` with the stored line's price and cost (postcards: and sheet) when the run is unchanged
 * (`prev` = the line as stored, null for a new line); otherwise `next` as is.
 */
export function keepStoredSheetLinePricing(
  next: BusinessCardLineData,
  prev: BusinessCardLineData | null,
): BusinessCardLineData {
  if (!prev || !sheetLineRunUnchanged(next, prev)) return next;
  const out: Record<string, unknown> = { ...next };
  for (const k of PRICING_KEYS) {
    if (prev[k] === undefined) delete out[k];
    else out[k] = prev[k];
  }
  // A line ordered with «Резка на Purcell» before 2026-12-16 was laid out for the plotter: it goes back to the guillotine grid.
  if (next.postcard && prev.postcard && !prev.postcard.figuredCut) {
    for (const k of POSTCARD_LAYOUT_KEYS) out[k] = prev[k];
    const { pack: _stored, ...sheet } = prev.postcard;
    void _stored;
    out.postcard = { ...sheet, purpose: next.postcard.purpose, ...(next.postcard.pack ? { pack: next.postcard.pack } : {}) };
  }
  return out as unknown as BusinessCardLineData;
}
