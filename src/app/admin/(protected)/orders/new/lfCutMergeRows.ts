/**
 * «Резка по контуру» in the admin order wizard: rows with several artworks of
 * ONE sticker run are ONE order line (owner decision 2026-12). Every dropped
 * file is its own wizard row; large-format cut rows with the same line
 * settings (material, size, cut, price tier) are sent as one line: the files
 * keep their own copies (A × 60, B × 40), the line quantity is the total
 * (100) and the cut fee / minimum is charged once — the workshop prints them
 * on the same frames anyway. Non-cut large-format rows stay one line per file.
 */
import type { LfContourCutInput } from "@/lib/largeFormat/lfContourCutTypes";

/** The row fields the merge looks at (a subset of the wizard's `SlotAssign`). */
export interface LfCutMergeAssign {
  productType: string;
  copiesStr: string;
  linePriceStr: string;
  lfMaterialId: string | null;
  lfSelectionValue: string | null;
  lfPrintWidthCmStr: string;
  lfPrintHeightCmStr: string;
  lfCustomerType: string;
  lfSizePresetId: string | null;
  lfContourCut?: LfContourCutInput | null;
  lfExtras?: unknown;
  designId?: string | null;
  giftSet?: unknown;
}

export interface LfCutMergeRow {
  id: string;
  /** «Пакет файлов» row: already one line of its own, never merged. */
  bulk: boolean;
  assign: LfCutMergeAssign | undefined;
}

/** Whole copies of a row («60»), null when invalid — the same rule as the wizard's `parseAdminCopiesInput`. */
export function lfCutRowCopies(copiesStr: string): number | null {
  if (!/^\d+$/.test(copiesStr)) return null;
  const n = parseInt(copiesStr, 10);
  return n >= 1 && n <= 1_000_000 ? n : null;
}

function cmOf(s: string): number | null {
  const n = parseFloat(s.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Same JSON for the same cut whatever the key order. */
function stableCutKey(cut: LfContourCutInput): string {
  const rec = cut as unknown as Record<string, unknown>;
  return JSON.stringify(Object.keys(rec).sort().map((k) => [k, rec[k] ?? null]));
}

/**
 * Line settings two cut rows must share to be one line; null = the row is not
 * merged (not a cut row, a «Пакет файлов» row, a manual price, a size preset,
 * storefront extras, a set, or size / copies not filled in yet).
 */
export function lfCutMergeKey(row: LfCutMergeRow): string | null {
  const a = row.assign;
  if (!a || row.bulk) return null;
  if (a.productType !== "large_format_print" || !a.lfContourCut) return null;
  if (a.giftSet || a.linePriceStr.trim() !== "" || a.lfSizePresetId || a.lfExtras) return null;
  const sel = a.lfSelectionValue ?? (a.lfMaterialId ? `material:${a.lfMaterialId}` : null);
  const w = cmOf(a.lfPrintWidthCmStr);
  const h = cmOf(a.lfPrintHeightCmStr);
  if (!sel || w == null || h == null || lfCutRowCopies(a.copiesStr) == null) return null;
  return [sel, w, h, a.lfCustomerType, a.designId ?? "", stableCutKey(a.lfContourCut)].join("|");
}

/**
 * Rows that are one cut line: row id → ids of every row of its line, in row
 * order (the first is the line's «leader»). Only lines of 2+ rows are listed.
 */
export function lfCutMergeGroups(rows: readonly LfCutMergeRow[]): Map<string, string[]> {
  const byKey = new Map<string, string[]>();
  for (const r of rows) {
    const key = lfCutMergeKey(r);
    if (key == null) continue;
    const ids = byKey.get(key);
    if (ids) ids.push(r.id);
    else byKey.set(key, [r.id]);
  }
  const out = new Map<string, string[]>();
  for (const ids of byKey.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) out.set(id, ids);
  }
  return out;
}

/** Pieces of a merged cut line: the sum of its rows' copies. */
export function lfCutGroupQuantity(
  memberIds: readonly string[],
  assignBySlot: Readonly<Record<string, { copiesStr: string } | undefined>>,
): number {
  return memberIds.reduce((sum, id) => sum + (lfCutRowCopies(assignBySlot[id]?.copiesStr ?? "") ?? 0), 0);
}

/**
 * The line total shown on each row of a merged line: shares by pieces, in
 * bani, the rounding rest on the first row — they add up to the line total.
 */
export function allocateLineTotalByQuantity(totalMdl: number, quantities: readonly number[]): number[] {
  const totalBani = Math.round(totalMdl * 100);
  const sumQ = quantities.reduce((s, q) => s + Math.max(0, q), 0);
  if (quantities.length === 0) return [];
  if (sumQ <= 0) return quantities.map((_, i) => (i === 0 ? totalBani / 100 : 0));
  const shares = quantities.map((q) => Math.floor((totalBani * Math.max(0, q)) / sumQ));
  const rest = totalBani - shares.reduce((s, v) => s + v, 0);
  shares[0]! += rest;
  return shares.map((b) => b / 100);
}
