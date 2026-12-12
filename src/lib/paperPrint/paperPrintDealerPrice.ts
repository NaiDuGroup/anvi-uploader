import { isRegularSheetPaper } from "@/lib/businessCard/a3NativePaper";

/**
 * Dealer price of a «Печать на бумаге» (`paper_print`) line from the paper
 * price list — the same rule as the sheet products (flyers, the storefront
 * «perSheet» pricing, «A6 = A4 / 4»): the dealer price per printed side of an
 * A4+ sheet (`sheet_papers.dealer_price_per_sheet`) × the sides printed, the
 * pieces of one format sharing a sheet.
 *
 * A `paper_print` line names no paper, so it is priced on the plain paper:
 * the lightest active regular (A4+, not sticker, not A3+-only) paper with a
 * dealer price. Anything the price list does not cover stays unpriced (null →
 * «Цену назначит студия»): black & white, A3 and larger, custom sizes, no
 * paper with a dealer price.
 *
 * Client-safe (the dealer wizard shows the same figure).
 */

/** Pieces of a paper format on one A4+ sheet (22.5 × 32 cm). Formats not listed are not priced. */
export const PAPER_PRINT_PIECES_PER_SHEET: Readonly<Record<string, number>> = {
  A4: 1,
  A5: 2,
  A6: 4,
};

export interface PaperPrintPricePaper {
  id: string;
  name: string;
  gsm: number | null;
  sheetWidthCm: number | string | { toString(): string };
  sheetHeightCm: number | string | { toString(): string };
  dealerPricePerSheet: number;
  isActive: boolean;
  sortOrder: number;
}

export interface PaperPrintPriceFile {
  copies: number;
  color: string;
  paperType?: string | null;
  pageCount?: number | null;
}

/** Paper weight: the recorded gsm, else the «… 105gr» in the name; null when unknown. */
function paperWeight(p: Pick<PaperPrintPricePaper, "gsm" | "name">): number | null {
  if (p.gsm != null && p.gsm > 0) return p.gsm;
  const m = /(?<![0-9])([1-4]\d{2})\s?(?:g|г)/i.exec(p.name);
  return m ? Number(m[1]) : null;
}

/**
 * Paper a dealer's `paper_print` line is priced on: the lightest active
 * regular paper with a dealer price (unknown weight last, then catalog order).
 */
export function pickPaperPrintDealerPaper<P extends PaperPrintPricePaper>(papers: readonly P[]): P | null {
  const usable = papers.filter(
    (p) => p.isActive && p.dealerPricePerSheet > 0 && isRegularSheetPaper(p),
  );
  if (usable.length === 0) return null;
  return [...usable].sort((a, b) => {
    const wa = paperWeight(a) ?? Number.POSITIVE_INFINITY;
    const wb = paperWeight(b) ?? Number.POSITIVE_INFINITY;
    if (wa !== wb) return wa - wb;
    return a.sortOrder - b.sortOrder;
  })[0]!;
}

/**
 * Dealer total of a `paper_print` line (MDL), or null when any file is not
 * covered by the price list (black & white, a format other than A4 / A5 / A6,
 * no paper) — the studio prices the line then.
 */
export function paperPrintDealerLineTotalMdl(
  files: readonly PaperPrintPriceFile[],
  paper: Pick<PaperPrintPricePaper, "dealerPricePerSheet"> | null,
): number | null {
  if (!paper || !(paper.dealerPricePerSheet > 0) || files.length === 0) return null;
  // Pieces of one format share sheets across the files of the line (two A6 files ×1 = one sheet side).
  const piecesByFormat = new Map<string, number>();
  for (const f of files) {
    if (f.color !== "color") return null;
    const format = f.paperType ?? "";
    if (!PAPER_PRINT_PIECES_PER_SHEET[format]) return null;
    const copies = Number.isFinite(f.copies) ? Math.max(0, Math.floor(f.copies)) : 0;
    const pages = f.pageCount != null && f.pageCount > 0 ? Math.floor(f.pageCount) : 1;
    if (copies <= 0) return null;
    // Sides printed: every page of every copy.
    piecesByFormat.set(format, (piecesByFormat.get(format) ?? 0) + copies * pages);
  }
  let total = 0;
  for (const [format, pieces] of piecesByFormat) {
    total += Math.ceil(pieces / PAPER_PRINT_PIECES_PER_SHEET[format]!) * paper.dealerPricePerSheet;
  }
  return total > 0 ? Math.round(total * 100) / 100 : null;
}
