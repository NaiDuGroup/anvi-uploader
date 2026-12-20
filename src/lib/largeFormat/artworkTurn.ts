/**
 * Whether a layout gives an artwork a quarter turn in its slot. Pure (no
 * pdf-lib), so the layout planner can tell in advance how each file will be
 * drawn; the PDF builders in {@link ./rollLayoutPdfCore.ts} use the same rules.
 */

/** Only the fields the rules read; a full packer placement fits too. */
export interface ArtworkSlot {
  widthCm: number;
  heightCm: number;
  rotated: boolean;
}

const ASPECT_LOG_EPS = 0.02;

function aspectRatio(width: number, height: number): number {
  return width / height;
}

function aspectsClose(a: number, b: number): boolean {
  if (a <= 0 || b <= 0) return false;
  return Math.abs(Math.log(a / b)) <= ASPECT_LOG_EPS;
}

/**
 * Packer `rotated` swaps placement width/height to fit the roll — not always
 * "rotate file pixels". Print files are often already stored in the turned
 * orientation (e.g. order 235×115 cm but JPEG pixels are 115×235).
 */
export function shouldRotateContentForPlacement(
  pixelWidth: number,
  pixelHeight: number,
  placement: ArtworkSlot,
): boolean {
  if (!placement.rotated) return false;

  const imgAspect = aspectRatio(pixelWidth, pixelHeight);
  const slotAspect = aspectRatio(placement.widthCm, placement.heightCm);
  const orderAspect = aspectRatio(placement.heightCm, placement.widthCm);

  if (aspectsClose(imgAspect, slotAspect)) return false;
  if (aspectsClose(imgAspect, orderAspect)) return true;

  return (
    Math.abs(Math.log(imgAspect / orderAspect)) <
    Math.abs(Math.log(imgAspect / slotAspect))
  );
}

/** Aspect (log) from which a picture or slot clearly lies or stands; closer to square it is ambiguous. */
const CLEAR_ORIENTATION_LOG = 0.1;

/**
 * Roll / sheet layouts: does the artwork need a quarter turn to fill its slot?
 * Unlike {@link shouldRotateContentForPlacement} (business cards) it also turns
 * the file in a tile the packer did NOT rotate: a lying 42×30 file ordered as
 * 30×42 would otherwise be squeezed into the standing slot. Nearly square files
 * stay as they are in such a tile, so no picture is put on its side for a few percent.
 */
export function shouldTurnArtworkInSlot(
  pixelWidth: number,
  pixelHeight: number,
  placement: ArtworkSlot,
): boolean {
  if (placement.rotated) return shouldRotateContentForPlacement(pixelWidth, pixelHeight, placement);

  const imgAspect = aspectRatio(pixelWidth, pixelHeight);
  const slotAspect = aspectRatio(placement.widthCm, placement.heightCm);
  if (aspectsClose(imgAspect, slotAspect)) return false;
  if (aspectsClose(imgAspect, 1 / slotAspect)) return true;

  const img = Math.log(imgAspect);
  const slot = Math.log(slotAspect);
  return (
    Math.abs(img) > CLEAR_ORIENTATION_LOG &&
    Math.abs(slot) > CLEAR_ORIENTATION_LOG &&
    Math.sign(img) !== Math.sign(slot)
  );
}
