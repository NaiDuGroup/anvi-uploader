/**
 * Storefront order in the staff wizard: each row starts at the price the buyer
 * saw on anvi.md (`OrderLine.shopLineData`), shown in the row's price field,
 * until the staff change what the row is (`shopPriceSignature`). Pure.
 */
import { isManualUnitPriceType } from "@/lib/orderLines/manualLinePrice";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Price field text of a row: per piece for paper / mug / notebook / pen, else the line total. */
export function shopRowPriceStr(productType: string, rowTotalMdl: number, copies: number): string | null {
  if (!Number.isFinite(rowTotalMdl) || rowTotalMdl < 0) return null;
  if (isManualUnitPriceType(productType)) {
    if (!(copies > 0)) return null;
    return String(round2(rowTotalMdl / copies));
  }
  return String(round2(rowTotalMdl));
}

/** A row at the buyer's price: the price field text and the exact row total. */
export interface ShopRowPrice {
  price: string;
  /** The buyer's row total as sold (a per-piece price × pieces may be off by a ban). */
  total: number;
}

/**
 * Shop price of each wizard row of one stored line (slot id → price). One row: the line total. Several rows (a photo / document set, one
 * row per file): each file's own price from `printItems`, matched by key, else
 * by name; nothing when a file has no price. Not a shop line: empty.
 */
export function shopRowPrices(
  line: {
    productType: string;
    shopLineData?: unknown;
    files: readonly { id: string; fileName: string; fileUrl?: string | null }[];
  },
  rows: readonly { slotId: string; fileId: string | null; copies: number }[],
): Map<string, ShopRowPrice> {
  const out = new Map<string, ShopRowPrice>();
  const d = line.shopLineData;
  if (d == null || typeof d !== "object" || rows.length === 0) return out;
  const data = d as { total?: unknown; printItems?: unknown };
  if (typeof data.total !== "number") return out;
  if (rows.length === 1) {
    const s = shopRowPriceStr(line.productType, data.total, rows[0]!.copies);
    if (s != null) out.set(rows[0]!.slotId, { price: s, total: round2(data.total) });
    return out;
  }
  const items = Array.isArray(data.printItems)
    ? (data.printItems as unknown[]).flatMap((x) => {
        const it = x as { total?: unknown; fileKey?: unknown; fileName?: unknown } | null;
        return it && typeof it.total === "number"
          ? [{ total: it.total, fileKey: typeof it.fileKey === "string" ? it.fileKey : null, fileName: typeof it.fileName === "string" ? it.fileName : null }]
          : [];
      })
    : [];
  const fileById = new Map(line.files.map((f) => [f.id, f]));
  const used = new Set<number>();
  const found = new Map<string, number>();
  for (const r of rows) {
    const f = r.fileId ? fileById.get(r.fileId) : undefined;
    if (!f) return out;
    let k = items.findIndex((it, i) => !used.has(i) && it.fileKey != null && it.fileKey === f.fileUrl);
    if (k === -1) k = items.findIndex((it, i) => !used.has(i) && it.fileName === f.fileName);
    if (k === -1) return out;
    used.add(k);
    found.set(r.slotId, items[k]!.total);
  }
  for (const r of rows) {
    const total = found.get(r.slotId)!;
    const s = shopRowPriceStr(line.productType, total, r.copies);
    if (s == null) return new Map();
    out.set(r.slotId, { price: s, total: round2(total) });
  }
  return out;
}

/** Row fields that do not change what is sold: artwork, layouts, snapshots, the price itself. */
const NOT_PRICED_KEYS: ReadonlySet<string> = new Set([
  "linePriceStr",
  "mugLayoutData",
  "notebookLayoutData",
  "penLayoutData",
  "mugProductSnapshot",
  "notebookProductSnapshot",
  "penProductSnapshot",
  "zoneFiles",
  "rowZoneId",
  "designId",
  "bcBackFile",
  "bcBackExistingFile",
  "bcBackReuse",
  "bcStored",
  "lfCanvasEdge",
  // Only the state of the eyelet question; the finishing itself (`lfExtras`) counts.
  "lfEyeletsPick",
]);

/**
 * What a row sells (item, quantity, paper, size, options…) as one string: the
 * shop price stays while it does not change. Artwork and layouts do not count.
 */
export function shopPriceSignature(row: object): string {
  const keys = Object.keys(row)
    .filter((k) => !NOT_PRICED_KEYS.has(k))
    .sort();
  return JSON.stringify(keys.map((k) => [k, (row as Record<string, unknown>)[k] ?? null]));
}
