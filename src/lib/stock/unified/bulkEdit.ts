import { z } from "zod";
import { mdlPriceSchema } from "@/lib/validations";
import { isStockUnit, StockUnit } from "./kinds";
import { formatQuantity, MAX_STOCK_QUANTITY, readQuantity, type QuantityProblem, type QuantityRead } from "./quantity";

/**
 * Whole-category screens: «Цены» (edit retail / dealer prices of many variants at once)
 * and «Инвентаризация» (count sheet: enter the counted quantity of many variants at once).
 * Client-safe: no Prisma imports.
 */

/** Categories priced on their own screens (per metre / per sheet), left out of «Цены». */
export const PRICE_SCREEN_EXCLUDED_CATEGORIES: readonly string[] = ["roll_media", "sheet_paper"];

const MAX_ROWS = 3000;
const quantitySchema = z.number().finite().min(0).max(MAX_STOCK_QUANTITY);

/** POST /api/admin/stock/prices — only the fields that changed; null clears a price. */
export const stockBulkPriceSchema = z.object({
  updates: z
    .array(
      z
        .object({
          variantId: z.string().uuid(),
          sellPrice: mdlPriceSchema.nullable().optional(),
          dealerPrice: mdlPriceSchema.nullable().optional(),
        })
        .refine((u) => u.sellPrice !== undefined || u.dealerPrice !== undefined, "nothing_to_update"),
    )
    .min(1)
    .max(MAX_ROWS),
});
export type StockBulkPriceBody = z.infer<typeof stockBulkPriceSchema>;

/**
 * POST /api/admin/stock/stocktake — counted quantities plus the book quantity
 * the person saw while counting (`expectedQuantity`), see {@link stocktakeTarget}.
 */
export const stocktakeSchema = z.object({
  note: z.string().trim().max(2000).nullable().optional(),
  counts: z
    .array(
      z.object({
        variantId: z.string().uuid(),
        countedQuantity: quantitySchema,
        expectedQuantity: z.number().finite().min(-MAX_STOCK_QUANTITY).max(MAX_STOCK_QUANTITY),
      }),
    )
    .min(1)
    .max(MAX_ROWS),
});
export type StocktakeBody = z.infer<typeof stocktakeSchema>;

function roundQty(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Balance to set after a count. Orders may take or return stock between the
 * moment a shelf was counted and the moment the sheet is saved; those
 * movements already changed the book balance, so the counted difference is
 * applied on top of the current balance instead of overwriting it.
 */
export function stocktakeTarget(current: number, counted: number, expected: number): number {
  return Math.max(0, roundQty(current + (counted - expected)));
}

/** Retail / dealer markup over cost in whole percent; null when either side is unknown. */
export function markupPercent(price: number | null, cost: number | null): number | null {
  if (price == null || cost == null || cost <= 0) return null;
  return Math.round(((price - cost) / cost) * 100);
}

/** Change a price by `percent` and round to whole lei (`step` = 1) or to `step` lei. */
export function adjustPrice(price: number, percent: number, step: number = 1): number {
  const raw: number = price * (1 + percent / 100);
  const s: number = step > 0 ? step : 1;
  return Math.max(0, Math.round(raw / s) * s);
}

// ─── CSV (opens in Excel; «;» because ro/ru Excel expects it) ────────────────

const CSV_SEPARATOR = ";";

function csvCell(value: string | number | null | undefined): string {
  const s: string = value == null ? "" : String(value);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV text with a BOM so Excel reads Cyrillic correctly. */
export function buildCsv(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return "﻿" + rows.map((r) => r.map(csvCell).join(CSV_SEPARATOR)).join("\r\n") + "\r\n";
}

/** Parse CSV saved by Excel (separator «;», «,» or tab — guessed from the first line). */
export function parseCsv(text: string): string[][] {
  const src: string = text.replace(/^﻿/, "");
  const firstLine: string = src.split(/\r?\n/, 1)[0] ?? "";
  const counts: [string, number][] = [";", ",", "\t"].map((sep) => [sep, firstLine.split(sep).length]);
  counts.sort((a, b) => b[1] - a[1]);
  const sep: string = counts[0]![0];

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch: string = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/**
 * Counted quantities from an uploaded count sheet: the column whose header is
 * the SKU and the column of the count. Returns `sku → raw counted text` for
 * rows where the count cell is filled in.
 */
export function countsFromCsv(
  rows: readonly (readonly string[])[],
  headers: { sku: readonly string[]; counted: readonly string[] },
): Map<string, string> | null {
  if (rows.length === 0) return null;
  const norm = (s: string): string => s.trim().toLowerCase();
  const head: string[] = rows[0]!.map(norm);
  const skuCol: number = head.findIndex((h) => headers.sku.map(norm).includes(h));
  const countCol: number = head.findIndex((h) => headers.counted.map(norm).includes(h));
  if (skuCol < 0 || countCol < 0) return null;
  const out = new Map<string, string>();
  for (const r of rows.slice(1)) {
    const sku: string = (r[skuCol] ?? "").trim();
    const counted: string = (r[countCol] ?? "").trim();
    if (sku && counted) out.set(sku, counted);
  }
  return out;
}

export type StocktakeImport = {
  /** Rows to fill in: the count normalised for the field (`"20,00"` → `"20"`). */
  counts: { variantId: string; text: string }[];
  /** SKUs from the file that are not on the sheet. */
  unknownSkus: string[];
  /** Rows left out because the count is not a valid quantity for the unit — never guessed. */
  rejected: { sku: string; text: string; problem: QuantityProblem }[];
};

/**
 * Match `sku → counted text` from an uploaded sheet to the count-sheet rows.
 * Each count is read strictly for the row's unit (see `readQuantity`): Excel's
 * «20,00» is 20, «1,250» m is 1.25; «1.5» pcs, «-5» or «abc» are rejected
 * and listed instead of being loaded as a different number.
 */
export function stocktakeImport(
  found: ReadonlyMap<string, string>,
  rows: readonly Pick<StocktakeRowJson, "variantId" | "sku" | "unit">[],
): StocktakeImport {
  const bySku = new Map(rows.map((r) => [r.sku.toLowerCase(), r]));
  const out: StocktakeImport = { counts: [], unknownSkus: [], rejected: [] };
  for (const [sku, text] of found) {
    const r = bySku.get(sku.toLowerCase());
    if (!r) {
      out.unknownSkus.push(sku);
      continue;
    }
    const unit: StockUnit = isStockUnit(r.unit) ? r.unit : StockUnit.Pieces;
    const read: QuantityRead = readQuantity(text, unit, { allowZero: true });
    if (read.kind === "ok") out.counts.push({ variantId: r.variantId, text: formatQuantity(read.value) });
    else if (read.kind === "invalid") out.rejected.push({ sku: r.sku, text, problem: read.problem });
  }
  return out;
}

/** One line of the count sheet (GET /api/admin/stock/stocktake). */
export type StocktakeRowJson = {
  variantId: string;
  categoryCode: string;
  categoryNameRo: string;
  categoryNameRu: string;
  categoryNameEn: string;
  unit: string;
  itemSku: string;
  nameRo: string;
  nameRu: string;
  nameEn: string;
  /** Variant label (colour / size); null for a single plain variant. */
  label: string | null;
  sku: string;
  /** Item photo (public URL), null when none. */
  imagePublicUrl: string | null;
  stockQuantity: number;
  isActive: boolean;
};
