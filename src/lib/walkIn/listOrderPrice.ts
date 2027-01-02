import { isWalkInPrintRecord, parkedPhotos } from "@/lib/shop/photoLineRecord";

interface PricedLine {
  productType: string;
  manualUnitPriceMdl?: number | null;
  files: readonly { copies: number }[];
}

const near = (a: number | null, b: number | null): boolean => a != null && b != null && Math.abs(a - b) < 0.05;

const pricedLine = (r: { input: { productType: string; files: readonly { copies: number }[] }; manualUnitPriceMdl?: number | null }): PricedLine => ({
  productType: r.input.productType,
  files: r.input.files,
  manualUnitPriceMdl: r.manualUnitPriceMdl,
});

/** Lei of an order of paper lines that all have a price per copy; null when one has none or is another product. */
function paperSum(lines: readonly PricedLine[]): number | null {
  let sum = 0;
  for (const l of lines) {
    if (l.productType !== "paper_print" || l.manualUnitPriceMdl == null) return null;
    sum += l.manualUnitPriceMdl * l.files.reduce((n, f) => n + f.copies, 0);
  }
  return Math.round(sum * 100) / 100;
}

/**
 * Price of an order with lines at the price list (`listPrice.ts`) after a staff
 * edit. An order price that is just the sum of its lines follows them, and goes
 * empty when a line is left without a price, and is their sum again once photos
 * of a size off the list have one. Typed in this edit, set earlier by
 * the staff or sent as another figure: kept.
 */
export function followListPrice(p: {
  price: number | null;
  typed: boolean;
  resolved: readonly { input: { productType: string; files: readonly { copies: number }[] }; manualUnitPriceMdl?: number | null }[];
  stored: { price: number | null; lines: readonly (PricedLine & { shopLineData: unknown })[] };
}): number | null {
  const { price, stored } = p;
  if (price == null && stored.price == null && !p.typed && stored.lines.some((l) => l.manualUnitPriceMdl == null && parkedPhotos(l.shopLineData).length > 0)) {
    return paperSum(p.resolved.map(pricedLine));
  }
  if (price == null || p.typed || !stored.lines.some((l) => isWalkInPrintRecord(l.shopLineData))) return price;
  if (!near(stored.price, paperSum(stored.lines))) return price;
  const now: PricedLine[] = p.resolved.map(pricedLine);
  const priced: number | null = paperSum(now.filter((l) => l.productType === "paper_print" && l.manualUnitPriceMdl != null));
  return near(price, stored.price) || near(price, priced) ? (now.every((l) => l.productType === "paper_print") ? paperSum(now) : price) : price;
}
