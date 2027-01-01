import { printStaffSummaryRu } from "@/lib/shop/printLine";
import { isMagnetItem, isShopPrintQuote, photoLineKind } from "@/lib/storefront/printPrices";
import { psProduct } from "@/lib/storefront/printShop/config";

/** Number for a size label: «14.8» → «14,8» (Russian decimal comma). */
function cmRu(raw: string): string {
  const n = Number(raw.replace(",", "."));
  if (!Number.isFinite(n)) return raw;
  return String(Math.round(n * 10) / 10).replace(".", ",");
}

/**
 * Human paper format of a paper-print line for the board: «A4» stays as is,
 * a stored custom size «other:21x14.8» becomes «21×14,8 см».
 */
export function paperFormatLabelRu(paperType: string): string {
  const m = /^other:([\d.,]+)x([\d.,]+)$/.exec(paperType);
  if (m) return `${cmRu(m[1])}×${cmRu(m[2])} см`;
  return paperType;
}

/**
 * Staff name of the storefront print-shop product a paper line was ordered
 * as (`OrderLine.shopLineData` of a «Tipografie» line, e.g. a desk calendar →
 * «Календарь настольный на пружине»); null for studio lines and other kinds.
 */
export function shopPaperProductNameRu(shopLineData: unknown): string | null {
  if (shopLineData == null || typeof shopLineData !== "object") return null;
  const d = shopLineData as { kind?: unknown; quote?: unknown };
  if (d.kind !== "sheetShop" || d.quote == null || typeof d.quote !== "object") return null;
  const productId = (d.quote as { product?: unknown }).product;
  if (typeof productId !== "string") return null;
  return psProduct(productId)?.staffRu ?? null;
}

/**
 * Photo magnets of a photo line (`shopLineData.kind = "print"`): every file a
 * magnet → «Фотомагниты · 10×15 см · мат»; some of them → the format and which ones
 * («10×15 см + Фотомагниты: 3 шт. (10×15 мат ×3)»). Null for other lines.
 */
function magnetLineLabelRu(format: string, shopLineData: unknown): string | null {
  if (shopLineData == null || typeof shopLineData !== "object") return null;
  const d = shopLineData as { kind?: unknown; quote?: unknown };
  if (d.kind !== "print" || !isShopPrintQuote(d.quote) || d.quote.mode !== "photo") return null;
  const kind = photoLineKind(d.quote);
  if (kind === "photo") return null;
  // Several sizes on the line («mixed»): the full list instead of the bare word.
  if (format === "mixed") return printStaffSummaryRu(d.quote);
  if (kind === "magnet") {
    const finishes = new Set(d.quote.items.map((i) => i.finish));
    // Glossy and matte on one line: how many of each.
    if (finishes.size > 1) return printStaffSummaryRu(d.quote);
    return `Фотомагниты · ${format} · ${finishes.has("matte") ? "мат" : "глянец"}`;
  }
  return `${format} + ${printStaffSummaryRu({ ...d.quote, items: d.quote.items.filter(isMagnetItem) })}`;
}

/** «двусторонняя» of a document line: a `File` row has no column for it. Some of the files only: how many. */
function duplexLabelRu(shopLineData: unknown): string | null {
  const d = shopLineData as { kind?: unknown; quote?: unknown } | null | undefined;
  if (d?.kind !== "print" || !isShopPrintQuote(d.quote) || d.quote.mode !== "doc") return null;
  const two: number = d.quote.items.filter((i) => i.sides === "two").length;
  return two === 0 ? null : two === d.quote.items.length ? "двусторонняя" : `двусторонних файлов: ${two}`;
}

/**
 * Board label of a paper-print line: the storefront product name with the
 * format («Календарь настольный на пружине · 21×14,8 см»), photo magnets
 * named, a duplex document («A4 · двусторонняя»), or the format alone.
 */
export function paperLineLabelRu(paperType: string, shopLineData?: unknown): string {
  const format = paperFormatLabelRu(paperType);
  const magnets = magnetLineLabelRu(format, shopLineData);
  if (magnets) return magnets;
  const product = shopPaperProductNameRu(shopLineData);
  return [product, format, duplexLabelRu(shopLineData)].filter(Boolean).join(" · ");
}
