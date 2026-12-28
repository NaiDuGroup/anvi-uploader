import {
  mmToPt,
  rectsIntersect,
  type Rect,
  studioId,
  type StudioArtLayer,
  type StudioImageLayer,
  type StudioImageSrc,
  type StudioQrLayer,
  type StudioShapeLayer,
  type StudioSurface,
  type StudioTextLayer,
} from "./document";

/**
 * New layers placed in the middle of a surface, sized for it (a mug wrap is
 * 96 mm high, a pen barrel 15 mm). Text boxes start with a rough size; the
 * editor re-measures them with the real font. Pure.
 */

type Area = Pick<StudioSurface, "widthMm" | "heightMm">;

/** A long low band (the thermos, 170 × 25 mm); pens and their cases are lower or less long. */
function isBand(area: Area): boolean {
  return area.heightMm >= 16 && area.widthMm / area.heightMm >= 5;
}

/** The same print with the design standing upright on it (25 × 170 mm): its width is what limits a text. */
function isTall(area: Area): boolean {
  return area.widthMm >= 16 && area.heightMm / area.widthMm >= 5;
}

export type TextPreset = "title" | "subtitle" | "body" | "arc";

/** Text size for a preset: a share of the area's height, in pt (title 22 %, subtitle 12 %, body 7 %). */
export function presetSizePt(area: Area, preset: TextPreset): number {
  // Shares of the height alone would give 5 pt letters on the band.
  if (isBand(area)) {
    const band: number = preset === "title" ? 0.36 : preset === "arc" ? 0.22 : preset === "subtitle" ? 0.24 : 0.17;
    return Math.round(mmToPt(area.heightMm * band) * 2) / 2;
  }
  if (isTall(area)) {
    const tall: number = preset === "title" ? 0.26 : preset === "arc" ? 0.2 : preset === "subtitle" ? 0.2 : 0.16;
    return Math.round(mmToPt(area.widthMm * tall) * 2) / 2;
  }
  const share: number = preset === "title" ? 0.22 : preset === "arc" ? 0.16 : preset === "subtitle" ? 0.12 : 0.07;
  const mm: number = Math.max(1.8, area.heightMm * share);
  return Math.round(mmToPt(mm) * 2) / 2;
}

export function newTextLayer(area: Area, preset: TextPreset, text: string, fontFamily = "Montserrat"): StudioTextLayer {
  const sizePt: number = presetSizePt(area, preset);
  const sizeMm: number = (sizePt * 25.4) / 72;
  const w: number = Math.min(area.widthMm * 0.9, Math.max(sizeMm * 2, text.length * sizeMm * 0.6));
  const h: number = sizeMm * (preset === "arc" ? 1.8 : 1.3);
  return {
    id: studioId(),
    kind: "text",
    x: (area.widthMm - w) / 2,
    y: (area.heightMm - h) / 2,
    w,
    h,
    rotation: 0,
    text,
    // A sample until the customer types.
    placeholder: true,
    by: "template",
    fontFamily: preset === "title" ? "Playfair Display" : fontFamily,
    bold: preset !== "body",
    sizePt,
    color: "#14213d",
    align: "center",
    lineHeight: 1.2,
    ...(preset === "arc" ? { arcDeg: 90 } : {}),
  };
}

/** A photo (or an empty placeholder) fitting ~60 % of the area height, aspect kept. */
export function newImageLayer(area: Area, src: StudioImageSrc | null, mask: StudioImageLayer["mask"] = "rect"): StudioImageLayer {
  const ratio: number = src ? src.naturalW / src.naturalH : 1;
  let h: number = area.heightMm * 0.6;
  let w: number = h * ratio;
  if (w > area.widthMm * 0.8) {
    w = area.widthMm * 0.8;
    h = w / ratio;
  }
  if (mask === "circle" || mask === "heart") w = h = Math.min(w, h);
  return {
    id: studioId(),
    kind: "image",
    x: (area.widthMm - w) / 2,
    y: (area.heightMm - h) / 2,
    w,
    h,
    rotation: 0,
    src,
    mask,
    crop: { zoom: 1, ox: 0, oy: 0 },
  };
}

export function newShapeLayer(area: Area, shape: StudioShapeLayer["shape"], fill = "#c9a227"): StudioShapeLayer {
  const side: number = Math.min(area.widthMm, area.heightMm) * 0.35;
  const w: number = shape === "line" ? area.widthMm * 0.5 : shape === "balloon" ? side * 0.7 : side;
  const h: number = shape === "line" ? Math.max(0.3, (isTall(area) ? area.widthMm : area.heightMm) * 0.015) : side;
  return {
    id: studioId(),
    kind: "shape",
    shape,
    x: (area.widthMm - w) / 2,
    y: (area.heightMm - h) / 2,
    w,
    h,
    rotation: 0,
    fill,
    stroke: null,
    strokeMm: 0,
  };
}

/** Frames go around the design, long thin lines across it, all the rest beside it. */
type ArtPlace = "around" | "line" | "figure";

export function artPlace(section: string, art: { w: number; h: number }): ArtPlace {
  if (art.w / art.h >= 4) return "line";
  return section === "frames" ? "around" : "figure";
}

/** A library graphic in its own proportions: a frame as large as the safe area takes, a divider half the width, a figure a third of the area. */
export function newArtLayer(area: Pick<StudioSurface, "widthMm" | "heightMm" | "safeMm"> & { /** Kept free on the left and right (a mug's handle). */ sideMm?: number }, drawn: StudioArtLayer["art"], opts: { id: string; name: string; place: ArtPlace; /** Redraws a frame for the room it gets. */ fit?: (art: StudioArtLayer["art"], w: number, h: number) => StudioArtLayer["art"] }): StudioArtLayer {
  const side: number = Math.min(area.widthMm, area.heightMm);
  const inset: number = 2 * (area.safeMm + 0.5);
  const roomW: number = Math.max(side * 0.3, area.widthMm - Math.max(inset, 2 * (area.sideMm ?? 0)));
  const roomH: number = Math.max(side * 0.3, area.heightMm - inset);
  const [maxW, maxH] = opts.place === "around" ? [roomW, roomH] : opts.place === "line" ? [area.widthMm * 0.5, area.heightMm * 0.3] : [side * 0.4, side * 0.4];
  const art: StudioArtLayer["art"] = opts.place === "around" && opts.fit ? opts.fit(drawn, maxW, maxH) : drawn;
  const k: number = Math.min(maxW / art.w, maxH / art.h);
  const w: number = art.w * k;
  const h: number = art.h * k;
  return {
    id: studioId(),
    kind: "art",
    artId: opts.id,
    name: opts.name,
    x: (area.widthMm - w) / 2,
    y: (area.heightMm - h) / 2,
    w,
    h,
    rotation: 0,
    art,
    colors: [...art.colors],
  };
}

/** Default QR side: 25 mm, or what fits the area (pen barrel). */
export function qrSideMm(area: Area): number {
  // On the thermos, either way round: inside the safe 22 mm.
  return Math.min(25, area.heightMm * (isBand(area) ? 0.86 : 0.9), area.widthMm * (isTall(area) ? 0.86 : 0.9));
}

export function newQrLayer(area: Area, qr: StudioQrLayer["qr"], color = "#000000", background: string | null = "#ffffff"): StudioQrLayer {
  const s: number = qrSideMm(area);
  return {
    id: studioId(),
    kind: "qr",
    x: (area.widthMm - s) / 2,
    y: (area.heightMm - s) / 2,
    w: s,
    h: s,
    rotation: 0,
    qr,
    color,
    background,
  };
}

/**
 * Move a new layer off the ones already in the middle: the first free spot
 * among centre, below, above, left, right (inside the area); else unchanged.
 */
export function placeFree<L extends Pick<StudioSurface["layers"][number], "x" | "y" | "w" | "h">>(
  layer: L,
  others: readonly Rect[],
  area: Area,
): L {
  return freePlace(layer, others, area) ?? layer;
}

/** The first free spot as `placeFree` looks for it; null when there is none. */
export function freePlace<L extends Pick<StudioSurface["layers"][number], "x" | "y" | "w" | "h">>(
  layer: L,
  others: readonly Rect[],
  area: Area,
): L | null {
  const gap = 2;
  const cands: [number, number][] = [
    [0, 0],
    [0, layer.h + gap],
    [0, -(layer.h + gap)],
    [0, 2 * (layer.h + gap)],
    [0, -2 * (layer.h + gap)],
    [-(layer.w + gap), 0],
    [layer.w + gap, 0],
  ];
  // The thermos strip: the free place nearest to the middle, all along it.
  const strip: boolean = isBand(area) || isTall(area);
  if (strip) {
    return freeOnStrip(layer, others, area);
  }
  for (const [dx, dy] of cands) {
    const x = layer.x + dx;
    const y = layer.y + dy;
    if (x < 0 || y < 0 || x + layer.w > area.widthMm || y + layer.h > area.heightMm) continue;
    const r: Rect = { x, y, w: layer.w, h: layer.h };
    if (!others.some((o) => rectsIntersect(o, r))) return { ...layer, x, y };
  }
  return null;
}

/** Margin kept from the ends and sides of the thermos strip, and the air to what is there (mm). */
const STRIP_EDGE_MM = 1.5;
const STRIP_GAP_MM = 2;

/** The free stretches of the strip for a layer of this breadth, from its start (mm). */
function freeStretches(layer: Pick<Rect, "x" | "y" | "w" | "h">, others: readonly Rect[], area: Area): { from: number; to: number }[] {
  const tall: boolean = isTall(area);
  const a0: number = tall ? layer.x : layer.y;
  const a1: number = a0 + (tall ? layer.w : layer.h);
  const taken = others
    .filter((o) => (tall ? o.x < a1 && o.x + o.w > a0 : o.y < a1 && o.y + o.h > a0))
    .map((o) => (tall ? [o.y, o.y + o.h] : [o.x, o.x + o.w]) as [number, number])
    .sort((p, q) => p[0] - q[0]);
  const end: number = (tall ? area.heightMm : area.widthMm) - STRIP_EDGE_MM;
  const out: { from: number; to: number }[] = [];
  let at: number = STRIP_EDGE_MM;
  for (const [from, to] of taken) {
    if (from - STRIP_GAP_MM > at) out.push({ from: at, to: from - STRIP_GAP_MM });
    at = Math.max(at, to + STRIP_GAP_MM);
  }
  if (end > at) out.push({ from: at, to: end });
  return out;
}

/** The layer moved along the strip to the free place nearest to its own; null when none is long enough. */
function freeOnStrip<L extends Pick<StudioSurface["layers"][number], "x" | "y" | "w" | "h">>(layer: L, others: readonly Rect[], area: Area): L | null {
  const tall: boolean = isTall(area);
  const own: number = tall ? layer.y : layer.x;
  const len: number = tall ? layer.h : layer.w;
  let best: number | null = null;
  for (const s of freeStretches(layer, others, area)) {
    if (s.to - s.from < len - 1e-6) continue;
    const at: number = Math.min(Math.max(own, s.from), s.to - len);
    if (best == null || Math.abs(at - own) < Math.abs(best - own)) best = at;
  }
  return best == null ? null : tall ? { ...layer, y: best } : { ...layer, x: best };
}

/** Smallest side a photo is shrunk to, to find a place on a full strip (mm). */
const STRIP_PHOTO_MIN_MM = 8;

/** A photo just added to the thermos: in the free place nearest to the middle, smaller when only a short one is left. */
export function placePhotoOnStrip(photo: StudioImageLayer, others: readonly Rect[], area: Area): StudioImageLayer {
  const here = freeOnStrip(photo, others, area);
  if (here) return here;
  const tall: boolean = isTall(area);
  const longest = freeStretches(photo, others, area).sort((a, b) => b.to - b.from - (a.to - a.from))[0];
  if (!longest) return photo;
  const k: number = Math.min(1, (longest.to - longest.from) / (tall ? photo.h : photo.w));
  const w: number = photo.w * k;
  const h: number = photo.h * k;
  if (Math.min(w, h) < STRIP_PHOTO_MIN_MM) return photo;
  return tall ? { ...photo, w, h, x: (area.widthMm - w) / 2, y: longest.from } : { ...photo, w, h, x: longest.from, y: (area.heightMm - h) / 2 };
}
