import { LOW_DPI } from "@/lib/files/artworkSizeCheck";

/** How far a picture may drift from the print size before it counts as a wrong ratio (as the sheet composers). */
export const PILLOW_ASPECT_TOLERANCE = 0.02;
/** A thinner white strip is not worth a word (cm per side). */
const MIN_EDGE_CM = 0.05;

export interface PillowArtworkCheck {
  /** Resolution the picture gets on the pillow. */
  dpi: number;
  lowRes: boolean;
  /** «ratio»: wrong proportions; «edge»: a thin white strip (up to 2 %); null = fills the print. */
  white: "ratio" | "edge" | null;
  /** White left on each of the two sides (cm). */
  whiteCm: number;
}

/** A picture placed whole inside the print size (never cropped): its resolution and the white it leaves. Pure. */
export function checkPillowArtwork(
  px: { width: number; height: number },
  size: { widthCm: number; heightCm: number },
): PillowArtworkCheck | null {
  if (!(px.width > 0 && px.height > 0 && size.widthCm > 0 && size.heightCm > 0)) return null;
  const cmPerPx: number = Math.min(size.widthCm / px.width, size.heightCm / px.height);
  const dpi: number = Math.round(2.54 / cmPerPx);
  const whiteCm: number =
    Math.max(size.widthCm - px.width * cmPerPx, size.heightCm - px.height * cmPerPx) / 2;
  const target: number = size.widthCm / size.heightCm;
  const drift: number = Math.abs(px.width / px.height - target) / target;
  return {
    dpi,
    lowRes: dpi < LOW_DPI,
    white: drift > PILLOW_ASPECT_TOLERANCE ? "ratio" : whiteCm >= MIN_EDGE_CM ? "edge" : null,
    whiteCm: Math.round(whiteCm * 100) / 100,
  };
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
