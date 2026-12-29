/**
 * Writes `dpi` into a JPEG's header, so the file measures the paper it was
 * made for. The old EXIF and Photoshop blocks go away: they can hold another
 * density. Other segments (the colour profile too) stay, and so does the way
 * the picture is turned (`orientation`, EXIF 1–8). Null when it is not a JPEG.
 *
 * The density goes into a JFIF header, but not where that header would change
 * the colours (`jfifSafe`): there it is written as EXIF.
 */
export function withJpegDensity(jpeg: Uint8Array, dpi: number, orientation = 1): Uint8Array | null {
  if (jpeg.length < 4 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return null;
  const d: number = Math.max(1, Math.min(0xffff, Math.round(dpi)));
  const jfif: number[] = [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, d >> 8, d & 0xff, d >> 8, d & 0xff, 0, 0];
  const kept: Uint8Array[] = [];
  let p = 2;
  while (p + 4 <= jpeg.length && jpeg[p] === 0xff && ((jpeg[p + 1]! >= 0xe0 && jpeg[p + 1]! <= 0xef) || jpeg[p + 1] === 0xfe)) {
    const end: number = p + 2 + ((jpeg[p + 2]! << 8) | jpeg[p + 3]!);
    if (end > jpeg.length) return null;
    if (![0xe0, 0xe1, 0xed].includes(jpeg[p + 1]!)) kept.push(jpeg.subarray(p, end));
    p = end;
  }
  const safe: boolean = jfifSafe(jpeg);
  const parts: Uint8Array[] = [
    jpeg.subarray(0, 2),
    ...(safe ? [Uint8Array.from(jfif)] : []),
    ...(!safe || orientation !== 1 ? [exifDensity(d, orientation)] : []),
    ...kept,
    jpeg.subarray(p),
  ];
  const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0));
  let at = 0;
  for (const x of parts) {
    out.set(x, at);
    at += x.length;
  }
  return out;
}

/**
 * JFIF says «grey or YCbCr». A file without it can hold RGB or CMYK instead,
 * told by Adobe's marker or by the names of its components: adding JFIF there
 * would turn the colours around.
 */
function jfifSafe(jpeg: Uint8Array): boolean {
  let adobe: number | null = null;
  let p = 2;
  while (p + 4 <= jpeg.length && jpeg[p] === 0xff) {
    const marker: number = jpeg[p + 1]!;
    if (marker === 0xff) {
      p++;
      continue;
    }
    const at: number = p + 4;
    const is = (name: string): boolean => [...name].every((c, i) => jpeg[at + i] === c.charCodeAt(0));
    if (marker === 0xe0 && is("JFIF")) return true;
    if (marker === 0xee && is("Adobe")) adobe = jpeg[at + 11] ?? 0;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const n: number = jpeg[at + 5] ?? 0;
      if (n === 1) return true;
      return n === 3 && (adobe != null ? adobe === 1 : [1, 2, 3].every((id, i) => jpeg[at + 6 + i * 3] === id));
    }
    if (marker === 0xda || marker === 0xd9) return false;
    p += 2 + ((jpeg[p + 2]! << 8) | jpeg[p + 3]!);
  }
  return false;
}

/** The smallest EXIF block with a density and a turn. */
function exifDensity(dpi: number, orientation: number): Uint8Array {
  const entry = (tag: number, type: number, value: number[]): number[] => [tag >> 8, tag & 0xff, 0, type, 0, 0, 0, 1, ...value];
  const [hi, lo] = [dpi >> 8, dpi & 0xff];
  const SHORT = 3;
  const RATIONAL = 5;
  const tiff: number[] = [
    ...[0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 4],
    ...entry(0x0112, SHORT, [0, orientation, 0, 0]),
    ...entry(0x011a, RATIONAL, [0, 0, 0, 62]),
    ...entry(0x011b, RATIONAL, [0, 0, 0, 70]),
    ...entry(0x0128, SHORT, [0, 2, 0, 0]),
    ...[0, 0, 0, 0],
    ...[0, 0, hi, lo, 0, 0, 0, 1],
    ...[0, 0, hi, lo, 0, 0, 0, 1],
  ];
  return Uint8Array.from([0xff, 0xe1, 0, tiff.length + 8, 0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]);
}
