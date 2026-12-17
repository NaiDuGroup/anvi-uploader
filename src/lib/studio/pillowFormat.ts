import { scaleLayer, type StudioDoc } from "./document";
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
