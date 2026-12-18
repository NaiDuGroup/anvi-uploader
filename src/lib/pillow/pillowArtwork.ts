import { LOW_DPI } from "@/lib/files/artworkSizeCheck";

/**
 * Largest print of a pillow, whatever its cover: what one A3 sheet holds with
 * a small margin (the workshop, 2026-12-14). Either way round.
 */
export const PILLOW_MAX_ARTWORK_CM = { widthCm: 29, heightCm: 36 } as const;

type SizeCm = { widthCm: number; heightCm: number };

/**
 * Print size of a picture: its own proportions, as large as fits
 * 29 × 36 cm (a wide one: 36 × 29). Never cropped, no white added: a square is
 * 29 × 29. The size written in the file does not matter. Null = not a picture. Pure.
 */
export function pillowArtworkSize(px: { width: number; height: number } | null | undefined): SizeCm | null {
  if (!px || !(px.width > 0 && px.height > 0)) return null;
  const { widthCm: short, heightCm: long } = PILLOW_MAX_ARTWORK_CM;
  const [maxW, maxH] = px.width > px.height ? [long, short] : [short, long];
  const cmPerPx: number = Math.min(maxW / px.width, maxH / px.height);
  const cm = (n: number): number => Math.max(0.1, Math.round(n * cmPerPx * 100) / 100);
  return { widthCm: cm(px.width), heightCm: cm(px.height) };
}

/** A file this much larger than its print (either side, cm) is said to shrink: rounding is not news. */
const SHRINK_TOLERANCE_CM = 0.5;

export interface PillowFileShrink {
  /** The file's own size: its pixels at the dpi written in it. */
  fileCm: SizeCm;
  /** What prints (`pillowArtworkSize`). */
  printCm: SizeCm;
  /** Either side of the file is larger than it prints: it is scaled down and centred on the cover. */
  shrunk: boolean;
}

/**
 * A picture's own size against the size it prints («файл 40 × 40 см будет напечатан 29 × 29 см»).
 * Null = no pixels or no dpi written in the file (its own size is not known). Pure.
 */
export function pillowFileShrink(
  meta: { pixelWidth?: number | null; pixelHeight?: number | null; dpi?: number | null } | null | undefined,
): PillowFileShrink | null {
  const dpi: number = meta?.dpi ?? 0;
  if (!(dpi > 1)) return null;
  const printCm = pillowArtworkSize({ width: meta?.pixelWidth ?? 0, height: meta?.pixelHeight ?? 0 });
  if (!printCm) return null;
  const cm = (px: number): number => Math.round((px / dpi) * 2.54 * 10) / 10;
  const fileCm: SizeCm = { widthCm: cm(meta!.pixelWidth!), heightCm: cm(meta!.pixelHeight!) };
  const shrunk: boolean =
    fileCm.widthCm > printCm.widthCm + SHRINK_TOLERANCE_CM || fileCm.heightCm > printCm.heightCm + SHRINK_TOLERANCE_CM;
  return { fileCm, printCm, shrunk };
}

export interface PillowArtworkCheck {
  size: SizeCm;
  /** Resolution the picture gets on the pillow. */
  dpi: number;
  lowRes: boolean;
}

export function checkPillowArtwork(px: { width: number; height: number }): PillowArtworkCheck | null {
  const size = pillowArtworkSize(px);
  if (!size) return null;
  const dpi: number = Math.round((Math.max(px.width, px.height) / Math.max(size.widthCm, size.heightCm)) * 2.54);
  return { size, dpi, lowRes: dpi < LOW_DPI };
}

const PILLOW_FILE_EXTENSIONS: ReadonlySet<string> = new Set(["png", "jpg", "jpeg", "jfif", "webp"]);
const extensionOf = (name: string): string | null => /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toLowerCase() ?? null;

/**
 * What is wrong with the files a customer sends for a pillow: one picture for
 * the front and, printed on both sides, one for the back — no more, no PDF or
 * archive (the A3 sheets lay out pictures only). Null = right. A file without
 * a side is the front's. Pure.
 */
export function pillowFilesProblem(sides: 1 | 2, files: readonly { fileName: string; fileKey: string; side?: string }[]): "required" | "too_many" | "not_image" | null {
  const back: number = files.filter((f) => f.side === "back").length;
  const front: number = files.length - back;
  if (front < 1 || (sides === 2 && back < 1)) return "required";
  if (front > 1 || back > (sides === 2 ? 1 : 0)) return "too_many";
  const image = (name: string): boolean => PILLOW_FILE_EXTENSIONS.has(extensionOf(name) ?? "");
  return files.every((f) => image(f.fileName) && image(f.fileKey)) ? null : "not_image";
}

/** Formats a browser can draw on a sheet. */
const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set(["png", "jpg", "jpeg", "jfif", "webp", "gif", "bmp", "avif"]);

/** A PDF, TIF, archive or pasted link: cannot be laid out automatically. No extension = let the decoder decide. */
export function isSheetImageFile(file: { fileName: string; fileUrl: string }): boolean {
  if (/^https?:\/\//i.test(file.fileUrl)) return false;
  const ext: string | undefined = (/\.([a-z0-9]{1,5})$/i.exec(file.fileName) ?? /\.([a-z0-9]{1,5})$/i.exec(file.fileUrl))?.[1];
  return ext === undefined || IMAGE_EXTENSIONS.has(ext.toLowerCase());
}
