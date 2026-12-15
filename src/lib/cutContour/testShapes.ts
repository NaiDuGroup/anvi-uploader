/** Synthetic artwork for the cut-by-shape tests and sample files (sharp renders the SVG). */
import sharp from "sharp";

/** A curved ribbon banner (two folded tails) on a transparent background, like order #11669. */
export function ribbonBannerSvg(w: number, h: number): string {
  const sx = w / 1063;
  const sy = h / 236;
  const p = (x: number, y: number) => `${(x * sx).toFixed(1)} ${(y * sy).toFixed(1)}`;
  // Main band: arched top and bottom; tails with V notches at both ends.
  const band = `M ${p(150, 40)} Q ${p(531, -10)} ${p(913, 40)} L ${p(913, 170)} Q ${p(531, 120)} ${p(150, 170)} Z`;
  const left = `M ${p(170, 80)} L ${p(10, 95)} L ${p(70, 150)} L ${p(10, 215)} L ${p(170, 205)} Z`;
  const right = `M ${p(893, 80)} L ${p(1053, 95)} L ${p(993, 150)} L ${p(1053, 215)} L ${p(893, 205)} Z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <path d="${left}" fill="#9b1c1c"/><path d="${right}" fill="#9b1c1c"/>
  <path d="${band}" fill="#dc2626" stroke="#7f1d1d" stroke-width="${(6 * sx).toFixed(1)}"/>
  <text x="${w / 2}" y="${(120 * sy).toFixed(1)}" font-family="sans-serif" font-weight="bold" font-size="${(70 * sy).toFixed(1)}" fill="#fff" text-anchor="middle">SALE</text>
</svg>`;
}

export async function ribbonBannerPng(w = 1063, h = 236): Promise<Buffer> {
  return sharp(Buffer.from(ribbonBannerSvg(w, h))).png().toBuffer();
}

/** Transparent canvas with opaque shapes drawn from an SVG body. */
export async function alphaPng(w: number, h: number, body: string): Promise<Buffer> {
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`))
    .png()
    .toBuffer();
}
