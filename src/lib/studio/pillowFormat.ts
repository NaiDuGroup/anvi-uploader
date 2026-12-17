import { layerBounds, scaleLayer, type StudioDoc, type StudioLayer } from "./document";
import { textInkBox } from "./textFit";
import { surfaceBase, type StudioSurfaceSpec } from "./surfaces";

/**
 * The design in another format (`specs` of that format). The print area is
 * shared out anew: photos of a straight shape take their part of it (a
 * full-size one still fills the print), texts, hearts and circles keep their
 * size and move. There and back, by any way, changes nothing.
 */
export function pillowToFormat(doc: StudioDoc, specs: readonly StudioSurfaceSpec[]): StudioDoc {
  return {
    ...doc,
    surfaces: doc.surfaces.map((s) => {
      const spec: StudioSurfaceSpec | undefined = specs.find((x) => x.id === s.id);
      if (!spec || (spec.heightMm === s.heightMm && spec.widthMm === s.widthMm)) return s;
      const kx: number = spec.widthMm / s.widthMm;
      const ky: number = spec.heightMm / s.heightMm;
      const layers = s.layers.map((l) => {
        const straight: boolean = l.rotation === 0;
        const photo: boolean = straight && l.kind === "image" && (l.mask === "rect" || l.mask === "rounded") && l.bind !== "logo";
        // Figures that run the whole way across (a band, a border) still do.
        const wide: boolean = photo || (straight && l.kind !== "text" && l.kind !== "image" && l.w >= s.widthMm * 0.98);
        const high: boolean = photo || (straight && l.kind !== "text" && l.kind !== "image" && l.h >= s.heightMm * 0.98);
        return {
          ...l,
          ...(wide ? { x: l.x * kx, w: l.w * kx } : { x: (l.x + l.w / 2) * kx - l.w / 2 }),
          ...(high ? { y: l.y * ky, h: l.h * ky } : { y: (l.y + l.h / 2) * ky - l.h / 2 }),
        };
      });
      return { ...surfaceBase(spec), background: s.background, layers };
    }),
  };
}

/**
 * Puzzle: the design on another format (another print file: the heart, the
 * magnetic one). Everything first grows or shrinks by the same factor, so the
 * design fits the new file as it fitted the old; then it is shared out over
 * the new proportions as `pillowToFormat` does — a photo over the whole file
 * still fills it, texts and figures keep their (scaled) size. Turning the same
 * file (lying / upright) is `pillowToFormat` alone: there nothing changes size.
 */
export function puzzleToSize(doc: StudioDoc, specs: readonly StudioSurfaceSpec[]): StudioDoc {
  const scaled: StudioDoc = {
    ...doc,
    surfaces: doc.surfaces.map((s) => {
      const spec: StudioSurfaceSpec | undefined = specs.find((x) => x.id === s.id);
      if (!spec) return s;
      const k: number = Math.min(spec.widthMm / s.widthMm, spec.heightMm / s.heightMm);
      if (!(k > 0) || Math.abs(k - 1) < 1e-9) return s;
      const to = { widthMm: s.widthMm * k, heightMm: s.heightMm * k };
      return { ...s, ...to, layers: s.layers.map((l) => scaleLayer(l, s, to)) };
    }),
  };
  return pillowToFormat(scaled, specs);
}

/** Air kept inside the safe line when a puzzle template is pulled in (mm). */
const SAFE_AIR_MM = 0.5;

/**
 * Puzzle: a template's content inside the safe area of this print file. The square layouts are drawn with a few per
 * cent of margin; the magnetic card (5 mm bleed + 5 mm on 19,5 cm) needs more, so there everything that does not run
 * across the whole file (a photo or band over it all stays as it is) shrinks together towards the middle until each
 * box — a text's letters — is inside the safe line. The arrangement keeps its proportions; a layout that already fits
 * (the classic puzzle) is returned as it was.
 */
export function puzzleIntoSafe(doc: StudioDoc, specs: readonly StudioSurfaceSpec[]): StudioDoc {
  let changed = false;
  const surfaces = doc.surfaces.map((s) => {
    const spec: StudioSurfaceSpec | undefined = specs.find((x) => x.id === s.id) ?? specs[0];
    if (!spec || spec.shape) return s;
    const W: number = s.widthMm;
    const H: number = s.heightMm;
    const m: number = s.safeMm + SAFE_AIR_MM;
    const across = (l: StudioLayer): boolean => {
      const b = layerBounds(l);
      return (b.x <= 0.5 && b.x + b.w >= W - 0.5) || (b.y <= 0.5 && b.y + b.h >= H - 0.5);
    };
    const cx: number = W / 2;
    const cy: number = H / 2;
    let k = 1;
    for (const l of s.layers) {
      if (l.hidden || across(l)) continue;
      const b = l.kind === "text" ? textInkBox(l) : layerBounds(l);
      const limit = (reach: number, room: number): number => (reach > room + 1e-6 ? room / reach : 1);
      k = Math.min(k, limit(cx - b.x, cx - m), limit(b.x + b.w - cx, cx - m), limit(cy - b.y, cy - m), limit(b.y + b.h - cy, cy - m));
    }
    if (!(k < 1 - 1e-6) || !(k > 0.5)) return s;
    changed = true;
    const layers: StudioLayer[] = s.layers.map((l) => {
      if (l.hidden || across(l)) return l;
      const w: number = l.w * k;
      const h: number = l.h * k;
      const x: number = cx + (l.x + l.w / 2 - cx) * k - w / 2;
      const y: number = cy + (l.y + l.h / 2 - cy) * k - h / 2;
      if (l.kind !== "text") return { ...l, x, y, w, h };
      return { ...l, x, y, w, h, sizePt: Math.max(2, l.sizePt * k), ...(l.stroke ? { stroke: { ...l.stroke, widthMm: Math.max(0.05, l.stroke.widthMm * k) } } : {}) };
    });
    return { ...s, layers };
  });
  return changed ? { ...doc, surfaces } : doc;
}
