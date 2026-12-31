import type { Prisma } from "@prisma/client";
import { parseLargeFormatLineData } from "@/lib/largeFormat/parseLargeFormatLineData";
import type { LargeFormatLineData } from "@/lib/largeFormat/types";
import { parseShopLang, shopT } from "@/lib/storefront/i18n";
import { describeShopLfLine } from "@/lib/storefront/largeFormatLabels";
import { lineHistorySummary, type RawOrderLine } from "@/lib/workshopBoard/groupLines";
import { shopLfQuoteAfterEdit, shopNotesAfterLfEdit } from "./shopLfLineEdit";

/**
 * Staff edit of a storefront (anvi.md) order in the admin order wizard.
 *
 * Allowed only while nobody paid it online and the work has not started
 * (`shopOrderEditBlock` in `orderFlags.ts`). The rules of the save:
 *
 * - Money: `Order.price = lines + delivery − promo discount`. The wizard's price
 *   field is the lines' price; the server adds `shopOrderPriceExtrasMdl` back,
 *   so the delivery fee and the promo discount stay as the buyer agreed them.
 * - Line prices: the wizard shows each shop line at the price the buyer saw
 *   (`shopLineData.total`) until the staff change what the line is (item,
 *   quantity, paper, size…); a changed line is priced by the studio price list.
 *   An unchanged line is saved with that price as its «ручная цена», so the
 *   line data records what was agreed, not today's list price.
 * - Stock: the same save as a studio order — whatever the order holds on the
 *   ledger is put back and the new lines take theirs, so only the difference
 *   moves (the checkout took stock through the same ledger).
 * - What the buyer sees: kept lines keep `shopLineData` (title, options, quote,
 *   editor data); a changed quantity or price is written into it, and a
 *   wide-format line's quote and options follow its saved material, size and
 *   finishing (its row of the automatic order note too); lines the studio
 *   added get a plain «added by the studio» entry. Delivery, contact,
 *   payment and the buyer's account link are columns the wizard never writes.
 */

/** Title of a line the studio added to a storefront order, in the order's shop language. */
export const SHOP_STUDIO_LINE_TITLE: Readonly<Record<string, string>> = {
  ro: "Poziție adăugată de studio",
  ru: "Позиция добавлена студией",
  en: "Item added by the studio",
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v != null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/**
 * Sheet line data of an edit keeps what only the checkout writes: how the
 * artwork fills the card (`artworkFit`, the wizard default would stretch it)
 * and the shop product (`shopPrint`, the workshop label «Листовки»). Returns
 * `next` unchanged when the stored line had neither.
 */
export function carryShopSheetFields(prev: unknown, next: unknown): unknown {
  const p = asRecord(prev);
  const n = asRecord(next);
  if (!p || !n) return next;
  const extra: Record<string, unknown> = {};
  if (p.artworkFit !== undefined && n.artworkFit === undefined) extra.artworkFit = p.artworkFit;
  if (p.shopPrint !== undefined && n.shopPrint === undefined) extra.shopPrint = p.shopPrint;
  return Object.keys(extra).length > 0 ? { ...n, ...extra } : next;
}

/**
 * `shopLineData` after a staff edit, or null when nothing the buyer sees changed.
 * - a shop line whose price changed: quantity / total / unit price follow the
 *   edit (title, options, quote and editor data stay); `staffEdited` marks it;
 * - a wide-format line (`edit.lf`, as saved) whose material, size, pieces or
 *   finishing changed: its quote and options follow too, also at the same price;
 * - a line the studio added (no shop data): a plain entry in the order's language.
 */
export function shopLineDataAfterEdit(
  prev: unknown,
  edit: { quantity: number | null; total: number | null; lf?: LargeFormatLineData | null },
  locale: string | null | undefined,
): Record<string, unknown> | null {
  const p = asRecord(prev);
  if (p && typeof p.title === "string") {
    const prevQty = typeof p.quantity === "number" ? p.quantity : null;
    const prevTotal = typeof p.total === "number" ? p.total : null;
    const lfQuote = edit.lf ? shopLfQuoteAfterEdit(p.quote, edit.lf) : null;
    const lfChanged: boolean = lfQuote != null && lfQuote !== p.quote;
    // Same price: the line is as the buyer ordered it (the staff count of a
    // line need not be the shop's, e.g. a banner's pieces vs m²) — left alone.
    if (!lfChanged && (edit.total == null || (prevTotal != null && Math.abs(round2(edit.total) - prevTotal) < 0.005))) return null;
    // A print line (photos / documents) counts files, not a run: its quantity stays.
    const quantity = lfQuote ? lfQuote.quantity : p.kind === "print" ? prevQty : (edit.quantity ?? prevQty);
    const total = edit.total == null ? prevTotal : round2(edit.total);
    // The quote keeps the run too («Comandă din nou», lead time).
    const quote = asRecord(p.quote);
    const lfText = lfQuote && lfChanged ? describeShopLfLine(lfQuote, shopT(parseShopLang(locale))) : null;
    return {
      ...p,
      // The product name changes only with the product (another material, a stand set).
      ...(lfText && lfQuote!.product !== quote?.product ? { title: lfText.title } : {}),
      ...(lfText ? { optionsText: lfText.optionsText } : {}),
      ...(quote && quantity != null && typeof quote.quantity === "number" && p.kind !== "print"
        ? { quote: { ...(lfQuote ?? quote), quantity } }
        : {}),
      ...(quantity != null ? { quantity } : {}),
      ...(total != null ? { total } : {}),
      ...(quantity != null && quantity > 0 && total != null ? { unitPrice: round2(total / quantity) } : {}),
      staffEdited: true,
    };
  }
  if (edit.total == null) return null;
  const quantity = edit.quantity ?? 1;
  return {
    kind: "studio",
    title: SHOP_STUDIO_LINE_TITLE[locale ?? ""] ?? SHOP_STUDIO_LINE_TITLE.ro!,
    quantity,
    unitPrice: quantity > 0 ? round2(edit.total / quantity) : round2(edit.total),
    total: round2(edit.total),
    staffEdited: true,
  };
}

/**
 * After the wizard saved a storefront order: bring each line's `shopLineData`
 * in line with the edit (`totals[i]` = the price the wizard showed for line i,
 * lines in `sortOrder`). Quantities come from the saved lines. The automatic
 * rows of the order note follow the wide-format lines (`before` = the lines
 * as they were, in order).
 */
export async function applyShopLineViewsInTx(
  tx: Prisma.TransactionClient,
  params: {
    orderId: string;
    locale: string | null;
    totals: readonly (number | null | undefined)[];
    before: readonly { id: string; shopLineData: unknown }[];
  },
): Promise<void> {
  const lines = await tx.orderLine.findMany({
    where: { orderId: params.orderId },
    orderBy: { sortOrder: "asc" },
    include: { files: true },
  });
  const dataNow = new Map<string, unknown>(lines.map((l) => [l.id, l.shopLineData]));
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const total = params.totals[i];
    let qty: number | null = null;
    try {
      qty = lineHistorySummary(line as unknown as RawOrderLine)?.qty ?? null;
    } catch {
      qty = null;
    }
    const lf = line.productType === "large_format_print" ? parseLargeFormatLineData(line.largeFormatLineData) : null;
    const next = shopLineDataAfterEdit(line.shopLineData, { quantity: qty, total: total ?? null, lf }, params.locale);
    if (!next) continue;
    dataNow.set(line.id, next);
    await tx.orderLine.update({
      where: { id: line.id },
      data: { shopLineData: next as Prisma.InputJsonValue },
    });
  }
  const { notes } = await tx.order.findUniqueOrThrow({ where: { id: params.orderId }, select: { notes: true } });
  const nextNotes = shopNotesAfterLfEdit(
    notes,
    params.before.map((l) => ({ before: l.shopLineData, after: dataNow.get(l.id) })),
  );
  if (nextNotes !== notes) await tx.order.update({ where: { id: params.orderId }, data: { notes: nextNotes } });
}

/**
 * A storefront sheet line (flyers, cards sold as a pack) re-saved as it was:
 * the run stays the buyer's (50 flyers, not the 52 whole sheets the wizard
 * rounds up to) and the price stays the shop's pack price. Returns the run and
 * the pack to resolve the line with, or null when the line is not a shop pack
 * line or the staff changed its paper, sides, size, run or lamination.
 */
export function shopPackRunToKeep(
  stored: { productType: string; sheetPaperId: string | null; businessCardLineData: unknown },
  input: {
    productType: string;
    sheetPaperId?: string | null;
    cardSides?: string | null;
    cardPresetId?: string | null;
    cardTrimWidthCm?: number | null;
    cardTrimHeightCm?: number | null;
    quantity?: number | null;
    /** Flyer lamination as edited (absent = kept). */
    flyerLamination?: string | null;
  },
): { quantity: number; shopPack: { totalSellPriceMdl: number } } | null {
  if (stored.productType !== input.productType) return null;
  if (input.productType !== "flyer" && input.productType !== "business_card") return null;
  const d = asRecord(stored.businessCardLineData);
  if (!d || d.pricingSource !== "shop_pack") return null;
  const quantity = typeof d.quantity === "number" ? d.quantity : null;
  const total =
    typeof d.computedTotalSellPriceMdl === "number"
      ? d.computedTotalSellPriceMdl
      : typeof d.totalSellPriceMdl === "number"
        ? d.totalSellPriceMdl
        : null;
  const cardsPerSheet = typeof d.cardsPerSheet === "number" ? d.cardsPerSheet : 0;
  if (quantity == null || total == null) return null;
  const paperId = stored.sheetPaperId ?? asRecord(d.paperSnapshot)?.id ?? null;
  if (input.sheetPaperId != null && input.sheetPaperId !== paperId) return null;
  if (input.cardSides != null && input.cardSides !== d.sides) return null;
  const preset = typeof d.presetId === "string" ? d.presetId : "custom";
  if (input.cardPresetId != null && input.cardPresetId !== preset) return null;
  if (preset === "custom") {
    const same = (a: number | null | undefined, b: unknown) => a == null || (typeof b === "number" && Math.abs(a - b) < 0.001);
    if (!same(input.cardTrimWidthCm, d.cardTrimWidthCm) || !same(input.cardTrimHeightCm, d.cardTrimHeightCm)) return null;
  }
  if (input.flyerLamination !== undefined) {
    const storedLam = asRecord(d.flyerLamination)?.finish ?? asRecord(d.shopPrint)?.lamination ?? null;
    if ((input.flyerLamination ?? null) !== (storedLam ?? null)) return null;
  }
  // The wizard shows a shop run rounded up to whole sheets: that is still the buyer's run.
  const roundedUp = cardsPerSheet > 0 ? Math.ceil(quantity / cardsPerSheet) * cardsPerSheet : quantity;
  if (input.quantity != null && input.quantity !== quantity && input.quantity !== roundedUp) return null;
  return { quantity, shopPack: { totalSellPriceMdl: total } };
}
