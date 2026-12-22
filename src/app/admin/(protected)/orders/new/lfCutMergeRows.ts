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
import { lfContourCutGeometry } from "@/lib/largeFormat/lfContourCut";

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
  /**
   * Edit: the stored line the row was loaded from (null / absent = a new row).
   * Rows of DIFFERENT stored lines never merge — an unchanged edit keeps the
   * order's lines as they are.
   */
  sourceOrderLineId?: string | null;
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

/**
 * The cut as chosen (shape, radius, inset, outline) — never the derived numbers
 * a hydrated stored blob may carry (frames, metres, fee), so merging does not
 * depend on prices. Defaults applied, so «radius 3» and «radius omitted (3)» match.
 */
function stableCutKey(cut: LfContourCutInput): string {
  const g = lfContourCutGeometry(cut);
  return JSON.stringify([g.shape, g.radiusMm, g.insetMm, cut.outline === true]);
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
  // A dealer's preset id does not price the line (billed per metre, `lfSizePresetIdForPricing`):
  // merged like a custom size.
  const presetId = a.lfCustomerType === "dealer" ? null : a.lfSizePresetId;
  if (a.giftSet || a.linePriceStr.trim() !== "" || presetId || a.lfExtras) return null;
  const sel = a.lfSelectionValue ?? (a.lfMaterialId ? `material:${a.lfMaterialId}` : null);
  const w = cmOf(a.lfPrintWidthCmStr);
  const h = cmOf(a.lfPrintHeightCmStr);
  if (!sel || w == null || h == null || lfCutRowCopies(a.copiesStr) == null) return null;
  return [sel, w, h, a.lfCustomerType, a.designId ?? "", stableCutKey(a.lfContourCut)].join("|");
}

/**
 * Rows that are one cut line: row id → ids of every row of its line, in row
 * order (the first is the line's «leader»). Only lines of 2+ rows are listed.
 *
 * - rows of one stored line with the same settings stay one line;
 * - rows of DIFFERENT stored lines never merge (an unchanged edit keeps the lines);
 * - a new row joins the first stored line with the same settings (add file D to
 *   a cut line), else new rows with the same settings form one new line.
 */
export function lfCutMergeGroups(rows: readonly LfCutMergeRow[]): Map<string, string[]> {
  /** `stored:<lineId>|key` or `new|key` → row ids. */
  const byGroup = new Map<string, string[]>();
  /** Settings key → the first stored group with these settings. */
  const firstStoredByKey = new Map<string, string>();
  const newRows: { id: string; key: string }[] = [];
  for (const r of rows) {
    const key = lfCutMergeKey(r);
    if (key == null) continue;
    const lineId = r.sourceOrderLineId ?? null;
    if (lineId == null) {
      newRows.push({ id: r.id, key });
      continue;
    }
    const gk = `stored:${lineId}|${key}`;
    const ids = byGroup.get(gk);
    if (ids) ids.push(r.id);
    else byGroup.set(gk, [r.id]);
    if (!firstStoredByKey.has(key)) firstStoredByKey.set(key, gk);
  }
  for (const n of newRows) {
    const gk = firstStoredByKey.get(n.key) ?? `new|${n.key}`;
    const ids = byGroup.get(gk);
    if (ids) ids.push(n.id);
    else byGroup.set(gk, [n.id]);
  }
  const order = new Map(rows.map((r, i) => [r.id, i]));
  const out = new Map<string, string[]>();
  for (const ids of byGroup.values()) {
    if (ids.length < 2) continue;
    ids.sort((a, b) => order.get(a)! - order.get(b)!);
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
