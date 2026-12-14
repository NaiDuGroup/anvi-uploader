import { layerBounds, rectsIntersect, type Rect, type SmartTextKey, type StudioDoc, type StudioShapeLayer, type StudioSurface, type StudioTextLayer } from "./document";
import { newTextLayer } from "./layerFactory";
import { evaluateStudioQuality, studioInkFor } from "./quality";
import { crossesEdge, isSeen, shapeTakes } from "./shapeOutline";
import type { StudioSurfaceSpec } from "./surfaces";
import type { MeasureText } from "./textFit";
import { fitDocTexts, fitTextLayer } from "./textFit";
import { textRole } from "./textRole";
import { plainSlotText } from "./thermosText";
import { typedText } from "./typedText";
import { printedSurface } from "./walkInPrint";

/**
 * A name typed on «Дизайн» for a design with no place for it: it is kept
 * (`doc.kept`) and said, never dropped without a word; where the design has
 * room (a sample nobody replaced, else a free place), one tap puts it there. Pure.
 */

const words = (t: string): string => ` ${t.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/** The customer's own printed texts say this already. */
function says(doc: StudioDoc, value: string): boolean {
  return doc.surfaces.some((s) =>
    printedSurface(s).layers.some((l) => l.kind === "text" && !l.hidden && l.by !== "template" && words(plainSlotText(l, s.heightMm > s.widthMm)).includes(words(value))),
  );
}

/** The name given on «Дизайн», kept when the design shows it nowhere. */
export function keepName(doc: StudioDoc, name: string): StudioDoc {
  const { kept, ...rest } = doc;
  const { name: _name, ...others } = kept ?? {};
  void _name;
  const next = name && !says(doc, name) ? { ...others, name } : others;
  return Object.keys(next).length ? { ...rest, kept: next } : rest;
}

/** The kept values the design really does not show. */
export function notShown(doc: StudioDoc): { key: SmartTextKey; value: string }[] {
  return Object.entries(doc.kept ?? {}).flatMap(([key, value]) => (value && !says(doc, value) ? [{ key: key as SmartTextKey, value }] : []));
}

const SIZES = [1, 0.85, 0.7, 0.55] as const;
const GAP_MM = 1.5;

/** The text, as fitted, runs across no shape's edge. */
function standsClear(doc: StudioDoc, id: string, gapMm: number): boolean {
  const s: StudioSurface = doc.surfaces[0]!;
  const b: Rect = layerBounds(s.layers.find((l) => l.id === id)!);
  const r: Rect = { x: b.x - gapMm, y: b.y - gapMm, w: b.w + 2 * gapMm, h: b.h + 2 * gapMm };
  return !s.layers.some((l) => l.kind === "shape" && isSeen(l) && crossesEdge(l, r));
}

/**
 * The kept name as a text of its own, in a free place near the middle: clear
 * of everything else and with nothing for the check to say about it. Null when
 * there is no such place (a photo all over).
 */
export function withKeptName(doc: StudioDoc, spec: StudioSurfaceSpec, measure: MeasureText, bodyHex: string | null): StudioDoc | null {
  const name: string | undefined = doc.kept?.name;
  const s: StudioSurface | undefined = doc.surfaces[0];
  if (!name || !s) return null;
  const strip: boolean = doc.kind === "thermos";
  // «Аня и Ваня» nobody replaced: the place is there already, only without a field of its own.
  const sample = s.layers.find((l): l is StudioTextLayer => l.kind === "text" && !l.hidden && !l.bind && !l.name && l.placeholder === true && !["number", "date"].includes(textRole(l.text)));
  const filled: StudioDoc | null = !sample ? null : fitDocTexts(keepName({ ...doc, surfaces: [{ ...s, layers: s.layers.map((l) => (l.id === sample.id ? typedText(sample, name) : l)) }, ...doc.surfaces.slice(1)] }, ""), measure, "all");
  if (filled && standsClear(filled, sample!.id, 0)) return filled;
  const font = s.layers.find((l): l is StudioTextLayer => l.kind === "text" && !l.hidden)?.fontFamily;
  // Empty photo spots take their place too; shapes by their outline.
  const taken: Rect[] = s.layers.filter((l) => !l.hidden && l.kind !== "shape").map((l) => layerBounds(l));
  const shapes = s.layers.filter((l): l is StudioShapeLayer => l.kind === "shape");
  for (const k of SIZES) {
    const base: StudioTextLayer = { ...typedText(newTextLayer(s, "subtitle", name, font), name), bind: "name" };
    const at0: StudioTextLayer = fitTextLayer({ ...base, sizePt: Math.round(base.sizePt * k * 10) / 10 }, measure, null);
    const maxX: number = s.widthMm - s.safeMm - at0.w;
    const maxY: number = s.heightMm - s.safeMm - at0.h;
    if (maxX < s.safeMm || maxY < s.safeMm) continue;
    const places: { x: number; y: number; far: number }[] = [];
    const [cx, cy] = [(s.widthMm - at0.w) / 2, (s.heightMm - at0.h) / 2];
    const steps = (from: number, to: number, mid: number): number[] => [mid, ...Array.from({ length: 21 }, (_, i) => from + ((to - from) * i) / 20)];
    for (const x of steps(s.safeMm, maxX, cx))
      for (const y of steps(s.safeMm, maxY, cy)) {
        const r: Rect = { x: x - GAP_MM, y: y - GAP_MM, w: at0.w + 2 * GAP_MM, h: at0.h + 2 * GAP_MM };
        // Under the words rather than beside or over them.
        if (!taken.some((o) => rectsIntersect(o, r)) && !shapes.some((o) => shapeTakes(o, r, s))) places.push({ x, y, far: Math.abs(x - cx) * (strip ? 1 : 4) + Math.abs(y - cy) + (y < cy ? s.heightMm * 0.4 : 0) });
      }
    places.sort((a, b) => a.far - b.far);
    for (const p of places.slice(0, 60)) {
      const at: StudioTextLayer = { ...at0, x: p.x, y: p.y };
      const ink: string = studioInkFor(s, layerBounds(at), bodyHex, spec);
      const layer: StudioTextLayer = { ...at, color: ink, ...(doc.kind === "thermos" ? { autoInk: { base: at.color, shown: ink } } : {}) };
      // As the page shows it: there the texts are fitted to their room, and a name shrunk for it was no place.
      const next: StudioDoc = fitDocTexts(keepName({ ...doc, surfaces: [{ ...s, layers: [...s.layers, layer] }, ...doc.surfaces.slice(1)] }, ""), measure, "all");
      const shown = next.surfaces[0]!.layers.find((l): l is StudioTextLayer => l.id === layer.id && l.kind === "text")!;
      if (shown.sizePt < layer.sizePt * 0.95 || !standsClear(next, layer.id, GAP_MM / 2)) continue;
      if (!evaluateStudioQuality(next, [spec], { productColorHex: bodyHex }).some((i) => i.layerId === layer.id)) return next;
    }
  }
  return null;
}
