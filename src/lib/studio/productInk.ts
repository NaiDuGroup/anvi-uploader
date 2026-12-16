import { PALETTE_MIN_DISTANCE, colorDistance } from "@/lib/editor/editorPalette";
import { isHardToRead, readableInk } from "./contrast";
import { layerBounds, type Rect, type StudioDoc, type StudioLayer, type StudioSurface } from "./document";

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
  return !surface.layers.slice(0, index).some((l) => {
    if (l.hidden || (l.opacity ?? 1) < 0.5 || !covers(layerBounds(l), x, y)) return false;
    return (l.kind === "image" && l.src != null) || (l.kind === "shape" && l.fill != null && l.shape !== "line");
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

/**
 * A decoration of its own colour (red / blue / green balloons) keeps it while it
 * still stands out from the body: a clearly other colour (`DECOR_DISTANCE`)
 * with some contrast (`DECOR_MIN`). Owner QA 2026-12-16: on a light FRUTI
 * notebook all four balloons turned the same navy.
 */
const DECOR_DISTANCE = 200;
/** (Notebooks only — `decor`: the thermos keeps its stricter figure contrast.) */
const DECOR_MIN = 1.8;

/** True when `color` would be lost on the body: same colour family, or too little contrast. */
function lost(color: string, body: string, kind: Inked["kind"], decor: boolean): boolean {
  if (colorDistance(color, body) < PALETTE_MIN_DISTANCE) return true;
  if (decor && kind !== "text" && colorDistance(color, body) >= DECOR_DISTANCE && !isHardToRead(color, body, DECOR_MIN)) return false;
  return isHardToRead(color, body, kind === "text" ? TEXT_MIN : FIGURE_MIN);
}

/** The colour `base` takes on this body: itself, its lighter twin, else white or navy. */
function inkOn(base: string, body: string, kind: Inked["kind"], decor: boolean): string {
  if (!lost(base, body, kind, decor)) return base;
  const twin: string | undefined = LIGHT_TWIN[base.toLowerCase()];
  return twin && !lost(twin, body, kind, decor) ? twin : readableInk(body);
}

function inkLayer(l: StudioLayer, body: string, decor: boolean): StudioLayer {
  if (l.kind !== "text" && l.kind !== "shape") return l;
  const shown: string | null = shownColor(l);
  if (!shown || !isAuto(l, shown)) return l;
  const base: string = l.autoInk!.base;
  const want: string = inkOn(base, body, l.kind, decor);
  return want === shown ? l : withInk(l, base, want);
}

function withInk(l: Inked, base: string, shown: string): Inked {
  const autoInk = { base, shown };
  if (l.kind === "text") return { ...l, color: shown, autoInk };
  return l.fill ? { ...l, fill: shown, autoInk } : { ...l, stroke: shown, autoInk };
}

/** A layer the Studio colours itself (template, text just added): marked, in the ink of this body. */
export function startInk<L extends StudioLayer>(l: L, body: string, decor = false): L {
  if (l.kind !== "text" && l.kind !== "shape") return l;
  const base: string | null = shownColor(l);
  return base ? (withInk(l, base, inkOn(base, body, l.kind, decor)) as L) : l;
}

/** A template's surface on this body: every text and figure on the bare body gets its automatic ink. */
export function startInkSurface(surface: StudioSurface, bodyHex: string, decor = false): StudioSurface {
  return { ...surface, layers: surface.layers.map((l, i) => (onBody(surface, i) ? startInk(l, bodyHex, decor) : l)) };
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

/** A surface moved to this body colour: its automatic inks follow; the same object when nothing changes. */
export function inkSurface(surface: StudioSurface, bodyHex: string | null | undefined, decor = false): StudioSurface {
  if (!bodyHex) return surface;
  let changed = false;
  const layers: StudioLayer[] = surface.layers.map((l, i) => {
    if (!onBody(surface, i)) return l;
    const next: StudioLayer = inkLayer(l, bodyHex, decor);
    if (next !== l) changed = true;
    return next;
  });
  return changed ? { ...surface, layers } : surface;
}

/** The whole design moved to this body colour; the same object when nothing changes. */
export function inkForProduct(doc: StudioDoc, bodyHex: string | null | undefined): StudioDoc {
  const surfaces: StudioSurface[] = doc.surfaces.map((s) => inkSurface(s, bodyHex, doc.kind === "notebook"));
  return surfaces.some((s, i) => s !== doc.surfaces[i]) ? { ...doc, surfaces } : doc;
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
