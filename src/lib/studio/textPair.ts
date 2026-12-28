import type { StudioTextLayer } from "./document";
import type { StudioFontPair } from "./fontCatalog";
import { newTextLayer } from "./layerFactory";

type Area = { widthMm: number; heightMm: number };
type Box = { x: number; y: number; w: number; h: number };

/** Part of the area's width / height a pair may take. */
const MAX_W = 0.86;
const MAX_H = 0.8;
/** Space between the two, a share of the heading's height. */
const GAP = 0.08;

/** The free spot nearest to the middle: up and down the middle line first, then along the sides. */
export function freeSpot(box: Box, others: readonly Box[], area: Area): Box | null {
  const edge: number = Math.min(area.widthMm, area.heightMm) * 0.06;
  const free = (b: Box): boolean => others.every((o) => b.x + b.w <= o.x || o.x + o.w <= b.x || b.y + b.h <= o.y || o.y + o.h <= b.y);
  const maxX: number = (area.widthMm - box.w) / 2 - edge;
  const maxY: number = (area.heightMm - box.h) / 2 - edge;
  if (free(box)) return box;
  const steps = 24;
  for (const across of [0, 0.5, 1]) {
    for (let i = 0; i <= steps; i++) {
      const dy: number = (Math.max(0, maxY) * i) / steps;
      const dx: number = Math.max(0, maxX) * across;
      for (const [sx, sy] of [[-1, 1], [-1, -1], [1, 1], [1, -1]] as const) {
        const b: Box = { ...box, x: box.x + sx * dx, y: box.y + sy * dy };
        if (free(b)) return b;
      }
    }
  }
  return null;
}

/**
 * A ready pair of texts, the heading and the line under it, centred together
 * and made smaller until both fit the area (some fonts are very wide). Among
 * other layers it takes a free spot, smaller if need be; with none it stays in the middle.
 * `fit` measures a text in its font: the fonts have to be loaded first.
 */
export function newTextPair(area: Area, pair: StudioFontPair, samples: { title: string; body: string }, fit: (l: StudioTextLayer) => StudioTextLayer, others: readonly Box[] = []): [StudioTextLayer, StudioTextLayer] {
  const title = fit({ ...newTextLayer(area, "title", samples.title), fontFamily: pair.title, bold: !!pair.bold });
  const body = fit({ ...newTextLayer(area, "subtitle", samples.body), fontFamily: pair.body, bold: false });
  const k: number = Math.min(1, (area.widthMm * MAX_W) / Math.max(title.w, body.w), (area.heightMm * MAX_H) / (title.h * (1 + GAP) + body.h));
  const blockAt = (scale: number): { title: StudioTextLayer; body: StudioTextLayer; box: Box } => {
    const sized = (l: StudioTextLayer) => (scale < 1 ? fit({ ...l, sizePt: Math.max(2, Math.floor(l.sizePt * scale * 2) / 2) }) : l);
    const a = sized(title);
    const b = sized(body);
    const w: number = Math.max(a.w, b.w);
    const h: number = a.h * (1 + GAP) + b.h;
    return { title: a, body: b, box: { x: (area.widthMm - w) / 2, y: (area.heightMm - h) / 2, w, h } };
  };
  const put = ({ title: a, body: b }: ReturnType<typeof blockAt>, at: Box): [StudioTextLayer, StudioTextLayer] => [
    { ...a, x: at.x + (at.w - a.w) / 2, y: at.y },
    { ...b, x: at.x + (at.w - b.w) / 2, y: at.y + at.h - b.h },
  ];
  for (const step of [1, 0.75, 0.55, 0.4]) {
    const block = blockAt(k * step);
    const at = freeSpot(block.box, others, area);
    if (at) return put(block, at);
  }
  const block = blockAt(k);
  return put(block, block.box);
}
