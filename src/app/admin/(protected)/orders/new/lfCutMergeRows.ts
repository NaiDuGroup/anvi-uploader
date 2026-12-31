/**
 * «Резка по контуру» in the admin order wizard: rows with several artworks of
 * ONE sticker run are ONE order line (owner decision 2026-12). Every dropped
 * file is its own wizard row; large-format cut rows with the same line
 * settings (material, size, cut, price tier) are sent as one line: the files
 * keep their own copies (A × 60, B × 40), the line quantity is the total
 * (100) and the cut fee / minimum is charged once — the workshop prints them
 * on the same frames anyway. A «Пакет файлов» row is one of those rows, with
 * the pieces of all its files. Non-cut large-format rows stay one line per file
 * (or per pack).
 *
 * Edit: a stored line that had no cut when the order was loaded and gets it now
 * is priced like a new row — six stored rows ticked in an edit are one line of
 * six, as in a new order (#12559 paid six minimums instead of one). Lines that
 * were already cut stay as the order has them; a line whose work started gets
 * no new pieces — the workshop would not see them.
 */
import type { LfContourCutInput } from "@/lib/largeFormat/lfContourCutTypes";
import { lfContourCutGeometry, storedLfContourCutInput } from "@/lib/largeFormat/lfContourCut";
import { parseLargeFormatLineData } from "@/lib/largeFormat/parseLargeFormatLineData";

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

/** What a stored line was when the order was opened (or last refused a save, `LF_CUT_LINES_STARTED_CODE`). */
export interface LfCutSourceLine {
  /** It already had «Резка по контуру». */
  cut: boolean;
  /** Its work started, or it waits for a layout: its files never move to another line, nor others' to it. */
  started: boolean;
  /** Storefront order: a cart line of the buyer, its rows never move to another line. */
  shop?: true;
  /**
   * «Нужен макет»: how many files the line had. A new file may take the place
   * of one removed from it — the fix the line waits for, not an extra piece.
   */
  layoutFiles?: number;
}

export interface LfCutMergeRow {
  id: string;
  /** Edit: the stored line the row was loaded from (null / absent = a new row). */
  sourceOrderLineId?: string | null;
  /** That line as loaded; absent = nothing is known about it: its rows never leave it. */
  sourceLine?: LfCutSourceLine;
  /** Files on the row («Пакет файлов»); absent = one. Its pieces are `assign.copiesStr`, as on any row. */
  files?: number;
  assign: LfCutMergeAssign | undefined;
}

/** {@link LfCutSourceLine} of a loaded line. An unknown status counts as started. */
export function lfCutSourceLine(
  line: {
    productionStatus?: string | null;
    layoutIssueReason?: string | null;
    largeFormatLineData?: unknown;
    files?: readonly unknown[];
  },
  opts: { shop?: boolean } = {},
): LfCutSourceLine {
  return {
    cut: storedLfContourCutInput(parseLargeFormatLineData(line.largeFormatLineData)?.contourCut) != null,
    started: line.productionStatus !== "WAITING" || line.layoutIssueReason != null,
    ...(opts.shop ? { shop: true as const } : {}),
    ...(line.productionStatus === "NEEDS_LAYOUT" && line.files ? { layoutFiles: line.files.length } : {}),
  };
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
 * merged (not a cut row, a manual price, a size preset, storefront extras, a
 * set, or size / copies not filled in yet).
 */
export function lfCutMergeKey(row: LfCutMergeRow): string | null {
  const a = row.assign;
  if (!a) return null;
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
 * - stored lines that were already cut never merge with each other (an unchanged
 *   edit keeps the lines and the price); neither does a line whose work started;
 * - a new row joins the first such line whose work has not started (add file D
 *   to a cut line), or takes the place of a file removed from a line that waits
 *   for a layout; else new rows with the same settings form one new line;
 * - a stored row given the cut in this edit does the same, together with the new
 *   rows — but it only joins a waiting line: its pieces would be taken for
 *   printed ones.
 * Which stored line the merged line keeps: {@link lfCutGroupLineId}.
 */
export function lfCutMergeGroups(rows: readonly LfCutMergeRow[]): Map<string, string[]> {
  /** `stored:<lineId>|key` or `new|key` → row ids. */
  const byGroup = new Map<string, string[]>();
  const push = (groupKey: string, id: string): void => {
    const ids = byGroup.get(groupKey);
    if (ids) ids.push(id);
    else byGroup.set(groupKey, [id]);
  };
  const filesOf = (r: LfCutMergeRow): number => r.files ?? 1;
  /** Files each stored line still has on its rows, whatever their settings are now. */
  const filesLeft = new Map<string, number>();
  for (const r of rows) {
    if (r.sourceOrderLineId != null) filesLeft.set(r.sourceOrderLineId, (filesLeft.get(r.sourceOrderLineId) ?? 0) + filesOf(r));
  }
  /** Settings key → the first stored group with these settings whose work has not started. */
  const waitingByKey = new Map<string, string>();
  /** Settings key → «Нужен макет» groups with files removed from them in this edit, and how many. */
  const layoutByKey = new Map<string, { groupKey: string; room: number }[]>();
  const looseRows: { row: LfCutMergeRow; key: string }[] = [];
  for (const r of rows) {
    const key = lfCutMergeKey(r);
    if (key == null) continue;
    const lineId = r.sourceOrderLineId ?? null;
    const source = r.sourceLine;
    if (lineId == null || (source && !source.cut && !source.started && !source.shop)) {
      looseRows.push({ row: r, key });
      continue;
    }
    const gk = `stored:${lineId}|${key}`;
    const known: boolean = byGroup.has(gk);
    push(gk, r.id);
    if (known) continue;
    if (!source?.started) {
      if (!waitingByKey.has(key)) waitingByKey.set(key, gk);
    } else if (source.layoutFiles != null) {
      const room = source.layoutFiles - filesLeft.get(lineId)!;
      if (room > 0) layoutByKey.set(key, [...(layoutByKey.get(key) ?? []), { groupKey: gk, room }]);
    }
  }
  for (const { row, key } of looseRows) {
    const replaces =
      row.sourceOrderLineId == null && !waitingByKey.has(key)
        ? layoutByKey.get(key)?.find((l) => l.room >= filesOf(row))
        : undefined;
    if (replaces) replaces.room -= filesOf(row);
    push(waitingByKey.get(key) ?? replaces?.groupKey ?? `new|${key}`, row.id);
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

/**
 * Stored line a cut line is saved as, so it keeps its id, discussion and
 * status: the one that was already cut, else the line of its first stored row.
 * The other stored lines of the group are gone after the save, their files
 * move here. Null = a new line. `taken`: line ids other lines already keep.
 */
export function lfCutGroupLineId(
  rows: readonly Pick<LfCutMergeRow, "sourceOrderLineId" | "sourceLine">[],
  taken: ReadonlySet<string>,
): string | null {
  const stored = rows.filter((r) => r.sourceOrderLineId != null && !taken.has(r.sourceOrderLineId));
  return (stored.find((r) => r.sourceLine?.cut) ?? stored[0])?.sourceOrderLineId ?? null;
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
