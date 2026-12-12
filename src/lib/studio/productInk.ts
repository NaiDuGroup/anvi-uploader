import { PALETTE_MIN_DISTANCE, colorDistance } from "@/lib/editor/editorPalette";
import { INK_LIGHT, isHardToRead, readableInk } from "./contrast";
import { layerBounds, type Rect, type StudioDoc, type StudioLayer, type StudioSurface } from "./document";

/**
 * Ink of a design printed straight on a coloured body (thermos: white, red,
 * gold, black), kept readable when the customer changes the body colour.
 *
 * A text or figure that would be lost on the body takes white or navy; the
 * colour it replaced is remembered on the layer (`autoInk`), so the red hearts
 * that went white on the red thermos are red again on the white one. A colour
 * the customer picks afterwards is the new starting point. The result depends
 * only on the layer and the body colour, so it is safe to apply again and to
 * every step of the undo history. Pure.
 */

type Inked = Extract<StudioLayer, { kind: "text" | "shape" }>;

/** The colour the layer was given (by the template or the customer), before any automatic ink. */
function baseColor(shown: string, auto: Inked["autoInk"]): string {
  return auto && auto.shown.toLowerCase() === shown.toLowerCase() ? auto.base : shown;
}

function covers(b: Rect, x: number, y: number): boolean {
  return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
}

/** The layer sits on the bare body: no background, photo or filled shape under its middle. */
function onBody(surface: StudioSurface, index: number): boolean {
  if (surface.background) return false;
  const b: Rect = layerBounds(surface.layers[index]!);
  const x: number = b.x + b.w / 2;
  const y: number = b.y + b.h / 2;
  return !surface.layers.slice(0, index).some((l) => {
    if (l.hidden || (l.opacity ?? 1) < 0.5 || !covers(layerBounds(l), x, y)) return false;
    return (l.kind === "image" && l.src != null) || (l.kind === "shape" && l.fill != null && l.shape !== "line");
  });
}

/**
 * Contrast a colour needs on the body (WCAG ratio). Texts: 4.5, stricter than
 * the 3 of the other products — the letters are small, on a satin, curved wall
 * (dark red on black would pass 3). Figures are decoration: they only have to show.
 */
const TEXT_MIN = 4.5;
const FIGURE_MIN = 2.1;

/** True when `color` would be lost on the body: same colour family, or (texts) too little contrast. */
function lost(color: string, body: string, kind: Inked["kind"]): boolean {
  return colorDistance(color, body) < PALETTE_MIN_DISTANCE || isHardToRead(color, body, kind === "text" ? TEXT_MIN : FIGURE_MIN);
}

function inkLayer(l: StudioLayer, body: string): StudioLayer {
  if (l.kind === "qr") {
    // Phones read dark modules on light: on a dark or gold body the code brings its own white.
    return !l.background && (readableInk(body) === INK_LIGHT || isHardToRead(l.color, body, 4.5)) ? { ...l, background: INK_LIGHT } : l;
  }
  if (l.kind !== "text" && l.kind !== "shape") return l;
  const shown: string | null | undefined = l.kind === "text" ? l.color : (l.fill ?? l.stroke);
  if (!shown) return l;
  const base: string = baseColor(shown, l.autoInk);
  const want: string = lost(base, body, l.kind) ? readableInk(body) : base;
  const autoInk: Inked["autoInk"] = want === base ? undefined : { base, shown: want };
  if (want === shown && autoInk?.base === l.autoInk?.base && autoInk?.shown === l.autoInk?.shown) return l;
  const { autoInk: _old, ...rest } = l;
  void _old;
  const kept = { ...rest, ...(autoInk ? { autoInk } : {}) } as Inked;
  if (kept.kind === "text") return { ...kept, color: want };
  return kept.fill ? { ...kept, fill: want } : { ...kept, stroke: want };
}

/** A surface with readable ink on this body colour; the same object when nothing changes. */
export function inkSurface(surface: StudioSurface, bodyHex: string | null | undefined): StudioSurface {
  if (!bodyHex) return surface;
  let changed = false;
  const layers: StudioLayer[] = surface.layers.map((l, i) => {
    if (!onBody(surface, i)) return l;
    const next: StudioLayer = inkLayer(l, bodyHex);
    if (next !== l) changed = true;
    return next;
  });
  return changed ? { ...surface, layers } : surface;
}

/** The whole design with readable ink on this body colour; the same object when nothing changes. */
export function inkForProduct(doc: StudioDoc, bodyHex: string | null | undefined): StudioDoc {
  const surfaces: StudioSurface[] = doc.surfaces.map((s) => inkSurface(s, bodyHex));
  return surfaces.some((s, i) => s !== doc.surfaces[i]) ? { ...doc, surfaces } : doc;
}

/** The design in its own colours again (moving it to another product, which picks its own ink). */
export function withoutAutoInk(surface: StudioSurface): StudioSurface {
  return {
    ...surface,
    layers: surface.layers.map((l) => {
      if ((l.kind !== "text" && l.kind !== "shape") || !l.autoInk) return l;
      const { autoInk, ...rest } = l;
      const own = rest as Inked;
      if (own.kind === "text") return { ...own, color: baseColor(own.color, autoInk) };
      return own.fill ? { ...own, fill: baseColor(own.fill, autoInk) } : { ...own, stroke: own.stroke ? baseColor(own.stroke, autoInk) : own.stroke };
    }),
  };
}
