import { isNearWhite } from "@/lib/studio/contrast";

/**
 * Two hints for a customer's own file printed straight on a product (warnings
 * only, the order goes on): a white rectangle around the design on a coloured
 * body, and a picture of quite another shape than the print area. Pure.
 */

const NEAR_WHITE = 235;
/** Share of the edge that must be opaque white for it to be a background. */
const EDGE_SHARE = 0.8;

/** The picture stands on its own opaque (near-)white background: its edge pixels, from an RGBA copy. */
export function hasWhiteBackground(rgba: ArrayLike<number>, w: number, h: number): boolean {
  if (w < 2 || h < 2) return false;
  // A cut-out with a white frame touching the edge is no background.
  let clear = 0;
  for (let i = 3; i < w * h * 4; i += 4) if (rgba[i]! < 250) clear++;
  if (clear / (w * h) > 0.05) return false;
  let white = 0;
  let edge = 0;
  for (let y = 0; y < h; y++) {
    const step: number = y === 0 || y === h - 1 ? 1 : w - 1;
    for (let x = 0; x < w; x += step) {
      const i: number = (y * w + x) * 4;
      edge++;
      if (rgba[i + 3]! >= 250 && rgba[i]! >= NEAR_WHITE && rgba[i + 1]! >= NEAR_WHITE && rgba[i + 2]! >= NEAR_WHITE) white++;
    }
  }
  return white / edge >= EDGE_SHARE;
}

/** The white box would show: the body is not white itself. */
export function whiteBoxShows(whiteBackground: boolean | undefined, bodyHex: string | null | undefined): boolean {
  return whiteBackground === true && !!bodyHex && !isNearWhite(bodyHex);
}

/** The picture's proportions are over 1.6 times off the print area's (a square logo on a 17 × 2.5 band): it prints small or cropped. */
export function shapeFarFrom(px: { width: number; height: number } | null, cm: { widthCm: number; heightCm: number } | null): boolean {
  if (!px || !cm || px.width <= 0 || px.height <= 0) return false;
  const r: number = px.width / px.height / (cm.widthCm / cm.heightCm);
  return r > 1.6 || r < 1 / 1.6;
}

/** A thermos file of another shape than its area, lying or standing: it comes out small or cropped. */
export function artworkOffShape(px: { width: number; height: number } | null, printCm: { widthCm: number; heightCm: number }): boolean {
  return shapeFarFrom(px, printCm) && shapeFarFrom(px, { widthCm: printCm.heightCm, heightCm: printCm.widthCm });
}
