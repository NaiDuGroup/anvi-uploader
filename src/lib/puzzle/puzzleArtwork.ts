/** A picture against a print of exact size (puzzles): proportions either way round and resolution. Pure. */

import { LOW_DPI } from "@/lib/files/artworkSizeCheck";
import { roundCm, type SizeCm } from "@/lib/sublimation/flatSheet";

// ─── Artwork of an exact-size print ─────────────────────────────────────────

/** Proportions may differ this much (either way round) before the file is called off. */
export const EXACT_ARTWORK_RATIO_TOLERANCE = 0.02;

export interface ExactArtworkCheck {
  /** Resolution the picture gets at the print size. */
  dpi: number;
  lowRes: boolean;
  /** Proportions differ from the print file: white fields at the edges (never cropped). */
  ratioOff: boolean;
  /** The picture lies the other way round: it is turned on the sheet. */
  turned: boolean;
  /** Size the picture would print at in its own proportions, inside the print file. */
  printedCm: SizeCm;
}

/** The low-resolution limit of every other order file. */
export const EXACT_ARTWORK_LOW_DPI = LOW_DPI;

/**
 * A picture for a print of exactly `print` cm: does it have the proportions
 * (either way round) and enough pixels? Null = not a picture. Pure.
 */
export function checkExactArtwork(
  px: { width: number; height: number } | null | undefined,
  print: SizeCm,
): ExactArtworkCheck | null {
  if (!px || !(px.width > 0 && px.height > 0) || !(print.widthCm > 0 && print.heightCm > 0)) return null;
  const printPortrait: boolean = print.heightCm >= print.widthCm;
  const picPortrait: boolean = px.height >= px.width;
  const turned: boolean = printPortrait !== picPortrait && print.widthCm !== print.heightCm;
  const target: SizeCm = turned ? { widthCm: print.heightCm, heightCm: print.widthCm } : print;
  const want: number = target.widthCm / target.heightCm;
  const have: number = px.width / px.height;
  const ratioOff: boolean = Math.abs(have - want) / want > EXACT_ARTWORK_RATIO_TOLERANCE;
  const cmPerPx: number = Math.min(target.widthCm / px.width, target.heightCm / px.height);
  const printedCm: SizeCm = { widthCm: roundCm(px.width * cmPerPx), heightCm: roundCm(px.height * cmPerPx) };
  const dpi: number = Math.round((px.width / printedCm.widthCm) * 2.54);
  return { dpi, lowRes: dpi < EXACT_ARTWORK_LOW_DPI, ratioOff, turned, printedCm };
}
