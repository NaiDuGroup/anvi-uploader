/**
 * Side of the cushion that faces the viewer: `angle` (radians) is between the
 * camera and the front. Seen on its edge it keeps the side shown before, so
 * the switch does not flicker there. Pure.
 */
export function facingSide(before: "front" | "back" | null, angle: number): "front" | "back" {
  const toFront: number = Math.cos(angle);
  if (before != null && Math.abs(toFront) < 0.12) return before;
  return toFront >= 0 ? "front" : "back";
}
