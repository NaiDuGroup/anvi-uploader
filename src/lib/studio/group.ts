import { copyLayers, layerBounds, mapSurface, MM_PER_PT, removeLayer, STUDIO_LIMITS, studioId, type Rect, type StudioDoc, type StudioLayer, type StudioSurface, type StudioTextLayer } from "./document";
import { contentBox } from "./quality";
import { TEXT_PAD } from "./textFit";

/**
 * Several layers at once: picked together, grouped (layers of one surface with the same `group` key), lined up, moved,
 * turned, copied. A group never changes the order of the layers, so grouping hides nothing. Pure, in mm.
 */

type Ids = readonly string[];

const picked = (s: Pick<StudioSurface, "layers">, ids: Ids): StudioLayer[] => s.layers.filter((l) => ids.includes(l.id));

const mapPicked = (doc: StudioDoc, surfaceId: string, ids: Ids, fn: (l: StudioLayer) => StudioLayer): StudioDoc =>
  mapSurface(doc, surfaceId, (s) => ({ ...s, layers: s.layers.map((l) => (ids.includes(l.id) ? fn(l) : l)) }));

/** The layer and those grouped with it, bottom first. */
export function groupIds(layers: readonly StudioLayer[], id: string): string[] {
  const key: string | undefined = layers.find((l) => l.id === id)?.group;
  return key ? layers.filter((l) => l.group === key).map((l) => l.id) : [id];
}

/** Every layer picked belongs to one group, and all of it is picked. */
export function isOneGroup(layers: readonly StudioLayer[], ids: Ids): boolean {
  return ids.length > 1 && groupIds(layers, ids[0]!).length === ids.length && groupIds(layers, ids[0]!).every((id) => ids.includes(id));
}

const loose = (l: StudioLayer): boolean => !l.locked && !l.hidden;

/** `id` (with its group) added to what is picked. Locked and hidden layers are only picked on their own. */
export function addToSelection(layers: readonly StudioLayer[], ids: Ids, id: string): string[] {
  const more: string[] = groupIds(layers, id);
  const usable = (list: Ids): string[] => list.filter((x) => layers.some((l) => l.id === x && loose(l)));
  const next: string[] = [...new Set([...usable(ids), ...usable(more)])];
  return next.length ? next : more;
}

/** `id` (with its group) taken out of what is picked. */
export function dropFromSelection(layers: readonly StudioLayer[], ids: Ids, id: string): string[] {
  const out: string[] = groupIds(layers, id);
  return ids.filter((x) => !out.includes(x));
}

/** Everything that can be moved. */
export function allIds(layers: readonly StudioLayer[]): string[] {
  return layers.filter(loose).map((l) => l.id);
}

/** What a box drawn with the mouse picks: all it touches, not the backdrop it was drawn on. */
export function idsInBox(surface: Pick<StudioSurface, "layers" | "widthMm" | "heightMm">, box: Rect): string[] {
  const hit = surface.layers.filter((l) => {
    if (!loose(l)) return false;
    const b: Rect = contentBox(l, {});
    const touches: boolean = b.x < box.x + box.w && box.x < b.x + b.w && b.y < box.y + box.h && box.y < b.y + b.h;
    const inside: boolean = box.x > b.x && box.y > b.y && box.x + box.w < b.x + b.w && box.y + box.h < b.y + b.h;
    const whole: boolean = b.w >= surface.widthMm * 0.9 && b.h >= surface.heightMm * 0.9;
    return touches && !inside && !whole;
  });
  return [...new Set(hit.flatMap((l) => groupIds(surface.layers, l.id)))];
}

function union(boxes: readonly Rect[]): Rect | null {
  if (boxes.length === 0) return null;
  const x: number = Math.min(...boxes.map((b) => b.x));
  const y: number = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** The box round the picked layers as they are dragged (hidden ones do not count). */
export function selectionBounds(layers: readonly StudioLayer[]): Rect | null {
  return union(layers.filter((l) => !l.hidden).map((l) => layerBounds(l)));
}

// ─── Lining up ───────────────────────────────────────────────────────────

/** What is lined up as one thing: a group, or a layer on its own. `box` is what the eye sees (a text: its letters). */
interface Unit {
  ids: string[];
  box: Rect;
}

/** What the eye sees of a layer; `width`: how wide the letters of a text are (its box has a rim, and may be much wider). */
function seenBox(l: StudioLayer, width?: (l: StudioTextLayer) => number): Rect {
  const b: Rect = contentBox(l, {});
  if (l.kind !== "text" || !width || l.rotation) return b;
  const pad: number = Math.min(TEXT_PAD * l.sizePt * MM_PER_PT, l.w / 4);
  const w: number = Math.min(l.w - 2 * pad, Math.max(0.1, width(l)));
  return { ...b, w, x: l.align === "left" ? l.x + pad : l.align === "right" ? l.x + l.w - pad - w : l.x + (l.w - w) / 2 };
}

export function unitsOf(surface: Pick<StudioSurface, "layers">, ids: Ids, width?: (l: StudioTextLayer) => number): Unit[] {
  const units = new Map<string, StudioLayer[]>();
  for (const l of picked(surface, ids)) {
    const key: string = l.group ? `g:${l.group}` : l.id;
    units.set(key, [...(units.get(key) ?? []), l]);
  }
  return [...units.values()].flatMap((ls) => {
    const box: Rect | null = union(ls.filter((l) => !l.hidden).map((l) => seenBox(l, width)));
    return box ? [{ ids: ls.map((l) => l.id), box }] : [];
  });
}

export type AlignTo = "left" | "centerX" | "right" | "top" | "centerY" | "bottom";

function shifted(doc: StudioDoc, surfaceId: string, shifts: ReadonlyMap<string, { dx: number; dy: number }>): StudioDoc {
  if (![...shifts.values()].some(({ dx, dy }) => Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6)) return doc;
  return mapPicked(doc, surfaceId, [...shifts.keys()], (l) => ({ ...l, x: l.x + shifts.get(l.id)!.dx, y: l.y + shifts.get(l.id)!.dy }));
}

/** Lines the picked things up with each other, or inside `area` when it is given. */
export function alignLayers(doc: StudioDoc, surfaceId: string, ids: Ids, to: AlignTo, area?: Rect | null, width?: (l: StudioTextLayer) => number): StudioDoc {
  const surface = doc.surfaces.find((s) => s.id === surfaceId);
  if (!surface) return doc;
  const units: Unit[] = unitsOf(surface, ids, width);
  const on: Rect | null = area ?? union(units.map((u) => u.box));
  if (!on) return doc;
  const shifts = new Map<string, { dx: number; dy: number }>();
  for (const { ids: own, box: b } of units) {
    const dx: number = to === "left" ? on.x - b.x : to === "centerX" ? on.x + on.w / 2 - b.x - b.w / 2 : to === "right" ? on.x + on.w - b.x - b.w : 0;
    const dy: number = to === "top" ? on.y - b.y : to === "centerY" ? on.y + on.h / 2 - b.y - b.h / 2 : to === "bottom" ? on.y + on.h - b.y - b.h : 0;
    for (const id of own) shifts.set(id, { dx, dy });
  }
  return shifted(doc, surfaceId, shifts);
}

/** The same gap between three or more things; the outer two stay. */
export function distributeLayers(doc: StudioDoc, surfaceId: string, ids: Ids, axis: "x" | "y", width?: (l: StudioTextLayer) => number): StudioDoc {
  const surface = doc.surfaces.find((s) => s.id === surfaceId);
  if (!surface) return doc;
  const side = axis === "x" ? "w" : "h";
  const units: Unit[] = unitsOf(surface, ids, width).sort((a, b) => a.box[axis] + a.box[side] / 2 - b.box[axis] - b.box[side] / 2);
  if (units.length < 3) return doc;
  const from: number = units[0]!.box[axis];
  const last: Rect = units[units.length - 1]!.box;
  const gap: number = (last[axis] + last[side] - from - units.reduce((n, u) => n + u.box[side], 0)) / (units.length - 1);
  const shifts = new Map<string, { dx: number; dy: number }>();
  let at: number = from;
  for (const u of units) {
    const d: number = at - u.box[axis];
    for (const id of u.ids) shifts.set(id, axis === "x" ? { dx: d, dy: 0 } : { dx: 0, dy: d });
    at += u.box[side] + gap;
  }
  return shifted(doc, surfaceId, shifts);
}

// ─── Moving, turning, resizing ───────────────────────────────────────────

export function moveLayers(doc: StudioDoc, surfaceId: string, ids: Ids, dx: number, dy: number): StudioDoc {
  return shifted(doc, surfaceId, new Map(ids.map((id) => [id, { dx, dy }])));
}

/** A layer with its middle, turn and size as the handles left them. `fit` measures a text again. */
export function reshaped(l: StudioLayer, to: { cx: number; cy: number; rotation: number; sx: number; sy: number }, fit: (l: StudioTextLayer) => StudioTextLayer): StudioLayer {
  const { cx, cy, rotation, sx, sy } = to;
  if (l.kind === "text") {
    const k: number = (sx + sy) / 2;
    const next: StudioTextLayer = fit({
      ...l,
      rotation,
      sizePt: Math.max(2, Math.min(600, Math.round(l.sizePt * k * 10) / 10)),
      ...(l.stroke ? { stroke: { ...l.stroke, widthMm: Math.max(0.05, l.stroke.widthMm * k) } } : {}),
      ...(l.shadow ? { shadow: { ...l.shadow, blurMm: l.shadow.blurMm * k, dxMm: l.shadow.dxMm * k, dyMm: l.shadow.dyMm * k } } : {}),
    });
    // Its letters stand at one side of a box wider than they are: measured again, the box gets narrow and they stay there.
    const off: number = l.align === "center" ? 0 : ((l.w * k - next.w) / 2) * (l.align === "left" ? -1 : 1);
    const a: number = (rotation * Math.PI) / 180;
    return { ...next, x: cx + off * Math.cos(a) - next.w / 2, y: cy + off * Math.sin(a) - next.h / 2 };
  }
  const w: number = Math.max(0.5, l.w * sx);
  const h: number = Math.max(0.5, l.h * sy);
  return { ...l, x: cx - w / 2, y: cy - h / 2, w, h, rotation };
}

/** The picked layers, `k` times as large and turned by `deg` as one piece round their common middle. */
export function turnLayers(layers: readonly StudioLayer[], k: number, deg: number, fit: (l: StudioTextLayer) => StudioTextLayer): StudioLayer[] {
  const b: Rect | null = selectionBounds(layers);
  if (!b) return [...layers];
  const [mx, my]: [number, number] = [b.x + b.w / 2, b.y + b.h / 2];
  const a: number = (deg * Math.PI) / 180;
  return layers.map((l) => {
    const dx: number = (l.x + l.w / 2 - mx) * k;
    const dy: number = (l.y + l.h / 2 - my) * k;
    return reshaped(l, { cx: mx + dx * Math.cos(a) - dy * Math.sin(a), cy: my + dx * Math.sin(a) + dy * Math.cos(a), rotation: l.rotation + deg, sx: k, sy: k }, fit);
  });
}

/** Layers put back in the places of those with the same id. */
export function replaceLayers(doc: StudioDoc, surfaceId: string, layers: readonly StudioLayer[]): StudioDoc {
  return mapPicked(doc, surfaceId, layers.map((l) => l.id), (l) => layers.find((x) => x.id === l.id)!);
}

// ─── Group, copy, order, lock, delete ────────────────────────────────────

export function groupLayers(doc: StudioDoc, surfaceId: string, ids: Ids): StudioDoc {
  const key: string = studioId();
  return ids.length < 2 ? doc : mapPicked(doc, surfaceId, ids, (l) => ({ ...l, group: key }));
}

export function ungroupLayers(doc: StudioDoc, surfaceId: string, ids: Ids): StudioDoc {
  return mapPicked(doc, surfaceId, ids, (l) => ({ ...l, group: undefined }));
}

/** Copies right above the topmost of the originals; nothing when the design has no room for them. */
export function duplicateLayers(doc: StudioDoc, surfaceId: string, ids: Ids, offsetMm = 3): { doc: StudioDoc; ids: string[] } {
  const surface = doc.surfaces.find((s) => s.id === surfaceId);
  const from: StudioLayer[] = surface ? picked(surface, ids) : [];
  if (!surface || from.length === 0 || surface.layers.length + from.length > STUDIO_LIMITS.layers) return { doc, ids: [...ids] };
  // A copy is on its own: it no longer follows the other side of the mug.
  const copies = copyLayers(from).map((l) => ({ ...l, x: l.x + offsetMm, y: l.y + offsetMm, locked: false, ...("twin" in l ? { twin: undefined } : {}) }) as StudioLayer);
  const at: number = surface.layers.findIndex((l) => l.id === from[from.length - 1]!.id) + 1;
  return { doc: mapSurface(doc, surfaceId, (s) => ({ ...s, layers: [...s.layers.slice(0, at), ...copies, ...s.layers.slice(at)] })), ids: copies.map((l) => l.id) };
}

/** One step towards the front (1) or the back (−1), their own order kept. */
export function reorderLayers(doc: StudioDoc, surfaceId: string, ids: Ids, to: 1 | -1): StudioDoc {
  return mapSurface(doc, surfaceId, (s) => {
    const layers: StudioLayer[] = [...s.layers];
    const isIn = (i: number): boolean => ids.includes(layers[i]!.id);
    const steps: number[] = layers.map((_, i) => (to === 1 ? layers.length - 1 - i : i));
    let changed = false;
    for (const i of steps) {
      const j: number = i + to;
      if (j < 0 || j >= layers.length || !isIn(i) || isIn(j)) continue;
      [layers[i], layers[j]] = [layers[j]!, layers[i]!];
      changed = true;
    }
    return changed ? { ...s, layers } : s;
  });
}

export function lockLayers(doc: StudioDoc, surfaceId: string, ids: Ids, locked: boolean): StudioDoc {
  return mapPicked(doc, surfaceId, ids, (l) => ({ ...l, locked }));
}

export function removeLayers(doc: StudioDoc, ids: Ids): StudioDoc {
  return ids.reduce(removeLayer, doc);
}
