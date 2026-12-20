/**
 * A picture against a print of exact size (puzzles): which way round it goes,
 * how it fills the print file, what it loses, and its resolution. Pure: the
 * order form, the «Пазлы» dialog and the sheet PDF use the same answer.
 *
 * - A picture lying the other way round from the print file is turned —
 *   except on a shaped puzzle (the heart: its tip is down, so its up is
 *   fixed): there the picture always stays upright and is covered or
 *   contained as it is.
 * - Proportions within 2 %: it fills the file as it is.
 * - Off by up to {@link PUZZLE_COVER_MAX_CROP} on one side: it fills the file
 *   (full bleed), the overflow is cut off at the edges — said as a warning.
 * - Further off: it is fitted whole, white fields stay — said as a warning.
 *   Except a Christmas ball: its round Ø 50 insert cuts the corners of the
 *   square file anyway, so a picture of any proportions fills it (cover) and
 *   what is cut off is said — never white caps inside the ball.
 */

import { LOW_DPI } from "@/lib/files/artworkSizeCheck";
import { roundCm, type SizeCm } from "@/lib/sublimation/flatSheet";
import type { FlatSheetFit } from "@/lib/sublimation/flatSheetLayout";
import type { ExactFlatSheetKind } from "@/lib/sublimation/flatSheet";
import type { PuzzleShape } from "./puzzleShape";

/** Proportions may differ this much (either way round) before the file is called off. */
export const EXACT_ARTWORK_RATIO_TOLERANCE = 0.02;

/** At most this part of one side is cut off to fill the file; more → fitted whole with white fields. */
export const PUZZLE_COVER_MAX_CROP = 0.1;

/** The low-resolution limit of every other order file. */
export const EXACT_ARTWORK_LOW_DPI = LOW_DPI;

export type PuzzleFit = FlatSheetFit;
export { drawPlan, type DrawPlan } from "@/lib/sublimation/flatSheetLayout";

export interface ExactArtworkCheck {
  /** Resolution the picture gets at the print size. */
  dpi: number;
  lowRes: boolean;
  /** Proportions differ from the print file (cut edges or white fields, see `fit`). */
  ratioOff: boolean;
  /** The picture lies the other way round from the print file: it is turned. */
  turned: boolean;
  fit: PuzzleFit;
  /** `cover`: part of the longer-than-needed side cut off (0–1); else 0. */
  crop: number;
  /** `contain`: size the picture prints at inside the file; else the file size (as it lies for the picture). */
  printedCm: SizeCm;
}

/**
 * What else decides the placement: the puzzle's shape (a shaped puzzle is
 * never turned) and the product (a Christmas ball is always covered).
 */
export interface ExactArtworkOptions {
  shape?: PuzzleShape | null;
  kind?: ExactFlatSheetKind;
}

/**
 * A picture for a print of exactly `print` cm: which way round, how it fills
 * the file and whether it has enough pixels. Null = not a picture. Pure.
 */
export function checkExactArtwork(
  px: { width: number; height: number } | null | undefined,
  print: SizeCm,
  opts: ExactArtworkOptions = {},
): ExactArtworkCheck | null {
  if (!px || !(px.width > 0 && px.height > 0) || !(print.widthCm > 0 && print.heightCm > 0)) return null;
  const printPortrait: boolean = print.heightCm >= print.widthCm;
  const picPortrait: boolean = px.height >= px.width;
  // A heart has its own up (tip down): a standing photo stays upright inside it, never on its side.
  const turned: boolean = !opts.shape && printPortrait !== picPortrait && print.widthCm !== print.heightCm;
  // The file as it lies for the picture.
  const target: SizeCm = turned ? { widthCm: print.heightCm, heightCm: print.widthCm } : print;
  const want: number = target.widthCm / target.heightCm;
  const have: number = px.width / px.height;
  const ratioOff: boolean = Math.abs(have - want) / want > EXACT_ARTWORK_RATIO_TOLERANCE;
  const lost: number = 1 - Math.min(have, want) / Math.max(have, want);
  const fit: PuzzleFit = !ratioOff
    ? "exact"
    : lost <= PUZZLE_COVER_MAX_CROP || opts.kind === "xmas_ball"
      ? "cover"
      : "contain";
  const cmPerPx: number =
    fit === "contain"
      ? Math.min(target.widthCm / px.width, target.heightCm / px.height)
      : Math.max(target.widthCm / px.width, target.heightCm / px.height);
  const printedCm: SizeCm =
    fit === "contain" ? { widthCm: roundCm(px.width * cmPerPx), heightCm: roundCm(px.height * cmPerPx) } : target;
  const dpi: number = Math.round(2.54 / cmPerPx);
  return {
    dpi,
    lowRes: dpi < EXACT_ARTWORK_LOW_DPI,
    ratioOff,
    turned,
    fit,
    crop: fit === "cover" ? Math.round(lost * 1000) / 1000 : 0,
    printedCm,
  };
}
