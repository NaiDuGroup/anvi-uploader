import { PALETTE_MIN_DISTANCE, colorDistance } from "@/lib/editor/editorPalette";
import { isHardToRead, readableInk } from "./contrast";
import { PHOTO_BAND_SHAPE, layerBounds, type Rect, type StudioDoc, type StudioLayer, type StudioSurface, type StudioTextLayer } from "./document";

/**
 * Automatic ink of a design printed straight on a coloured body (thermos:
 * white, red, gold, black), readable when the customer picks another body.
 *
 * Only what the Studio coloured itself follows the body: a template's texts and
 * figures, and the ink given to a text just added. Those layers carry `autoInk`
 * (`base` = the colour they were designed in, `shown` = the one put there for
 * the current body), so the hearts that went white on the red thermos are red
 * again on the white one. A colour the customer picks by hand is theirs: the
 * panels drop the mark (and a colour other than `shown` counts as picked), it
 * never changes by itself, and the quality check says when it is hard to read.
 * Layers without the mark — older drafts and cart designs — are never touched.
 * The caption of a photo layout has its two inks in `room.inks` instead (over
 * the photo / on the body, `placeCaption`): the second one follows the body.
 *
 * Runs where the colour changes (`StudioApp.setVariant`), never on load. The
 * result depends only on the layer and the new body colour. Pure.
 */

type Inked = Extract<StudioLayer, { kind: "text" | "shape" }>;

/** The layer still wears the colour the Studio gave it. */
function isAuto(l: Inked, shown: string): boolean {
  return !!l.autoInk && l.autoInk.shown.toLowerCase() === shown.toLowerCase();
}

const shownColor = (l: Inked): string | null => (l.kind === "text" ? l.color : (l.fill ?? l.stroke ?? null));

function covers(b: Rect, x: number, y: number): boolean {
  return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
}

/** The layer sits on the bare body: no background, photo or filled shape under its middle. */
function onBody(surface: StudioSurface, index: number): boolean {
  if (surface.background) return false;
  const b: Rect = layerBounds(surface.layers[index]!);
  const x: number = b.x + b.w / 2;
  const y: number = b.y + b.h / 2;
  // The band under a caption is printed only with a photo (`printedSurface`).
  const noPhoto: boolean = !surface.layers.some((l) => l.kind === "image" && !l.hidden && l.src);
  return !surface.layers.slice(0, index).some((l) => {
    if (l.name === PHOTO_BAND_SHAPE && noPhoto) return false;
    if (l.hidden || (l.opacity ?? 1) < 0.5 || !covers(layerBounds(l), x, y)) return false;
    return (l.kind === "image" && l.src != null) || (l.kind === "shape" && (l.shape === "art" || l.fill != null) && l.shape !== "line");
  });
}

/**
 * Contrast an automatic colour needs on the body (WCAG ratio). Texts: 4.5 —
 * small letters on a satin, curved wall. Figures: 3, so a dull star never
 * passes for decoration.
 */
const TEXT_MIN = 4.5;
const FIGURE_MIN = 3;

/** Lighter twin of a template colour for the bodies that swallow it: gold stays gold on red. */
const LIGHT_TWIN: Readonly<Record<string, string>> = { "#b98a14": "#ffd25e" };

/** True when `color` would be lost on the body: same colour family, or too little contrast. */
function lost(color: string, body: string, kind: Inked["kind"]): boolean {
  return colorDistance(color, body) < PALETTE_MIN_DISTANCE || isHardToRead(color, body, kind === "text" ? TEXT_MIN : FIGURE_MIN);
}

/** The colour `base` takes on this body: itself, its lighter twin, else white or navy. */
function inkOn(base: string, body: string, kind: Inked["kind"]): string {
  if (!lost(base, body, kind)) return base;
  const twin: string | undefined = LIGHT_TWIN[base.toLowerCase()];
  return twin && !lost(twin, body, kind) ? twin : readableInk(body);
}

function inkLayer(l: StudioLayer, body: string): StudioLayer {
  if (l.kind !== "text" && l.kind !== "shape") return l;
  const shown: string | null = shownColor(l);
  if (!shown || !isAuto(l, shown)) return l;
  const base: string = l.autoInk!.base;
  const want: string = inkOn(base, body, l.kind);
  return want === shown ? l : withInk(l, base, want);
}

function withInk(l: Inked, base: string, shown: string): Inked {
  const autoInk = { base, shown };
  if (l.kind === "text") return { ...l, color: shown, autoInk };
  return l.fill ? { ...l, fill: shown, autoInk } : { ...l, stroke: shown, autoInk };
}

/** A layer the Studio colours itself (template, text just added): marked, in the ink of this body. */
export function startInk<L extends StudioLayer>(l: L, body: string): L {
  if (l.kind !== "text" && l.kind !== "shape") return l;
  const base: string | null = shownColor(l);
  return base ? (withInk(l, base, inkOn(base, body, l.kind)) as L) : l;
}

/** A template's surface on this body: every text and figure on the bare body gets its automatic ink. */
export function startInkSurface(surface: StudioSurface, bodyHex: string): StudioSurface {
  return { ...surface, layers: surface.layers.map((l, i) => (onBody(surface, i) ? startInk(l, bodyHex) : l)) };
}

/**
 * A design moved to another product (`adaptStudioDoc`): the layers whose ink
 * was automatic on the old body (`ids`) are started again on the new one, so
 * the white of a black notebook turns navy on a white mug. Others stay.
 */
export function restartInk(surface: StudioSurface, ids: ReadonlySet<string>, bodyHex: string): StudioSurface {
  if (ids.size === 0) return surface;
  return { ...surface, layers: surface.layers.map((l, i) => (ids.has(l.id) && onBody(surface, i) ? startInk(l, bodyHex) : l)) };
}

/** A caption with two inks: the one for the bare body follows the body, the letters with it while they wear it there. */
function inkCaption(surface: StudioSurface, index: number, l: StudioTextLayer, body: string): StudioTextLayer {
  const inks = l.room!.inks!;
  const bare: string = readableInk(body);
  // On a background the body is not seen.
  if (surface.background || bare === inks.bare) return l;
  return { ...l, color: l.color === inks.bare && onBody(surface, index) ? bare : l.color, room: { ...l.room!, inks: { ...inks, bare } } };
}

/** A surface moved to this body colour: its automatic inks follow; the same object when nothing changes. */
export function inkSurface(surface: StudioSurface, bodyHex: string | null | undefined): StudioSurface {
  if (!bodyHex) return surface;
  let changed = false;
  const layers: StudioLayer[] = surface.layers.map((l, i) => {
    const caption: boolean = l.kind === "text" && l.room?.inks != null;
    if (!caption && !onBody(surface, i)) return l;
    const next: StudioLayer = caption ? inkCaption(surface, i, l as StudioTextLayer, bodyHex) : inkLayer(l, bodyHex);
    if (next !== l) changed = true;
    return next;
  });
  return changed ? { ...surface, layers } : surface;
}

/** The whole design moved to this body colour; the same object when nothing changes. */
export function inkForProduct(doc: StudioDoc, bodyHex: string | null | undefined): StudioDoc {
  const surfaces: StudioSurface[] = doc.surfaces.map((s) => inkSurface(s, bodyHex));
  return surfaces.some((s, i) => s !== doc.surfaces[i]) ? { ...doc, surfaces } : doc;
}

/**
 * Texts dragged off a photo onto the bare body, or back (`next` made from
 * `prev` on the canvas): one that still wears its automatic ink takes the one
 * that reads there. `photoColorAt`: colour of the photo under a point, null
 * when unknown (the ink stays). The same object when nothing changes.
 */
export function inkAfterMove(prev: StudioDoc, next: StudioDoc, bodyHex: string, photoColorAt: (surface: StudioSurface, x: number, y: number) => string | null): StudioDoc {
  const surfaces: StudioSurface[] = next.surfaces.map((s) => {
    const was: StudioSurface | undefined = prev.surfaces.find((x) => x.id === s.id);
    if (!was || was === s) return s;
    let changed = false;
    const layers: StudioLayer[] = s.layers.map((l, i) => {
      const j: number = was.layers.findIndex((x) => x.id === l.id);
      const old: StudioLayer | undefined = was.layers[j];
      if (l.kind !== "text" || !old || (old.x === l.x && old.y === l.y)) return l;
      const body: boolean = onBody(s, i);
      if (body === onBody(was, j)) return l;
      const t: StudioTextLayer = body ? inkOnBody(l, bodyHex) : inkOnPhoto(l, () => photoColorAt(s, l.x + l.w / 2, l.y + l.h / 2));
      if (t !== l) changed = true;
      return t;
    });
    return changed ? { ...s, layers } : s;
  });
  return surfaces.some((s, i) => s !== next.surfaces[i]) ? { ...next, surfaces } : next;
}

function inkOnBody(l: StudioTextLayer, body: string): StudioTextLayer {
  const inks = l.room?.inks;
  if (inks) return l.color === inks.photo && inks.bare !== inks.photo ? { ...l, color: inks.bare } : l;
  return inkLayer(l, body) as StudioTextLayer;
}

function inkOnPhoto(l: StudioTextLayer, photo: () => string | null): StudioTextLayer {
  const inks = l.room?.inks;
  if (inks) return l.color === inks.bare && inks.bare !== inks.photo ? { ...l, color: inks.photo } : l;
  const under: string | null = isAuto(l, l.color) ? photo() : null;
  return under && readableInk(under) !== l.color ? (withInk(l, l.autoInk!.base, readableInk(under)) as StudioTextLayer) : l;
}

/** The design in its own colours again (moving it to another product, which picks its own ink). */
export function withoutAutoInk(surface: StudioSurface): StudioSurface {
  return {
    ...surface,
    layers: surface.layers.map((l) => {
      if ((l.kind !== "text" && l.kind !== "shape") || !l.autoInk) return l;
      const shown: string | null = shownColor(l);
      const { autoInk, ...rest } = l;
      const own = rest as Inked;
      if (!shown || shown.toLowerCase() !== autoInk.shown.toLowerCase()) return own;
      if (own.kind === "text") return { ...own, color: autoInk.base };
      return own.fill ? { ...own, fill: autoInk.base } : { ...own, stroke: autoInk.base };
    }),
  };
}
