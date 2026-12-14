import type { StudioDoc } from "./document";
import { surfaceBase, type StudioSurfaceSpec } from "./surfaces";

/**
 * The design in the other format (`specs` of that format). The width is the
 * same, so only the height is shared out anew: photos of a straight shape
 * take their part of it (a full-size one still fills the print), texts, hearts
 * and circles keep their size and move. There and back changes nothing.
 */
export function pillowToFormat(doc: StudioDoc, specs: readonly StudioSurfaceSpec[]): StudioDoc {
  return {
    ...doc,
    surfaces: doc.surfaces.map((s) => {
      const spec: StudioSurfaceSpec | undefined = specs.find((x) => x.id === s.id);
      if (!spec || (spec.heightMm === s.heightMm && spec.widthMm === s.widthMm)) return s;
      const k: number = spec.heightMm / s.heightMm;
      const layers = s.layers.map((l) => {
        const stretch: boolean =
          (l.kind === "image" && l.rotation === 0 && (l.mask === "rect" || l.mask === "rounded") && l.bind !== "logo") ||
          (l.kind !== "text" && l.rotation === 0 && l.h >= s.heightMm * 0.98);
        return stretch ? { ...l, y: l.y * k, h: l.h * k } : { ...l, y: (l.y + l.h / 2) * k - l.h / 2 };
      });
      return { ...surfaceBase(spec), background: s.background, layers };
    }),
  };
}
