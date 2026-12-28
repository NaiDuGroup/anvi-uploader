/**
 * Writes `dpi` into a JPEG's JFIF header, so the file measures the paper it was
 * made for. EXIF goes away: what a browser puts there can hold another density.
 * Other segments (the colour profile too) stay. Null when it is not a JPEG.
 */
export function withJpegDensity(jpeg: Uint8Array, dpi: number): Uint8Array | null {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return null;
  const d: number = Math.max(1, Math.min(0xffff, Math.round(dpi)));
  const jfif: number[] = [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, d >> 8, d & 0xff, d >> 8, d & 0xff, 0, 0];
  const kept: Uint8Array[] = [];
  let p = 2;
  while (p + 4 <= jpeg.length && jpeg[p] === 0xff && ((jpeg[p + 1]! >= 0xe0 && jpeg[p + 1]! <= 0xef) || jpeg[p + 1] === 0xfe)) {
    const end: number = p + 2 + ((jpeg[p + 2]! << 8) | jpeg[p + 3]!);
    if (end > jpeg.length) return null;
    if (jpeg[p + 1] !== 0xe0 && jpeg[p + 1] !== 0xe1) kept.push(jpeg.subarray(p, end));
    p = end;
  }
  const parts: Uint8Array[] = [jpeg.subarray(0, 2), Uint8Array.from(jfif), ...kept, jpeg.subarray(p)];
  const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
  let at = 0;
  for (const x of parts) {
    out.set(x, at);
    at += x.length;
  }
  return out;
}
