/**
 * Sticker «Пакет файлов» row of the order wizard: copies and size read from
 * the picked paths, and the copies of a stored pooled line. Pure.
 */
import { stickerCopiesFromPath, stickerSizeFromPath } from "@/lib/stickerSheet/stickerSheetFiles";

/** Copies of each picked file from its path (file name first, then folders); unread → 1, flagged. */
export function pooledCopiesFromPaths(paths: readonly string[]): { copies: number[]; guessed: boolean[] } {
  const read = paths.map((p) => stickerCopiesFromPath(p));
  return { copies: read.map((r) => r?.copies ?? 1), guessed: read.map((r) => r == null) };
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
