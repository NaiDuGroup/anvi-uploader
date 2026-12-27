import type { StudioDoc, StudioImageLayer, StudioLayer, StudioTextLayer } from "./document";

/**
 * A design that says the same on both sides of the mug: the texts (and photos) of the two sides carry one `twin` key.
 * What the customer changes on one side — words, look, photo, its crop — the other side takes too (`syncTwins`, in the
 * one place the editor changes the document, so undo takes both back). Where a layer stands stays its own. Pure.
 */

type Twin = StudioTextLayer | StudioImageLayer;

const TEXT_PROPS = ["text", "typed", "by", "placeholder", "fontFamily", "bold", "italic", "sizePt", "autoSize", "color", "align", "lineHeight", "letterSpacingEm", "arcDeg", "stroke", "shadow", "fx", "caps", "opacity", "fitMm"] as const satisfies readonly (keyof StudioTextLayer)[];
const IMAGE_PROPS = ["src", "crop", "fit", "mask", "frame", "opacity"] as const satisfies readonly (keyof StudioImageLayer)[];

export const twinOf = (l: StudioLayer): string | undefined => (l.kind === "text" || l.kind === "image" ? l.twin : undefined);

const propsOf = (l: Twin): readonly string[] => (l.kind === "text" ? TEXT_PROPS : IMAGE_PROPS);
const get = (l: Twin, k: string): unknown => (l as unknown as Record<string, unknown>)[k];
const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

function differs(a: Twin, b: Twin): boolean {
  return propsOf(a).some((k) => !same(get(a, k), get(b, k)));
}

/** `to` with what `from` shows, its box taking the other's size round its own middle. */
function follow(to: Twin, from: Twin): StudioLayer {
  const out: Record<string, unknown> = { ...to };
  for (const k of propsOf(from)) {
    const v: unknown = get(from, k);
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  if (from.kind === "text") Object.assign(out, { w: from.w, h: from.h, x: to.x + (to.w - from.w) / 2, y: to.y + (to.h - from.h) / 2 });
  return out as unknown as StudioLayer;
}

/** The new document with the other side of every changed twin changed too; the same object when there is nothing to do. */
export function syncTwins(prev: StudioDoc, next: StudioDoc): StudioDoc {
  if (prev === next) return next;
  let changed = false;
  const surfaces = next.surfaces.map((s) => {
    if (!s.layers.some(twinOf)) return s;
    const before = new Map<string, StudioLayer>(prev.surfaces.find((x) => x.id === s.id)?.layers.map((l) => [l.id, l]) ?? []);
    /** The side the change was made on, by twin key. */
    const lead = new Map<string, Twin>();
    for (const l of s.layers) {
      const key = twinOf(l);
      const was = before.get(l.id);
      if (!key || !was || was === l || lead.has(key) || was.kind !== l.kind) continue;
      if (differs(was as Twin, l as Twin)) lead.set(key, l as Twin);
    }
    if (lead.size === 0) return s;
    let own = false;
    const layers = s.layers.map((l) => {
      const from = lead.get(twinOf(l) ?? "");
      if (!from || from.id === l.id || from.kind !== l.kind || !differs(l as Twin, from)) return l;
      own = true;
      return follow(l as Twin, from);
    });
    if (!own) return s;
    changed = true;
    return { ...s, layers };
  });
  return changed ? { ...next, surfaces } : next;
}

/** The layers without the second one of each pair: what a form asks for, a check reports, another product takes. */
export function withoutSecondTwins<L extends StudioLayer>(layers: readonly L[]): L[] {
  const seen = new Set<string>();
  return layers.filter((l) => {
    const key = l.hidden ? undefined : twinOf(l);
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Ids of this layer and its twins. */
export function twinIds(layers: readonly StudioLayer[], id: string): Set<string> {
  const key = layers.filter((l) => l.id === id).map(twinOf)[0];
  return new Set(key ? layers.filter((l) => twinOf(l) === key).map((l) => l.id) : [id]);
}

/** Middle (mm) of the side the first twins stand on; null for a design without twins. */
export function twinSideCenter(layers: readonly StudioLayer[]): number | null {
  const first = withoutSecondTwins(layers).filter((l) => !l.hidden && twinOf(l));
  if (first.length === 0) return null;
  const x0 = Math.min(...first.map((l) => l.x));
  const x1 = Math.max(...first.map((l) => l.x + l.w));
  return (x0 + x1) / 2;
}
