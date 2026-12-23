/**
 * Sticker «Пакет файлов» row of the order wizard: copies and size read from
 * the picked paths, and the copies of a stored pooled line. Pure.
 */
import { stickerCopiesFromPath, stickerSheetsFromPath, stickerSizeFromPath } from "@/lib/stickerSheet/stickerSheetFiles";
import { stickerSheetsFromCopies, type StickerSheetFormat } from "@/lib/stickerSheet/stickerSheet";

/** Copies of each picked file from its path (file name first, then folders); unread → 1, flagged. */
export function pooledCopiesFromPaths(paths: readonly string[]): { copies: number[]; guessed: boolean[] } {
  const read = paths.map((p) => stickerCopiesFromPath(p));
  return { copies: read.map((r) => r?.copies ?? 1), guessed: read.map((r) => r == null) };
}

/**
 * Whole sheets of each picked file from its path («5 foi A4», «5 листов»):
 * `any` = at least one name states sheets (the pack is then counted «листов»;
 * a file that states none gets 1 sheet, flagged). `format`: the sheet the
 * names state when they all agree — A4 → A4+ (two A4 halves on one A3+ page),
 * A3 → A3+; null when none states one or they disagree.
 */
export function pooledSheetsFromPaths(paths: readonly string[]): {
  any: boolean;
  sheets: number[];
  guessed: boolean[];
  format: StickerSheetFormat | null;
} {
  const read = paths.map((p) => stickerSheetsFromPath(p));
  const formats = new Set(read.flatMap((r) => (r?.format ? [r.format] : [])));
  const only = formats.size === 1 ? [...formats][0]! : null;
  return {
    any: read.some((r) => r != null),
    sheets: read.map((r) => r?.sheets ?? 1),
    guessed: read.map((r) => r == null),
    format: only === "A4" ? "A4+" : only === "A3" ? "A3+" : null,
  };
}

/**
 * «Листов» pack: the whole sheets of stored files from their pieces (`copies`
 * ÷ the design's count per sheet, rounded up, at least 1). `perSheetOf(i)`:
 * stickers of file i's size on one sheet of the line's format (0 = does not fit → 1 sheet).
 */
export function pooledSheetsFromStored(
  files: ReadonlyArray<{ copies?: number | null }>,
  perSheetOf: (index: number) => number,
): number[] {
  return files.map((f, i) => Math.max(1, stickerSheetsFromCopies(f.copies, perSheetOf(i))));
}

/**
 * «Листов» pack: each file's pieces = its sheets × its count per sheet (a size
 * that does not fit, 0 per sheet: its sheets, so the row stays countable).
 */
export function pooledCopiesFromSheets(sheets: readonly number[], perSheetOf: (index: number) => number): number[] {
  return sheets.map((n, i) => {
    const sh = Number.isInteger(n) && n >= 1 ? n : 1;
    const per = perSheetOf(i);
    return per > 0 ? sh * per : sh;
  });
}

/**
 * The sticker size the names state, when every path that states one states
 * the same (± 0.05 mm); null when none does or they disagree.
 */
export function pooledSizeFromPaths(paths: readonly string[]): { widthMm: number; heightMm: number } | null {
  let found: { widthMm: number; heightMm: number } | null = null;
  for (const p of paths) {
    const sz = stickerSizeFromPath(p);
    if (!sz) continue;
    if (!found) found = sz;
    else if (Math.abs(found.widthMm - sz.widthMm) > 0.05 || Math.abs(found.heightMm - sz.heightMm) > 0.05) return null;
  }
  return found;
}

/** Name shown in the pooled table: the file with its folder («folder/name.jpg»). */
export function pooledPathTail(path: string): string {
  const parts = path.split(/[/\\]/).filter(Boolean);
  return parts.slice(-2).join("/") || path;
}

/** Copies list with one file's copies set (others default 1); the file is no longer «to check». */
export function withPooledCopies(
  count: number,
  copies: readonly number[] | undefined,
  guessed: readonly boolean[] | undefined,
  index: number,
  value: number,
): { copies: number[]; guessed: boolean[] } {
  const c = Array.from({ length: count }, (_, i) => copies?.[i] ?? 1);
  const g = Array.from({ length: count }, (_, i) => guessed?.[i] === true);
  if (index >= 0 && index < count && Number.isInteger(value) && value >= 1) {
    c[index] = value;
    g[index] = false;
  }
  return { copies: c, guessed: g };
}

/** A design's own sticker size (mm, as ordered; a circle: its diameter both ways). */
export interface PooledSize {
  widthMm: number;
  heightMm: number;
}

const SAME_MM = 0.05;

export function samePooledSize(a: PooledSize | null | undefined, b: PooledSize | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return Math.abs(a.widthMm - b.widthMm) <= SAME_MM && Math.abs(a.heightMm - b.heightMm) <= SAME_MM;
}

/**
 * Own size of each picked file from its path (`stickerSizeFromPath`), against
 * the row size: a file that states no size, or the row's, follows the row
 * (null). `rowSize`: what the row takes — the size every stating file agrees
 * on, else the one stated by the most files (first on a tie); null when no
 * path states a size (the row keeps its own).
 */
export function pooledSizesFromPaths(paths: readonly string[]): { sizes: (PooledSize | null)[]; rowSize: PooledSize | null } {
  const read = paths.map((p) => stickerSizeFromPath(p));
  const counts: Array<{ size: PooledSize; n: number }> = [];
  for (const r of read) {
    if (!r) continue;
    const hit = counts.find((c) => samePooledSize(c.size, r));
    if (hit) hit.n += 1;
    else counts.push({ size: r, n: 1 });
  }
  if (counts.length === 0) return { sizes: read.map(() => null), rowSize: null };
  const rowSize = counts.reduce((best, c) => (c.n > best.n ? c : best), counts[0]!).size;
  return { sizes: read.map((r) => (r && !samePooledSize(r, rowSize) ? r : null)), rowSize };
}

/**
 * «10×9» / «10x9» / «10 x 9,5» / «10*9» (cm) → mm; a single number is a square
 * (a circle's diameter). Null when not a size of 0.9–42 cm.
 */
export function parsePooledSizeCm(raw: string): PooledSize | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(?:[x×х*\s]\s*(\d+(?:[.,]\d+)?))?\s*(?:см|cm)?\s*$/i.exec(raw);
  if (!m) return null;
  const w = Number.parseFloat(m[1]!.replace(",", ".")) * 10;
  const h = m[2] != null ? Number.parseFloat(m[2].replace(",", ".")) * 10 : w;
  const ok = (v: number) => Number.isFinite(v) && v >= 9 - 1e-9 && v <= 420 + 1e-9;
  return ok(w) && ok(h) ? { widthMm: Math.round(w * 10) / 10, heightMm: Math.round(h * 10) / 10 } : null;
}

/** «10×9» / «6,5» (cm) of a size in mm, as the table shows it (a circle by its diameter). */
export function pooledSizeCmText(size: PooledSize, circle: boolean): string {
  const cm = (mm: number) => String(Math.round(mm) / 10).replace(".", ",");
  return circle ? cm(size.widthMm) : `${cm(size.widthMm)}×${cm(size.heightMm)}`;
}

/** Own sizes with one file's size set (null when it is the row size: it follows the row again). */
export function withPooledSize(
  count: number,
  sizes: readonly (PooledSize | null | undefined)[] | undefined,
  index: number,
  value: PooledSize | null,
  rowSize: PooledSize | null,
): (PooledSize | null)[] {
  const out = Array.from({ length: count }, (_, i) => sizes?.[i] ?? null);
  if (index >= 0 && index < count) out[index] = value && !samePooledSize(value, rowSize) ? value : null;
  return out;
}

/** The pack's designs as the row prices them: each file's own size (null = the row's) and its copies. */
export interface PooledDesign {
  size: PooledSize | null;
  copies: number;
}

export function samePooledDesigns(a: readonly PooledDesign[] | undefined, b: readonly PooledDesign[] | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.length === b.length && a.every((d, i) => d.copies === b[i]!.copies && samePooledSize(d.size, b[i]!.size));
}

/** Own sizes of stored files (`File.stickerWidthMm / stickerHeightMm`) against the row size: the row's → null. */
export function pooledSizesFromStored(
  files: ReadonlyArray<{ stickerWidthMm?: number | null; stickerHeightMm?: number | null }>,
  rowSize: PooledSize | null,
): (PooledSize | null)[] {
  return files.map((f) => {
    if (f.stickerWidthMm == null || f.stickerHeightMm == null) return null;
    const own = { widthMm: f.stickerWidthMm, heightMm: f.stickerHeightMm };
    return samePooledSize(own, rowSize) ? null : own;
  });
}
