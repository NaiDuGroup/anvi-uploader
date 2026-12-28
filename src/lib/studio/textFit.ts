import { isFlatFileKind, layerBounds, ptToMm, type Rect, type StudioDoc, type StudioSurface, type StudioTextLayer } from "./document";
import { MUG_HANDLE_ZONE_MM, notebookStrapZoneMm, type StudioSurfaceSpec } from "./surfaces";
import { insideHeart, type PuzzleShape } from "@/lib/puzzle/puzzleShape";
import { INITIAL_MARK, fitThermosText, followName, lineBreaks, plainSlotText, settleLogo } from "./thermosText";

/**
 * Text boxes after a re-measure (fonts loaded, «Datele mele» filled, template
 * switched). A template or «Datele mele» text that comes out wider than the
 * room it has (Russian, a long company name) must not spill into the handle
 * strips or past the safe zone, so it shrinks to fit instead. Pure.
 */

/** Glyph metrics of the renderer (share of the font size): ascent, descent, inner box padding. */
export const TEXT_ASCENT = 0.82;
export const TEXT_DESCENT = 0.26;
export const TEXT_PAD = 0.08;

/**
 * Where the letters of a text really are (mm): its box without the inner
 * padding and the half-leading above the first / below the last line — what
 * gets cut when it crosses the trim line. Rotated texts keep their box.
 */
export function textInkBox(l: StudioTextLayer, box: Rect = layerBounds(l)): Rect {
  if (Math.abs(Math.sin(((l.rotation ?? 0) * Math.PI) / 180)) > 1e-6) return box;
  const sizeMm: number = ptToMm(l.sizePt);
  const stroke: number = l.stroke?.widthMm ?? 0;
  const padX: number = Math.min(sizeMm * TEXT_PAD, box.w / 4);
  if (Math.abs(l.arcDeg ?? 0) >= 1) {
    const pad: number = Math.min(sizeMm * TEXT_PAD, box.h / 4);
    return { x: box.x + padX, y: box.y + pad, w: box.w - 2 * padX, h: box.h - 2 * pad };
  }
  const lines: number = Math.max(1, (l.text || " ").split("\n").length);
  const inkH: number = Math.min(box.h, (lines - 1) * sizeMm * l.lineHeight + (TEXT_ASCENT + TEXT_DESCENT) * sizeMm + stroke);
  return { x: box.x + padX, y: box.y + (box.h - inkH) / 2, w: box.w - 2 * padX, h: inkH };
}

export type TextBandMode = "none" | "bound" | "all";

/** Smallest size a band fit goes down to (the quality check wants ≥ 7 pt). */
export const TEXT_FIT_MIN_PT = 7;
/** A text with a place of its own (`fitMm`) never leaves it: smaller than readable it is named by the check (`textLong`), not run into the drawing. */
const TEXT_PLACE_MIN_PT = 2;

export type MeasureText = (layer: StudioTextLayer) => { w: number; h: number };

/**
 * The layer with its measured box, centred where it was; with `band`, a box
 * wider than the band shrinks the text (sizePt) so it fits the band width.
 */
export function fitTextLayer(layer: StudioTextLayer, measure: MeasureText, band: number | null, minPt: number = TEXT_FIT_MIN_PT): StudioTextLayer {
  if (layer.fitMm != null) return fitToPlace(layer, measure, band);
  let l: StudioTextLayer = layer;
  let m = measure(l);
  if (band != null && m.w > band + 0.01) {
    for (let i = 0; i < 4 && m.w > band + 0.01 && l.sizePt > minPt; i++) {
      const sizePt: number = Math.max(minPt, Math.floor(l.sizePt * (band / m.w) * 10) / 10);
      const strokeK: number = sizePt / l.sizePt;
      l = { ...l, sizePt, ...(l.stroke ? { stroke: { ...l.stroke, widthMm: Math.max(0.05, l.stroke.widthMm * strokeK) } } : {}) };
      m = measure(l);
    }
  }
  if (l === layer && Math.abs(m.w - layer.w) < 0.01 && Math.abs(m.h - layer.h) < 0.01) return layer;
  const cy: number = layer.y + layer.h / 2;
  const w: number = Math.max(0.5, m.w);
  const h: number = Math.max(0.5, m.h);
  // A left / right aligned text keeps its edge (a business card's column of details); others stay centred.
  const x: number = anchoredX(layer, w);
  return { ...l, x, y: cy - h / 2, w, h };
}

/** The same text at another size, its outline and effect with it. */
function resized(l: StudioTextLayer, sizePt: number): StudioTextLayer {
  if (sizePt === l.sizePt) return l;
  const k: number = sizePt / l.sizePt;
  return {
    ...l,
    sizePt,
    // In proportion and no floor: a shorter word gets exactly the outline of its template back.
    ...(l.stroke ? { stroke: { ...l.stroke, widthMm: l.stroke.widthMm * k } } : {}),
    ...(l.fx?.k === "extrude" ? { fx: { ...l.fx, mm: l.fx.mm * k } } : {}),
  };
}

/**
 * A text with a place of its own (`fitMm`): its template's size, smaller only while it is wider than the place, and
 * back again for a shorter word. A size set by hand is the new starting size; the place still holds it.
 */
export function fitToPlace(layer: StudioTextLayer, measure: MeasureText, band: number | null = null): StudioTextLayer {
  const room: number = Math.min(layer.fitMm ?? Infinity, band ?? Infinity);
  const auto = layer.autoSize;
  const base: number = auto && Math.abs(auto.shown - layer.sizePt) < 1e-6 ? auto.base : layer.sizePt;
  let l: StudioTextLayer = resized(layer, base);
  let m = measure(l);
  for (let i = 0; i < 5 && m.w > room + 0.01 && l.sizePt > TEXT_PLACE_MIN_PT; i++) {
    l = resized(l, Math.max(TEXT_PLACE_MIN_PT, Math.floor(l.sizePt * (room / m.w) * 10) / 10));
    m = measure(l);
  }
  const shown: number = l.sizePt;
  if (shown === layer.sizePt && Math.abs(m.w - layer.w) < 0.01 && Math.abs(m.h - layer.h) < 0.01) return layer;
  const w: number = Math.max(0.5, m.w);
  const h: number = Math.max(0.5, m.h);
  // (Named even when gone: a caller merges this over the old layer.)
  return { ...l, autoSize: shown !== base ? { base, shown } : undefined, x: anchoredX(layer, w), y: layer.y + layer.h / 2 - h / 2, w, h };
}

/** Left of a re-measured box of width `w`: same left / right edge for aligned, unrotated text, else the same centre. */
function anchoredX(layer: StudioTextLayer, w: number): number {
  const straight: boolean = Math.abs(Math.sin(((layer.rotation ?? 0) * Math.PI) / 180)) < 1e-6 && Math.abs(layer.arcDeg ?? 0) < 1;
  if (straight && layer.align === "left") return layer.x;
  if (straight && layer.align === "right") return layer.x + layer.w - w;
  return layer.x + layer.w / 2 - w / 2;
}

/**
 * Widest box this text may have where it stands: centred on its box, inside the
 * safe zone and clear of the mug handle strips (what the quality check wants).
 */
export function textBandWidth(l: StudioTextLayer, surface: Pick<StudioSurface, "widthMm" | "safeMm">, kind: StudioDoc["kind"]): number | null {
  if (Math.abs(Math.sin(((l.rotation ?? 0) * Math.PI) / 180)) > 1e-6) return null;
  // Mug: the handle strips; notebook: the elastic band, kept out of on both sides so a centred text stays centred.
  const handle: number = kind === "mug" ? Math.min(MUG_HANDLE_ZONE_MM, surface.widthMm / 6) : kind === "notebook" ? notebookStrapZoneMm(surface.widthMm) : 0;
  const margin: number = Math.max(surface.safeMm, handle) + 0.5;
  if (Math.abs(l.arcDeg ?? 0) < 1 && l.align === "left") {
    const room: number = surface.widthMm - margin - l.x;
    return room > 2 ? room : null;
  }
  if (Math.abs(l.arcDeg ?? 0) < 1 && l.align === "right") {
    const room: number = l.x + l.w - margin;
    return room > 2 ? room : null;
  }
  const cx: number = l.x + l.w / 2;
  const half: number = Math.min(cx - margin, surface.widthMm - margin - cx);
  return half > 1 ? half * 2 : null;
}

/**
 * The heart puzzle: the widest this text may be where it stands — centred on its box and inside the safe heart (the
 * heart drawn `safeMm` in from the file edge, as the quality check has it) along the whole height of its letters.
 * Null for a turned or arced text, or one whose middle is not in the heart.
 */
export function heartTextBandWidth(l: StudioTextLayer, surface: Pick<StudioSurface, "widthMm" | "heightMm" | "safeMm">): number | null {
  if (Math.abs(Math.sin(((l.rotation ?? 0) * Math.PI) / 180)) > 1e-6 || Math.abs(l.arcDeg ?? 0) >= 1) return null;
  const s: number = surface.safeMm;
  const hw: number = surface.widthMm - 2 * s;
  const hh: number = surface.heightMm - 2 * s;
  if (!(hw > 0 && hh > 0)) return null;
  const inside = (x: number, y: number): boolean => insideHeart((x - s) / hw, (y - s) / hh);
  const ink: Rect = textInkBox(l);
  const cx: number = l.x + l.w / 2;
  let half = Infinity;
  for (const y of [ink.y, ink.y + ink.h / 2, ink.y + ink.h]) {
    if (!inside(cx, y)) return null;
    let a = 0;
    while (inside(cx - a - 0.25, y) && inside(cx + a + 0.25, y)) a += 0.25;
    half = Math.min(half, a);
  }
  // The ink box is inside the box by its padding on each side.
  const pad: number = l.w - ink.w;
  return half > 1 ? half * 2 + pad - 0.5 : null;
}

/** Air kept between a band text and the figure or logo next to it (mm). */
const BESIDE_GAP_MM = 1.5;

/**
 * Thermos, along: message, figures and logo share one 25 mm line, so a longer
 * name must stop before the hearts or the logo beside it, not run over them
 * (a puzzle's name between its stars likewise).
 * Room around the text's anchor (mm of width), or null when nothing is beside it.
 */
function roomBeside(l: StudioTextLayer, surface: StudioSurface): number | null {
  const b: Rect = layerBounds(l);
  const anchor: number = l.align === "left" ? b.x : l.align === "right" ? b.x + b.w : b.x + b.w / 2;
  let left = Infinity;
  let right = Infinity;
  for (const o of surface.layers) {
    if (o.hidden || (o.kind !== "shape" && o.kind !== "image" && o.kind !== "art")) continue;
    const r: Rect = layerBounds(o);
    if (r.y >= b.y + b.h - 0.3 || r.y + r.h <= b.y + 0.3) continue;
    if (r.x >= anchor) right = Math.min(right, r.x - BESIDE_GAP_MM - anchor);
    else if (r.x + r.w <= anchor) left = Math.min(left, anchor - (r.x + r.w) - BESIDE_GAP_MM);
  }
  const room: number = l.align === "left" ? right : l.align === "right" ? left : Math.min(left, right) * 2;
  return Number.isFinite(room) && room > 5 ? room : null;
}

function bandFor(l: StudioTextLayer, mode: TextBandMode, surface: StudioSurface, kind: StudioDoc["kind"], shape?: PuzzleShape | null): number | null {
  if (mode === "none" || (mode === "bound" && l.bind == null && l.placeholder !== true)) return null;
  const rect: number | null = textBandWidth(l, surface, kind);
  // The heart puzzle: the room the heart leaves at the height of the letters, not the rectangle's.
  const band: number | null = kind === "puzzle" && shape === "heart" ? Math.min(rect ?? Infinity, heartTextBandWidth(l, surface) ?? Infinity) : rect;
  if (band === Infinity) return null;
  // Thermos, puzzle and mouse pad: a longer name stops before the figures beside it (stars round a child's name), not over them.
  if ((kind !== "thermos" && !isFlatFileKind(kind)) || band == null) return band;
  return Math.min(band, roomBeside(l, surface) ?? band);
}

/** Thermos texts in their room, at the largest size that fits (`thermosText.ts`). */
function fitThermosSurface(s0: StudioSurface, measure: MeasureText, mode: TextBandMode): StudioSurface {
  const s: StudioSurface = followName(s0);
  let changed: boolean = s !== s0;
  const layers = s.layers.map((l) => {
    if (l.kind === "image" && mode === "all") {
      const f = settleLogo(l, s.heightMm > s.widthMm);
      if (f !== l) changed = true;
      return f;
    }
    if (l.kind !== "text") return l;
    const free: boolean = mode === "none" || (mode === "bound" && l.bind == null && l.placeholder !== true && l.name !== INITIAL_MARK);
    const f = free ? fitTextLayer(l, measure, null) : fitThermosText(l, measure, s, bandFor(l, mode, s, "thermos"));
    if (f !== l) changed = true;
    return f;
  });
  return changed ? { ...s, layers } : s0;
}

/**
 * A caption with a `room`: broken into up to three lines and as large as fits
 * there, at most its template's size. One with its own line breaks keeps
 * them; a size set by hand (no longer `autoSize.shown`) stays.
 */
function fitCaption(l0: StudioTextLayer, measure: MeasureText, surface: StudioSurface, kind: StudioDoc["kind"], home = false): StudioTextLayer {
  const l: StudioTextLayer = placeCaption(l0, surface, home);
  if (l.autoSize && l.autoSize.shown !== l.sizePt) return fitTextLayer(l, measure, null);
  const base: number = l.autoSize?.base ?? l.sizePt;
  const w: number = Math.min(l.room!.w * surface.widthMm, textBandWidth(l, surface, kind) ?? Infinity);
  const h: number = l.room!.h * surface.heightMm;
  const plain: string = plainSlotText(l, false);
  let best: { t: StudioTextLayer; k: number } | null = null;
  for (const text of plain.includes("\n") ? [plain] : lineBreaks(plain)) {
    const t: StudioTextLayer = { ...l, text, sizePt: base };
    const m = measure(t);
    const k: number = Math.min(1, w / m.w, h / m.h);
    if (!best || k > best.k * 1.04) best = { t, k };
  }
  const sizePt: number = Math.max(TEXT_FIT_MIN_PT, Math.floor(base * best!.k * 10) / 10);
  const { typed: _typed, ...t } = best!.t;
  void _typed;
  const next: StudioTextLayer = fitTextLayer({ ...t, sizePt, autoSize: { base, shown: sizePt }, ...(t.text !== plain ? { typed: plain } : {}) }, measure, null);
  return JSON.stringify(next) === JSON.stringify(l0) ? l0 : next;
}

/**
 * Where a caption stands: beside its photos, or in the middle of the area when
 * there is no photo at all (owner, order #11437: not next to blank areas). One
 * moved by hand stays where it was put.
 */
function placeCaption(l: StudioTextLayer, surface: StudioSurface, home: boolean): StudioTextLayer {
  const { cx, cy, inks } = l.room!;
  const at = (x: number, y: number) => ({ x: x * surface.widthMm, y: y * surface.heightMm });
  const places = [at(cx, cy), at(0.5, 0.5)];
  const bare: boolean = !home && !surface.layers.some((x) => x.kind === "image" && !x.hidden && x.src);
  const now = { x: l.x + l.w / 2, y: l.y + l.h / 2 };
  if (!places.some((p) => Math.hypot(p.x - now.x, p.y - now.y) < 0.6)) return l;
  const to = places[bare ? 1 : 0]!;
  const color: string = inks && l.color === (bare ? inks.photo : inks.bare) ? (bare ? inks.bare : inks.photo) : l.color;
  return Math.hypot(to.x - now.x, to.y - now.y) < 0.01 && color === l.color ? l : { ...l, x: to.x - l.w / 2, y: to.y - l.h / 2, color };
}

/** The document with its captions beside the (still empty) photo spots: pictures of a template in the gallery. */
export function captionsAtHome(doc: StudioDoc, measure: MeasureText): StudioDoc {
  if (!doc.surfaces.some((s) => s.layers.some((l) => l.kind === "text" && l.room))) return doc;
  return { ...doc, surfaces: doc.surfaces.map((s) => ({ ...s, layers: s.layers.map((l) => (l.kind === "text" && l.room ? fitCaption(l, measure, s, doc.kind, true) : l)) })) };
}

/**
 * Every text box of the document re-measured; same object when nothing changed. `specs` (the print areas): a heart
 * puzzle's texts fit the heart.
 */
export function fitDocTexts(doc: StudioDoc, measure: MeasureText, mode: TextBandMode = "none", specs?: readonly Pick<StudioSurfaceSpec, "id" | "shape">[]): StudioDoc {
  let changed = false;
  const surfaces = doc.surfaces.map((s0) => {
    if (doc.kind === "thermos") {
      const f = fitThermosSurface(s0, measure, mode);
      if (f !== s0) changed = true;
      return f;
    }
    // A notebook monogram (`nb-monogram`) follows the name as on the thermos.
    const s: StudioSurface = doc.kind === "notebook" ? followName(s0) : s0;
    let sChanged: boolean = s !== s0;
    const shape: PuzzleShape | null | undefined = (specs?.find((x) => x.id === s.id) ?? specs?.[0])?.shape;
    const layers = s.layers.map((l) => {
      if (l.kind !== "text") return l;
      const f = l.room && mode !== "none" ? fitCaption(l, measure, s, doc.kind) : fitTextLayer(l, measure, bandFor(l, mode, s, doc.kind, shape));
      if (f !== l) sChanged = true;
      return f;
    });
    if (!sChanged) return s;
    changed = true;
    return { ...s, layers };
  });
  return changed ? { ...doc, surfaces } : doc;
}

/**
 * A text typed into a fixed print zone (DTF apparel): it never grows past the
 * zone. Wider than the zone (less `marginMm` each side) → the font shrinks to
 * fit, down to `minPt`; still too wide there → the words wrap onto lines.
 * The box stays where it was (centre), pulled inside the zone sideways.
 */
export function fitTextInZone(
  layer: StudioTextLayer,
  measure: MeasureText,
  zone: { widthMm: number },
  opts: { marginMm: number; minPt: number },
): StudioTextLayer {
  if (Math.abs(Math.sin(((layer.rotation ?? 0) * Math.PI) / 180)) > 1e-6 || Math.abs(layer.arcDeg ?? 0) >= 1) return layer;
  const band: number = Math.max(5, zone.widthMm - 2 * opts.marginMm);
  let l: StudioTextLayer = fitTextLayer(layer, measure, band, Math.min(opts.minPt, layer.sizePt));
  if (l.w > band + 0.01 && /\s/.test(l.text.trim())) {
    // Greedy wrap at the smallest size: as many words per line as fit.
    const words: string[] = l.text.trim().split(/\s+/);
    const lines: string[] = [];
    let cur = "";
    for (const w of words) {
      const next: string = cur ? `${cur} ${w}` : w;
      if (cur && measure({ ...l, text: next }).w > band + 0.01) {
        lines.push(cur);
        cur = w;
      } else cur = next;
    }
    if (cur) lines.push(cur);
    l = fitTextLayer({ ...l, text: lines.join("\n") }, measure, band, Math.min(opts.minPt, layer.sizePt));
  }
  if (l.w <= band + 0.01) {
    const x: number = Math.min(Math.max(l.x, opts.marginMm), zone.widthMm - opts.marginMm - l.w);
    if (x !== l.x) l = { ...l, x };
  }
  return l;
}
