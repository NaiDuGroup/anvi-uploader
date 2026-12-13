import { layerBounds, type Rect, type StudioSurface } from "./document";

/**
 * Fit of the print area in the editor viewport, keeping clear of a floating
 * corner card (the live 3D preview dock). Pure.
 *
 * Without a reserved corner (or when the centred area does not reach it) the
 * area is centred in the whole viewport as before. When it would run under
 * the card, the larger of two layouts wins: the area beside the card (the
 * card's column taken off the width) or above / below it (its row taken off
 * the height) — so at fit zoom the design is never covered, at any width.
 */

export interface CanvasReserve {
  /** Width / height of the corner card including its offset from the edges (px). */
  w: number;
  h: number;
  corner: "bottom-right" | "top-right";
}

export interface CanvasFit {
  /** Pixels per mm at zoom 1. */
  fit: number;
  /** Centre of the area the print area is centred in (px). */
  cx: number;
  cy: number;
}

export function fitCanvas(
  view: { w: number; h: number },
  area: { w: number; h: number },
  margin: number,
  reserve?: CanvasReserve | null,
): CanvasFit {
  const scaleIn = (w: number, h: number): number => Math.max(0.1, Math.min((w - margin * 2) / area.w, (h - margin * 2) / area.h));
  const full: CanvasFit = { fit: scaleIn(view.w, view.h), cx: view.w / 2, cy: view.h / 2 };
  if (!reserve || reserve.w <= 0 || reserve.h <= 0 || view.w <= 0 || view.h <= 0) return full;
  const top: boolean = reserve.corner === "top-right";
  // Does the centred area (with its margin) reach into the card's corner?
  const right: number = full.cx + (area.w * full.fit) / 2 + margin;
  const hits: boolean = top ? right > view.w - reserve.w && full.cy - (area.h * full.fit) / 2 - margin < reserve.h : right > view.w - reserve.w && full.cy + (area.h * full.fit) / 2 + margin > view.h - reserve.h;
  if (!hits) return full;
  const sideW: number = Math.max(1, view.w - reserve.w);
  const rowH: number = Math.max(1, view.h - reserve.h);
  const beside: CanvasFit = { fit: scaleIn(sideW, view.h), cx: sideW / 2, cy: view.h / 2 };
  const above: CanvasFit = { fit: scaleIn(view.w, rowH), cx: view.w / 2, cy: top ? reserve.h + rowH / 2 : rowH / 2 };
  return beside.fit >= above.fit ? beside : above;
}

/** A print area this many times wider than high is a strip (pen barrel). */
export const STRIP_RATIO = 4;
/** Margin around a strip on a touch screen: it fills the width (a 50 × 6 mm pen is otherwise a sliver). */
export const STRIP_MARGIN_PX = 10;

/** Margin around the print area in the editor viewport. */
export function canvasMargin(area: { w: number; h: number }, touch: boolean, margin: number): number {
  return touch && area.h > 0 && area.w / area.h >= STRIP_RATIO ? Math.min(margin, STRIP_MARGIN_PX) : margin;
}

/**
 * Selection handles of a thin layer (a line of text on a pen): handles of
 * `anchor` px sit on the box corners and would cover the letters when the box
 * is less than three handles high on screen, so the frame is padded outward
 * by most of a handle there. Returns the transformer padding (px).
 */
export function selectionPadding(boxScreenH: number, anchor: number): number {
  return boxScreenH < anchor * 3 ? Math.round(anchor * 0.75) : 0;
}

/**
 * Thermos: the part of the strip the editor opens on. Upright (25 × 170 mm)
 * the whole strip would leave letters a few pixels high, so the view holds the
 * design with some room; `focusId` — the layer whose properties are open on a
 * phone — narrows it to that layer. Along, the whole strip shows unless
 * focused. Follows saved changes only (the document), never a drag in progress.
 */
export function thermosViewArea(surface: StudioSurface, focusId: string | null): Rect | null {
  const tall: boolean = surface.heightMm > surface.widthMm;
  const length: number = tall ? surface.heightMm : surface.widthMm;
  const layer = focusId ? surface.layers.find((l) => l.id === focusId) : undefined;
  const boxes: Rect[] = (layer ? [layer] : surface.layers.filter((l) => !l.hidden)).map((l) => layerBounds(l));
  if (!tall && !layer) return null;
  const from: number = boxes.length ? Math.max(0, Math.min(...boxes.map((b) => (tall ? b.y : b.x)))) : length * 0.25;
  const to: number = boxes.length ? Math.min(length, Math.max(...boxes.map((b) => (tall ? b.y + b.h : b.x + b.w)))) : length * 0.75;
  const least: number = layer ? 45 : 90;
  const size: number = Math.min(length, Math.max(least, Math.ceil((to - from + 16) / 10) * 10));
  // In steps, so nudging a layer does not shake the view.
  const mid: number = Math.round((from + to) / 2 / 10) * 10;
  const start: number = Math.max(0, Math.min(length - size, mid - size / 2));
  return tall ? { x: 0, y: start, w: surface.widthMm, h: size } : { x: start, y: 0, w: size, h: surface.heightMm };
}
