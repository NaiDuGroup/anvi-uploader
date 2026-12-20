/**
 * Where every cover goes on the notebook batch PNG, before anything is drawn.
 * Pure (no DOM): the composer, the manual tool's preview and the board batch
 * all use it, so what the operator is warned about is what gets printed.
 *
 * - Output resolution: always {@link NOTEBOOK_BATCH_DPI} (the studio's 300).
 *   The dpi written in one file (72 from phones and Canva) never sets the
 *   whole batch, and the gaps are always 0.5 / 1 cm on the bed.
 * - Orientation: notebooks are portrait covers. The batch is landscape only
 *   when every file clearly lies landscape and no known print size stands (a
 *   landscape notebook). A file that lies the other way than the batch is
 *   turned 90° counter-clockwise, as in the other layouts
 *   (`shouldTurnArtworkInSlot`; nearly square files stay as they are). The
 *   operator rotates the notebook if the design comes out upside down.
 * - Size of a cover on the bed (its box):
 *   - board batch: the print size of its order line, laid the way the batch
 *     lies. The file is stretched over it when the proportions match within
 *     2 %, otherwise fitted whole and centred (the rest stays unprinted);
 *   - manual tool (no order line): the file at its own dpi when the file
 *     states a print resolution ({@link PRINT_DPI_MIN}–{@link PRINT_DPI_MAX}),
 *     else at 300 dpi. Nothing is enlarged on a guess; a cover of another size than
 *     the others is reported.
 * - Slot: the largest box of the batch (one grid for the UV jig); every box
 *   sits top-left in its slot, as before.
 * Warnings per tile: turned, fitted whole (fields), low resolution (under
 * {@link NOTEBOOK_LOW_DPI} at the printed size), another size than most
 * covers of the batch (the odd one out is named, not the others).
 */

import { DEFAULT_DPI, NOTEBOOK_DEFAULT_PRINT, cmToPx, pxToCm } from "@/lib/printDimensions";
import { shouldTurnArtworkInSlot } from "@/lib/largeFormat/artworkTurn";

/** Resolution of the batch PNG (`pHYs`) and of its gaps. */
export const NOTEBOOK_BATCH_DPI = DEFAULT_DPI;
/** A cover printed below this resolution is reported. */
export const NOTEBOOK_LOW_DPI = 200;
/** A dpi written in a file is believed only in this range (72 / 96 are screen defaults). */
const PRINT_DPI_MIN = 150;
const PRINT_DPI_MAX = 1200;
/** Proportions within 2 % (log): the file is stretched over its print size. */
const FILL_ASPECT_LOG = 0.02;
/** From this aspect (log) a picture clearly lies or stands (as `artworkTurn.ts`). */
const CLEAR_ORIENTATION_LOG = 0.1;
/** Boxes within 2 % on both sides are the same size. */
const SAME_SIZE_TOLERANCE = 0.02;

export interface NotebookPrintSizeCm {
  widthCm: number;
  heightCm: number;
}

export interface NotebookTileSource {
  /** Upright pixel size of the file (EXIF applied). */
  widthPx: number;
  heightPx: number;
  /** Resolution written in the file (PNG pHYs, JPEG JFIF / EXIF); null = none. */
  dpi: number | null;
  /** Print size of the cover from its order line; null / absent = unknown (manual tool). */
  printSizeCm?: NotebookPrintSizeCm | null;
}

export type NotebookTileWarning =
  | { kind: "turned" }
  /** Other proportions than the print size: fitted whole, `marginMm` unprinted on two sides. */
  | { kind: "fitted"; marginMm: number }
  | { kind: "low_resolution"; dpi: number }
  /** The cover has another size than most covers of the batch (`ref*`: theirs). */
  | { kind: "other_size"; widthCm: number; heightCm: number; refWidthCm: number; refHeightCm: number };

export interface NotebookTilePlan {
  index: number;
  /** The file is drawn turned 90° counter-clockwise. */
  turned: boolean;
  /** Size of the cover on the bed (px at {@link NOTEBOOK_BATCH_DPI}), at the slot's top-left. */
  boxWidthPx: number;
  boxHeightPx: number;
  widthCm: number;
  heightCm: number;
  /** The upright picture, from the slot's top-left (px). */
  drawXPx: number;
  drawYPx: number;
  drawWidthPx: number;
  drawHeightPx: number;
  /** Resolution of the file at its printed size. */
  dpi: number;
  warnings: NotebookTileWarning[];
}

export interface NotebookTilesPlan {
  dpi: number;
  orientation: "portrait" | "landscape";
  slotWidthPx: number;
  slotHeightPx: number;
  tiles: NotebookTilePlan[];
}

const logAspect = (w: number, h: number): number => Math.log(w / h);

/** The dpi written in a file when it is a print resolution, rounded; null otherwise. */
export function notebookTrustedDpi(dpi: number | null | undefined): number | null {
  if (dpi == null || !Number.isFinite(dpi)) return null;
  const rounded = Math.round(dpi);
  return rounded >= PRINT_DPI_MIN && rounded <= PRINT_DPI_MAX ? rounded : null;
}

function batchOrientation(sources: readonly NotebookTileSource[]): "portrait" | "landscape" {
  const allLie = sources.every((s) => logAspect(s.widthPx, s.heightPx) > CLEAR_ORIENTATION_LOG);
  const sizeStands = sources.some(
    (s) => s.printSizeCm != null && logAspect(s.printSizeCm.widthCm, s.printSizeCm.heightCm) < -CLEAR_ORIENTATION_LOG,
  );
  return sources.length > 0 && allLie && !sizeStands ? "landscape" : "portrait";
}

/** A print size laid the way the batch lies (a size typed the other way round is turned). */
function orient(size: NotebookPrintSizeCm, orientation: "portrait" | "landscape"): NotebookPrintSizeCm {
  const a = logAspect(size.widthCm, size.heightCm);
  const otherWay = orientation === "portrait" ? a > CLEAR_ORIENTATION_LOG : a < -CLEAR_ORIENTATION_LOG;
  return otherWay ? { widthCm: size.heightCm, heightCm: size.widthCm } : size;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Plan every tile of a batch (any count; the composer checks 2–8). */
export function planNotebookTiles(sources: readonly NotebookTileSource[]): NotebookTilesPlan {
  for (const s of sources) {
    if (!(s.widthPx > 0) || !(s.heightPx > 0)) throw new Error("One of the images has zero dimensions");
  }
  const dpi = NOTEBOOK_BATCH_DPI;
  const orientation = batchOrientation(sources);
  const nominal = orient({ widthCm: NOTEBOOK_DEFAULT_PRINT.widthCm, heightCm: NOTEBOOK_DEFAULT_PRINT.heightCm }, orientation);

  const tiles: NotebookTilePlan[] = sources.map((s, index) => {
    const known = s.printSizeCm && s.printSizeCm.widthCm > 0 && s.printSizeCm.heightCm > 0 ? orient(s.printSizeCm, orientation) : null;
    const turned = shouldTurnArtworkInSlot(s.widthPx, s.heightPx, { ...(known ?? nominal), rotated: false });
    const fileW = turned ? s.heightPx : s.widthPx;
    const fileH = turned ? s.widthPx : s.heightPx;
    const warnings: NotebookTileWarning[] = turned ? [{ kind: "turned" }] : [];

    if (!known) {
      // Manual tool: the file at its own print resolution, else at 300 dpi; never enlarged on a guess.
      const fileDpi = notebookTrustedDpi(s.dpi) ?? dpi;
      const boxWidthPx = Math.max(1, Math.round((fileW * dpi) / fileDpi));
      const boxHeightPx = Math.max(1, Math.round((fileH * dpi) / fileDpi));
      return {
        index,
        turned,
        boxWidthPx,
        boxHeightPx,
        widthCm: pxToCm(boxWidthPx, dpi),
        heightCm: pxToCm(boxHeightPx, dpi),
        drawXPx: 0,
        drawYPx: 0,
        drawWidthPx: boxWidthPx,
        drawHeightPx: boxHeightPx,
        dpi: fileDpi,
        warnings,
      };
    }

    // Board batch: the print size of the order line; stretched within 2 %, else fitted whole and centred.
    const boxWidthPx = Math.max(1, cmToPx(known.widthCm, dpi));
    const boxHeightPx = Math.max(1, cmToPx(known.heightCm, dpi));
    const fileAspect = fileW / fileH;
    let drawWidthPx = boxWidthPx;
    let drawHeightPx = boxHeightPx;
    if (Math.abs(Math.log(fileAspect / (boxWidthPx / boxHeightPx))) > FILL_ASPECT_LOG) {
      if (fileAspect > boxWidthPx / boxHeightPx) drawHeightPx = Math.max(1, Math.round(boxWidthPx / fileAspect));
      else drawWidthPx = Math.max(1, Math.round(boxHeightPx * fileAspect));
    }
    const drawXPx = Math.round((boxWidthPx - drawWidthPx) / 2);
    const drawYPx = Math.round((boxHeightPx - drawHeightPx) / 2);
    if (drawXPx > 0 || drawYPx > 0) {
      warnings.push({ kind: "fitted", marginMm: round1(pxToCm(Math.max(drawXPx, drawYPx), dpi) * 10) });
    }
    return {
      index,
      turned,
      boxWidthPx,
      boxHeightPx,
      widthCm: known.widthCm,
      heightCm: known.heightCm,
      drawXPx,
      drawYPx,
      drawWidthPx,
      drawHeightPx,
      dpi: Math.min(fileW / drawWidthPx, fileH / drawHeightPx) * dpi,
      warnings,
    };
  });

  const slotWidthPx = tiles.reduce((max, t) => Math.max(max, t.boxWidthPx), 0);
  const slotHeightPx = tiles.reduce((max, t) => Math.max(max, t.boxHeightPx), 0);
  // The size most covers share (a tie: the larger); every other cover is named.
  const sameSize = (a: NotebookTilePlan, b: NotebookTilePlan): boolean =>
    Math.abs(a.boxWidthPx / b.boxWidthPx - 1) <= SAME_SIZE_TOLERANCE && Math.abs(a.boxHeightPx / b.boxHeightPx - 1) <= SAME_SIZE_TOLERANCE;
  const shared = (t: NotebookTilePlan): number => tiles.filter((o) => sameSize(o, t)).length;
  const ref = tiles.reduce<NotebookTilePlan | null>((best, t) => {
    if (!best) return t;
    const d = shared(t) - shared(best);
    return d > 0 || (d === 0 && t.boxWidthPx * t.boxHeightPx > best.boxWidthPx * best.boxHeightPx) ? t : best;
  }, null);
  for (const t of tiles) {
    if (t.dpi < NOTEBOOK_LOW_DPI) t.warnings.push({ kind: "low_resolution", dpi: Math.round(t.dpi) });
    if (ref && !sameSize(t, ref)) {
      t.warnings.push({
        kind: "other_size",
        widthCm: round1(t.widthCm),
        heightCm: round1(t.heightCm),
        refWidthCm: round1(ref.widthCm),
        refHeightCm: round1(ref.heightCm),
      });
    }
  }
  return { dpi, orientation, slotWidthPx, slotHeightPx, tiles };
}
