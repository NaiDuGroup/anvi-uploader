import type { StudioLayer, StudioSurface } from "./document";

/**
 * Turning the 3D mug towards the edited part of the wrap. The label cylinder
 * maps the print's u (0 = left edge, 1 = right edge) to θ = thetaStart + u ·
 * thetaLength, θ = 0 facing +Z; rotating the mug by φ around Y moves θ to θ + φ.
 * Pure.
 */

/** Angle (rad) on the mug of a layer's centre. */
export function mugLayerTheta(layer: Pick<StudioLayer, "x" | "w">, surface: Pick<StudioSurface, "widthMm">, thetaStart: number, thetaLength: number): number {
  const u: number = Math.max(0, Math.min(1, (layer.x + layer.w / 2) / surface.widthMm));
  return thetaStart + u * thetaLength;
}

/** Mug rotation that shows angle θ to a camera at azimuth `cameraAzimuth` (rad, 0 = +Z). */
export function mugFacingRotation(theta: number, cameraAzimuth = 0): number {
  return cameraAzimuth - theta;
}

/** `to` moved by whole turns so it is the nearest to `from` (no spinning the long way round). */
export function nearestAngle(from: number, to: number): number {
  const twoPi: number = Math.PI * 2;
  let d: number = (to - from) % twoPi;
  if (d > Math.PI) d -= twoPi;
  if (d < -Math.PI) d += twoPi;
  return from + d;
}

/**
 * Smallest turn away from facing the print straight on (rad) at which the
 * handle (on the far side, −Z) shows `peekCm` past the body's silhouette:
 * (r + reach)·sin φ = r + peek. A mug without a handle needs none.
 */
export function mugHandlePeekAngle(radiusCm: number, reachCm: number, peekCm = 0.7): number {
  if (!(reachCm > 0) || !(radiusCm > 0)) return 0;
  return Math.asin(Math.min(0.95, (radiusCm + Math.min(peekCm, reachCm * 0.6)) / (radiusCm + reachCm)));
}

/** How far the handle shows past the body (cm) when the mug fills its picture («Оформление», the template thumbnails). */
export const MUG_CLOSE_HANDLE_PEEK_CM = 1.6;

/** Kept free on each side of the handle's middle (rad): the handle is about 1.6 cm wide where it meets the wall. */
const HANDLE_CLEAR_RAD = 0.2;

/**
 * A still picture of the mug that should show both the handle and the design:
 * `face`, the angle to turn to the viewer (as «Оформление» opens,
 * `mugThetaWithHandle`), and `slide`, how far the print is moved round the
 * wall after it, so a design in the middle of the wrap is not turned half
 * away. Only as far as the unprinted strip at the handle allows (`thetaLength`:
 * the arc of the print), so the print never runs under the handle.
 */
export function mugStillTurn(theta: number, peek: number, thetaLength: number): { face: number; slide: number } {
  const face: number = mugThetaWithHandle(theta, peek);
  const free: number = Math.max(0, Math.PI - thetaLength / 2 - HANDLE_CLEAR_RAD);
  return { face, slide: Math.max(-free, Math.min(free, face - theta)) };
}

/**
 * The angle to face for a «Față» / opening view: θ itself when the handle
 * already shows beside the body, else turned to ±`peek` so it does (the side
 * θ leans to; straight on → the handle shows on the right).
 */
export function mugThetaWithHandle(theta: number, peek: number): number {
  if (peek <= 0) return theta;
  const twoPi: number = Math.PI * 2;
  let t: number = theta % twoPi;
  if (t > Math.PI) t -= twoPi;
  if (t < -Math.PI) t += twoPi;
  if (Math.abs(t) >= peek) return theta;
  return theta - t + (t < 0 ? -peek : peek);
}
