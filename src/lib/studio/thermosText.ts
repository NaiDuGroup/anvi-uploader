import { layerBounds, type Rect, type StudioImageLayer, type StudioSurface, type StudioTextLayer } from "./document";
import { orientedSize } from "./photoEdit";
import { fitTextLayer, textBandWidth, TEXT_FIT_MIN_PT, type MeasureText } from "./textFit";

/**
 * Texts of a thermos design fitted to the room they have, at the largest size
 * that fits. Upright (`tall`, 25 mm wide) a name does not shrink to a hair: its
 * words go on two or three lines, or its letters one under another. Pure.
 *
 * A size the Studio chose keeps `autoSize` (`base` = the template's size,
 * `shown` = the fitted one): a long name shrinks and a short one typed after it
 * is large again. A size the customer sets differs from `shown` and stays.
 *
 * Two texts follow the name (`name` of the layer): `letters` — the name itself
 * one letter per line; `initial` — its first letters (monogram).
 */

export const LETTERS_MARK = "letters";
export const INITIAL_MARK = "initial";
const MAX_LINES = 3;
/** Air between a text and the figure, photo or text above / below it (mm). */
const GAP_MM = 1.2;
/** The monogram stands in a ring: its share of the width. */
const INITIAL_WIDTH = 0.56;

const oneLine = (t: string): string => t.replace(/\n/g, " ");

/** The text as the customer typed it: automatic line breaks taken out. */
export function plainSlotText(l: Pick<StudioTextLayer, "text" | "name" | "bind">, tall: boolean): string {
  if (l.name === LETTERS_MARK) return l.text.replace(/\n/g, "");
  return tall && l.bind ? oneLine(l.text) : l.text;
}

/** What a typed text becomes in the document, its automatic breaks taken out again (capitals of `letters`). */
export function typedSlotText(l: Pick<StudioTextLayer, "name">, typed: string): string {
  return l.name === LETTERS_MARK ? typed.toLocaleUpperCase() : typed;
}

/** «Ana Maria» → AM, «Ana & Mihai» → AM. */
export function initialsOf(name: string): string {
  const words: string[] = name.split(/[\s\-&+]+/).filter((w) => /\p{L}/u.test(w));
  return words.slice(0, 2).map((w) => [...w].find((c) => /\p{L}/u.test(c))!.toLocaleUpperCase()).join("");
}

/** The `initial` texts of a surface follow its name. */
export function followName(surface: StudioSurface): StudioSurface {
  const name = surface.layers.find((l): l is StudioTextLayer => l.kind === "text" && l.bind === "name" && !l.hidden);
  if (!name || !surface.layers.some((l) => l.kind === "text" && l.name === INITIAL_MARK)) return surface;
  const want: string = initialsOf(plainSlotText(name, true));
  let changed = false;
  const layers = surface.layers.map((l) => {
    if (l.kind !== "text" || l.name !== INITIAL_MARK || !want || l.text === want) return l;
    changed = true;
    return { ...l, text: want };
  });
  return changed ? { ...surface, layers } : surface;
}

/** Every way to break the words onto up to three lines, in order, the same number of characters (a space ↔ a break). */
function lineBreaks(text: string): string[] {
  const words: string[] = text.split(" ");
  const out: string[] = [text];
  for (let i = 1; i < words.length; i++) {
    out.push(`${words.slice(0, i).join(" ")}\n${words.slice(i).join(" ")}`);
    if (MAX_LINES > 2) for (let j = i + 1; j < words.length; j++) out.push([words.slice(0, i), words.slice(i, j), words.slice(j)].map((w) => w.join(" ")).join("\n"));
  }
  return out;
}

/** Height (mm) a text centred here may take: to the edges and to what is above and below it. */
function roomUpDown(l: StudioTextLayer, surface: StudioSurface): number {
  const cy: number = l.y + l.h / 2;
  let up: number = cy - surface.safeMm - 0.5;
  let down: number = surface.heightMm - surface.safeMm - 0.5 - cy;
  for (const o of surface.layers) {
    if (o === l || o.id === l.id || o.hidden) continue;
    const r: Rect = layerBounds(o);
    // Texts are fitted too: each has the room to half-way between them.
    const top: number = o.kind === "text" ? (r.y + r.h / 2 + cy) / 2 : r.y;
    const bottom: number = o.kind === "text" ? top : r.y + r.h;
    if (bottom <= cy && r.y + r.h / 2 < cy) up = Math.min(up, cy - bottom - GAP_MM);
    else if (top >= cy && r.y + r.h / 2 > cy) down = Math.min(down, top - cy - GAP_MM);
  }
  return Math.max(4, Math.min(up, down) * 2);
}

function resized(l: StudioTextLayer, sizePt: number): StudioTextLayer {
  const size: number = Math.max(TEXT_FIT_MIN_PT, Math.floor(sizePt * 10) / 10);
  if (size === l.sizePt) return l;
  return { ...l, sizePt: size, ...(l.stroke ? { stroke: { ...l.stroke, widthMm: Math.max(0.05, l.stroke.widthMm * (size / l.sizePt)) } } : {}) };
}

/** An upright text in its room: the break and size that read best. */
function fitUpright(l: StudioTextLayer, measure: MeasureText, surface: StudioSurface): StudioTextLayer {
  const width: number | null = textBandWidth(l, surface, "thermos");
  if (width == null) return fitTextLayer(l, measure, null);
  const band: number = l.name === INITIAL_MARK ? Math.min(width, surface.widthMm * INITIAL_WIDTH) : width;
  const room: number = roomUpDown(l, surface);
  const texts: string[] =
    l.name === LETTERS_MARK ? [[...l.text.replace(/\n/g, "").toLocaleUpperCase()].join("\n")] : l.bind ? [l.text, ...lineBreaks(oneLine(l.text))] : [l.text];
  let best: { t: StudioTextLayer; k: number } | null = null;
  for (const text of texts) {
    const t: StudioTextLayer = { ...l, text };
    const m = measure(t);
    const k: number = Math.min(1, band / m.w, room / m.h);
    // More lines only when the letters really grow.
    if (!best || k > best.k * 1.04) best = { t, k };
  }
  const t: StudioTextLayer = resized(best!.t, l.sizePt * best!.k);
  return fitTextLayer(t, measure, band);
}

/**
 * A logo in its spot next to the text: its own shape, up against the text —
 * the right edge of the spot along the thermos, the bottom one upright. Moved
 * or resized by hand: left alone.
 */
export function settleLogo(l: StudioImageLayer, tall: boolean): StudioImageLayer {
  const s = l.slot;
  if (!s || !l.src || l.fit !== "contain") return l;
  if (Math.abs(l.x + l.w - (s.x + s.w)) > 0.05 || Math.abs(l.y + l.h - (s.y + s.h)) > 0.05 || Math.abs(tall ? l.w - s.w : l.h - s.h) > 0.05) return l;
  const n = orientedSize(l.src);
  if (tall) {
    const h: number = Math.min(s.h, (s.w * n.h) / n.w);
    return Math.abs(h - l.h) < 0.01 ? l : { ...l, h, y: s.y + s.h - h };
  }
  const w: number = Math.min(s.w, (s.h * n.w) / n.h);
  return Math.abs(w - l.w) < 0.01 ? l : { ...l, w, x: s.x + s.w - w };
}

const same = (a: StudioTextLayer, b: StudioTextLayer): boolean =>
  a.text === b.text &&
  a.sizePt === b.sizePt &&
  Math.abs(a.x - b.x) < 0.01 &&
  Math.abs(a.y - b.y) < 0.01 &&
  Math.abs(a.w - b.w) < 0.01 &&
  Math.abs(a.h - b.h) < 0.01 &&
  a.autoSize?.shown === b.autoSize?.shown;

/** A thermos text re-measured: from its template size down to what fits; the same object when nothing changes. */
export function fitThermosText(l: StudioTextLayer, measure: MeasureText, surface: StudioSurface, bandMm: number | null): StudioTextLayer {
  const auto: boolean = !!l.autoSize && Math.abs(l.autoSize.shown - l.sizePt) < 0.05;
  const start: StudioTextLayer = auto ? resized(l, l.autoSize!.base) : l;
  const tall: boolean = surface.heightMm > surface.widthMm;
  const straight: boolean = Math.abs(Math.sin(((l.rotation ?? 0) * Math.PI) / 180)) < 1e-6 && Math.abs(l.arcDeg ?? 0) < 1;
  const fitted: StudioTextLayer = tall && straight ? fitUpright(start, measure, surface) : fitTextLayer(start, measure, bandMm);
  const out: StudioTextLayer = auto ? { ...fitted, autoSize: { base: l.autoSize!.base, shown: fitted.sizePt } } : fitted;
  return same(out, l) ? l : out;
}

/** Template texts start at their automatic size. */
export function startSizes(surface: StudioSurface): StudioSurface {
  return { ...surface, layers: surface.layers.map((l) => (l.kind === "text" ? { ...l, autoSize: { base: l.sizePt, shown: l.sizePt } } : l)) };
}
