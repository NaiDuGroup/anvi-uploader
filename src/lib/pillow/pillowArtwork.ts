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

/** Formats a browser can draw on a sheet. */
const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set(["png", "jpg", "jpeg", "jfif", "webp", "gif", "bmp", "avif"]);

/** A PDF, TIF, archive or pasted link: cannot be laid out automatically. No extension = let the decoder decide. */
export function isSheetImageFile(file: { fileName: string; fileUrl: string }): boolean {
  if (/^https?:\/\//i.test(file.fileUrl)) return false;
  const ext: string | undefined = (/\.([a-z0-9]{1,5})$/i.exec(file.fileName) ?? /\.([a-z0-9]{1,5})$/i.exec(file.fileUrl))?.[1];
  return ext === undefined || IMAGE_EXTENSIONS.has(ext.toLowerCase());
}
