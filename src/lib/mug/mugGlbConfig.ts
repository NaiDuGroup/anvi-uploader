import type { MugShape } from "./mugShape";

/**
 * Customer 3D mugs on the studio's own GLB model (see `mugGlb.ts`). Set to
 * false to go back to the mug lathed from its sizes everywhere. Browser-safe,
 * no three.js: the Studio reads it before the 3D code loads.
 */
export const MUG_3D_GLB_ENABLED = true;

export const MUG_GLB_URL = "/mug_full_separated.glb";

/** Clearly conical mugs (top and bottom differ by more than this share) keep the lathed shape. */
export const MUG_GLB_MAX_TAPER = 0.08;

/** Which catalog mugs are shown with the GLB model (the rest: lathed from sizes). */
export function mugUsesGlb(shape: Pick<MugShape, "topDiameterCm" | "bottomDiameterCm">): boolean {
  if (!MUG_3D_GLB_ENABLED) return false;
  const a: number = shape.topDiameterCm;
  const b: number = shape.bottomDiameterCm;
  return Math.abs(a - b) / Math.max(a, b) <= MUG_GLB_MAX_TAPER;
}
