/**
 * Check of a picked transparent picture before it is uploaded: which files are
 * looked at, and the pictures the customer is shown. Pure (no DOM): the pixel work
 * runs in `uploadCheck.worker.ts`, the queue is `pickedFileCheck.ts`.
 */
import type { PrintProblemBox, PrintProblems } from "./printProblems";

/** How the line is printed: straight on the item, or through a film (DTF, UV-DTF). */
export type PickedPrintMethod = "uv" | "film";

/** `lineTypeKey` (or a plain product type) → how it is printed; null = no check (paper, sublimation, wide format). */
export function pickedPrintMethod(lineType: string | null | undefined): PickedPrintMethod | null {
  switch (lineType) {
    case "dtf_apparel":
    case "uv_dtf":
      return "film";
    case "uv_print":
    case "notebook":
    case "pen":
      return "uv";
    default:
      return null;
  }
}

/** `findPrintProblems` marks no more places than this: with so many the real number is not known. */
export const MAX_PLACES = 12;
const MAX_BYTES = 100 * 1024 * 1024;
/** Raw pixels take 4 bytes each, twice for a moment. A phone closes the page sooner than a computer. */
export const MAX_CHECK_PIXELS = { computer: 60_000_000, phone: 25_000_000 } as const;

/** PNG and WebP: pictures every browser opens and that may be transparent. */
export function canCheckPicked(file: { name: string; type: string; size: number }): boolean {
  const picture = /\.(png|webp)$/i.test(file.name) || file.type === "image/png" || file.type === "image/webp";
  return picture && file.size > 0 && file.size <= MAX_BYTES;
}

/** What stays in memory of a checked file (no pixels). */
export interface PickedFileCheck {
  level: PrintProblems["level"];
  boxes: PrintProblemBox[];
  width: number;
  height: number;
}

/** On the screen / every dot printed, over white / after the cleanup. */
export const PRINT_VIEWS = ["screen", "raw", "clean"] as const;
export type PrintView = (typeof PRINT_VIEWS)[number];

export interface PictureRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The whole picture with a little air, in the shape of the window it is shown in. */
export function wholeRegion(width: number, height: number, aspect: number): PictureRegion {
  return around(width / 2, height / 2, width * 1.04, height * 1.04, aspect);
}

/** One place with its surroundings. */
export function boxRegion(box: PictureRegion, pic: { width: number; height: number }, aspect: number): PictureRegion {
  const least = Math.max(80, Math.min(pic.width, pic.height) * 0.2);
  return around(
    box.x + box.width / 2,
    box.y + box.height / 2,
    Math.max(least, box.width * 1.8),
    Math.max(least, box.height * 1.8),
    aspect,
  );
}

function around(cx: number, cy: number, w: number, h: number, aspect: number): PictureRegion {
  const width = Math.max(w, h * aspect);
  const height = width / aspect;
  return { x: cx - width / 2, y: cy - height / 2, width, height };
}

/** Colours of the marks (0–255): what the cleanup removes, what is worth a look. */
export const MARK_REMOVED = [224, 0, 122] as const;
export const MARK_DOUBTFUL = [234, 88, 12] as const;
const MARK_STRENGTH = 0.7;

export interface CheckedPixels {
  px: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
  /** 1 = the dot is printed after the cleanup. */
  kept: Uint8Array;
  /** `PrintProblems.mask`. */
  mask: Uint8Array;
}

/**
 * A piece of the picture at the size of the screen, transparent where nothing is
 * printed. Shrinking averages the dots, except the marks: one marked dot
 * marks its place, or fine dust would vanish from the overview.
 */
export function drawRegion(
  pic: CheckedPixels,
  view: PrintView,
  region: PictureRegion,
  outW: number,
  outH: number,
  marks: boolean,
): Uint8ClampedArray<ArrayBuffer> {
  const { px, width, height, kept, mask } = pic;
  const out = new Uint8ClampedArray(new ArrayBuffer(outW * outH * 4));
  const stepX = region.width / outW;
  const stepY = region.height / outH;
  for (let oy = 0; oy < outH; oy++) {
    const top = Math.floor(region.y + oy * stepY);
    const y0 = Math.max(0, top);
    const y1 = Math.min(height, Math.max(top + 1, Math.floor(region.y + (oy + 1) * stepY)));
    if (y0 >= y1) continue;
    for (let ox = 0; ox < outW; ox++) {
      const left = Math.floor(region.x + ox * stepX);
      const x0 = Math.max(0, left);
      const x1 = Math.min(width, Math.max(left + 1, Math.floor(region.x + (ox + 1) * stepX)));
      if (x0 >= x1) continue;
      let r = 0;
      let g = 0;
      let b = 0;
      let sum = 0;
      let removed = false;
      let doubtful = false;
      for (let y = y0; y < y1; y++) {
        let i = y * width + x0;
        for (let x = x0; x < x1; x++, i++) {
          const m = mask[i];
          if (m === 1) removed = true;
          else if (m === 2) doubtful = true;
          const p = i * 4;
          const a = px[p + 3]!;
          if (a === 0 || (view === "clean" && !kept[i])) continue;
          if (view === "raw") {
            // White lies under every dot: a faint one comes out nearly white, but solid.
            const white = 255 - a;
            r += (px[p]! * a) / 255 + white;
            g += (px[p + 1]! * a) / 255 + white;
            b += (px[p + 2]! * a) / 255 + white;
            sum += 1;
          } else {
            const w = view === "clean" ? 1 : a / 255;
            r += px[p]! * w;
            g += px[p + 1]! * w;
            b += px[p + 2]! * w;
            sum += w;
          }
        }
      }
      let alpha = sum / ((y1 - y0) * (x1 - x0));
      const o = (oy * outW + ox) * 4;
      if (sum > 0) {
        r /= sum;
        g /= sum;
        b /= sum;
      }
      const mark = !marks ? null : removed && view !== "clean" ? MARK_REMOVED : doubtful ? MARK_DOUBTFUL : null;
      if (mark) {
        const all = MARK_STRENGTH + alpha * (1 - MARK_STRENGTH);
        const under = (alpha * (1 - MARK_STRENGTH)) / all;
        const over = MARK_STRENGTH / all;
        r = mark[0] * over + r * under;
        g = mark[1] * over + g * under;
        b = mark[2] * over + b * under;
        alpha = all;
      }
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = alpha * 255;
    }
  }
  return out;
}

export type CheckRequest =
  /** `keep`: the pixels stay for `draw` (the window that shows them). */
  | { type: "check"; file: Blob; dpi: number | null; maxPixels: number; keep: boolean }
  | { type: "draw"; id: number; view: PrintView; region: PictureRegion; width: number; height: number; marks: boolean };

export type CheckAnswer =
  | { type: "checked"; check: PickedFileCheck }
  | { type: "drawn"; id: number; width: number; height: number; pixels: Uint8ClampedArray<ArrayBuffer> }
  | { type: "failed" };
