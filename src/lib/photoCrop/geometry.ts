/**
 * «What gets printed» of a photo: the frame the customer chooses when the
 * picture and the paper have different proportions. Shared by `/printare`
 * (anvi.md) and the walk-in upload (print.anvi.md). Pure, client-safe.
 */

export interface PhotoPx {
  width: number;
  height: number;
}

export interface PaperCm {
  widthCm: number;
  heightCm: number;
}

/** `fill` = the whole sheet, what is outside the frame is cut; `whole` = nothing is cut, white margins. */
export type CropMode = "fill" | "whole";

/** Zoom 1 = the largest frame of the paper's proportions; `cx` / `cy` = its centre, shares of the picture. */
export interface CropChoice {
  mode: CropMode;
  zoom: number;
  cx: number;
  cy: number;
}

/** A part of the picture, shares of its width / height. */
export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Proportions closer than this need no decision. */
export const PHOTO_MATCH_TOLERANCE = 0.02;
export const CROP_MAX_ZOOM = 5;
export const READY_MAX_DPI = 300;
export const READY_MIN_DPI = 72;
/** iOS Safari refuses a canvas over 16.7 million pixels. */
export const READY_MAX_PIXELS = 16_000_000;

const CM_PER_INCH = 2.54;
const clamp = (v: number, min: number, max: number): number => Math.min(Math.max(v, min), max);

/** The sheet turned to follow the picture. */
export function turnPaper(px: PhotoPx, paper: PaperCm): PaperCm {
  const long: number = Math.max(paper.widthCm, paper.heightCm);
  const short: number = Math.min(paper.widthCm, paper.heightCm);
  return px.width >= px.height ? { widthCm: long, heightCm: short } : { widthCm: short, heightCm: long };
}

/** The largest frame of the paper's proportions, as shares of the picture. */
export function coverFrame(px: PhotoPx, paper: PaperCm): { width: number; height: number } {
  const p = turnPaper(px, paper);
  const k: number = px.width / px.height / (p.widthCm / p.heightCm);
  return k > 1 ? { width: 1 / k, height: 1 } : { width: 1, height: k };
}

export function photoNeedsChoice(px: PhotoPx | null | undefined, paper: PaperCm | null | undefined): boolean {
  if (!px || !paper || !(px.width > 0 && px.height > 0 && paper.widthCm > 0 && paper.heightCm > 0)) return false;
  const c = coverFrame(px, paper);
  return c.width * c.height < 1 - PHOTO_MATCH_TOLERANCE;
}

export function startChoice(mode: CropMode): CropChoice {
  return { mode, zoom: 1, cx: 0.5, cy: 0.5 };
}

/** The choice with its frame inside the picture: never smaller than the sheet, never past an edge. */
export function clampChoice(px: PhotoPx, paper: PaperCm, c: CropChoice): CropChoice {
  const cover = coverFrame(px, paper);
  const zoom: number = clamp(Number.isFinite(c.zoom) ? c.zoom : 1, 1, CROP_MAX_ZOOM);
  const w: number = cover.width / zoom / 2;
  const h: number = cover.height / zoom / 2;
  return { mode: c.mode, zoom, cx: clamp(c.cx, w, 1 - w), cy: clamp(c.cy, h, 1 - h) };
}

/** The printed part of the picture. */
export function printedRect(px: PhotoPx, paper: PaperCm, choice: CropChoice): CropRect {
  if (choice.mode === "whole") return { x: 0, y: 0, width: 1, height: 1 };
  const cover = coverFrame(px, paper);
  const c = clampChoice(px, paper, choice);
  const width: number = cover.width / c.zoom;
  const height: number = cover.height / c.zoom;
  return { x: clamp(c.cx - width / 2, 0, 1 - width), y: clamp(c.cy - height / 2, 0, 1 - height), width, height };
}

/** Zoom to `zoom`, keeping the point `at` (shares of the frame, 0.5 = its centre) of the picture where it is. */
export function zoomChoice(px: PhotoPx, paper: PaperCm, choice: CropChoice, zoom: number, at = { x: 0.5, y: 0.5 }): CropChoice {
  const from = printedRect(px, paper, { ...choice, mode: "fill" });
  const next: number = clamp(zoom, 1, CROP_MAX_ZOOM);
  const cover = coverFrame(px, paper);
  const width: number = cover.width / next;
  const height: number = cover.height / next;
  const x: number = from.x + from.width * at.x;
  const y: number = from.y + from.height * at.y;
  return clampChoice(px, paper, { ...choice, zoom: next, cx: x + width * (0.5 - at.x), cy: y + height * (0.5 - at.y) });
}

/** Move the frame over the picture by shares of the frame itself. */
export function moveChoice(px: PhotoPx, paper: PaperCm, choice: CropChoice, dx: number, dy: number): CropChoice {
  const r = printedRect(px, paper, { ...choice, mode: "fill" });
  return clampChoice(px, paper, { ...choice, cx: r.x + r.width * (0.5 + dx), cy: r.y + r.height * (0.5 + dy) });
}

/** Share of the picture that is not printed, whole %. */
export function cutPct(px: PhotoPx, paper: PaperCm, choice: CropChoice): number {
  const r = printedRect(px, paper, choice);
  return Math.round((1 - r.width * r.height) * 100);
}

/** Resolution of the printed picture on the paper. */
export function printedDpi(px: PhotoPx, paper: PaperCm, choice: CropChoice): number {
  const p = turnPaper(px, paper);
  if (choice.mode === "whole") return Math.max((px.width * CM_PER_INCH) / p.widthCm, (px.height * CM_PER_INCH) / p.heightCm);
  return (printedRect(px, paper, choice).width * px.width * CM_PER_INCH) / p.widthCm;
}

export interface ReadySize {
  dpi: number;
  width: number;
  height: number;
}

/** A file this much off the paper at most, mm a side; it still reads as the ordered size in cm. */
export const EXACT_OFF_MM = 0.4;

/** The dpi (`whole`: a whole one) at which the picture's own pixels measure the paper; null when none does. */
export function losslessDpi(px: PhotoPx, paper: PaperCm, whole = true): number | null {
  const p = turnPaper(px, paper);
  const best: number = ((px.width / p.widthCm + px.height / p.heightCm) / 2) * 2.54;
  const dpi: number = whole ? Math.round(best) : best;
  if (dpi < 2) return null;
  const off = (pixels: number, cm: number): number => Math.abs((pixels * 25.4) / dpi - cm * 10);
  return Math.max(off(px.width, p.widthCm), off(px.height, p.heightCm)) <= EXACT_OFF_MM ? dpi : null;
}

/** Pixels and dpi of the ready file: the sheet's exact size, no more pixels than the picture has (from `minDpi` on). */
export function readySize(px: PhotoPx, paper: PaperCm, choice: CropChoice, minDpi: number = READY_MIN_DPI, maxDpi: number = READY_MAX_DPI): ReadySize {
  const p = turnPaper(px, paper);
  const at = (dpi: number): ReadySize => ({
    dpi,
    width: Math.max(1, Math.round((p.widthCm / CM_PER_INCH) * dpi)),
    height: Math.max(1, Math.round((p.heightCm / CM_PER_INCH) * dpi)),
  });
  // The epsilon keeps an exact 300 from becoming 299 in floating point.
  let out: ReadySize = at(clamp(Math.floor(printedDpi(px, paper, choice) + 1e-6), minDpi, maxDpi));
  while (out.width * out.height > READY_MAX_PIXELS && out.dpi > 1) {
    out = at(Math.min(out.dpi - 1, Math.floor(out.dpi * Math.sqrt(READY_MAX_PIXELS / (out.width * out.height)))));
  }
  return out;
}

/** Whether the ready file keeps what the picture has, up to 300 dpi: a large sheet can need more pixels than a phone can draw. */
export function drawKeepsDpi(px: PhotoPx, paper: PaperCm, choice: CropChoice): boolean {
  return readySize(px, paper, choice, 1).dpi >= Math.min(READY_MAX_DPI, Math.floor(printedDpi(px, paper, choice) + 1e-6));
}

/** Where the picture lands on the ready file, px (`whole`: centred, white around). */
export function placeOnSheet(px: PhotoPx, size: ReadySize, mode: CropMode): { x: number; y: number; width: number; height: number } {
  if (mode === "fill") return { x: 0, y: 0, width: size.width, height: size.height };
  const k: number = Math.min(size.width / px.width, size.height / px.height);
  const width: number = Math.round(px.width * k);
  const height: number = Math.round(px.height * k);
  return { x: Math.round((size.width - width) / 2), y: Math.round((size.height - height) / 2), width, height };
}

/** From this resolution on a frame is trimmed by a hair rather than resampled to a whole dpi. */
const TRIM_MIN_DPI = 150;

/**
 * Studio and dealers: the ready file with the picture's own pixels, not cut down to 300 dpi, only to what a
 * phone can draw. `from`: the part of the picture that is drawn, px; mostly one to one. `wholeDpi`: JPEG.
 */
export function nativeCut(px: PhotoPx, paper: PaperCm, choice: CropChoice, { wholeDpi = true, minDpi = READY_MIN_DPI } = {}): { size: ReadySize; from: CropRect } {
  const p = turnPaper(px, paper);
  const r = printedRect(px, paper, choice);
  const zone: CropRect = { x: r.x * px.width, y: r.y * px.height, width: r.width * px.width, height: r.height * px.height };
  /** `width` × `height` whole pixels in the middle of the zone. */
  const pixels = (width: number, height: number): CropRect => ({
    x: clamp(Math.round(zone.x + (zone.width - width) / 2), 0, px.width - width),
    y: clamp(Math.round(zone.y + (zone.height - height) / 2), 0, px.height - height),
    width,
    height,
  });
  const fill: boolean = choice.mode === "fill";
  const width: number = fill ? Math.round(zone.width) : Math.max(px.width, Math.round((px.height * p.widthCm) / p.heightCm));
  const height: number = fill ? Math.round(zone.height) : Math.max(px.height, Math.round((px.width * p.heightCm) / p.widthCm));
  const dpi = losslessDpi({ width, height }, paper, wholeDpi);
  if (dpi && dpi >= minDpi && width * height <= READY_MAX_PIXELS) return { size: { dpi, width, height }, from: fill ? pixels(width, height) : zone };
  const size = readySize(px, paper, choice, minDpi, Infinity);
  const trim: boolean = fill && size.dpi >= TRIM_MIN_DPI && size.dpi === Math.floor(printedDpi(px, paper, choice) + 1e-6) && size.width <= px.width && size.height <= px.height;
  return { size, from: trim ? pixels(size.width, size.height) : zone };
}

/** Nobody sees less than this on paper; it also covers the hair trimmed to whole pixels (210.99 of 211.02 dpi). */
const LOSS_MIN_SHARE = 0.03;

/** The resolution left when `nativeCut` has to make the picture visibly smaller, under 300 dpi and under its own; else null. */
export function dpiAfterLoss(px: PhotoPx, paper: PaperCm, choice: CropChoice): number | null {
  const { dpi } = nativeCut(px, paper, choice, { wholeDpi: false, minDpi: 1 }).size;
  return dpi < Math.min(READY_MAX_DPI, printedDpi(px, paper, choice)) * (1 - LOSS_MIN_SHARE) ? Math.floor(dpi) : null;
}
