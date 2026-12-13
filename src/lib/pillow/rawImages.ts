/**
 * Image bytes that can go into a PDF as they are: an ordinary JPEG (its own
 * stream) and an RGB PNG from a canvas (its deflated rows). Pure.
 */

const ascii = (b: Uint8Array, at: number, text: string): boolean =>
  at + text.length <= b.length && [...text].every((c, i) => b[at + i] === c.charCodeAt(0));

function includes(b: Uint8Array, from: number, to: number, pattern: readonly number[]): boolean {
  outer: for (let i = from; i + pattern.length <= to; i += 1) {
    for (let k = 0; k < pattern.length; k += 1) if (b[i + k] !== pattern[k]) continue outer;
    return true;
  }
  return false;
}

/** «sRGB» in a colour profile's description, plain or UTF-16. */
const SRGB_ASCII = [0x73, 0x52, 0x47, 0x42];
const SRGB_UTF16 = [0x73, 0, 0x52, 0, 0x47, 0, 0x42];

function exifOrientation(b: Uint8Array, start: number, end: number): number {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (start + 8 > end) return 1;
  const little: boolean = ascii(b, start, "II");
  const ifd: number = start + v.getUint32(start + 4, little);
  if (ifd + 2 > end) return 1;
  const count: number = v.getUint16(ifd, little);
  for (let i = 0; i < count; i += 1) {
    const e: number = ifd + 2 + i * 12;
    if (e + 12 > end) break;
    if (v.getUint16(e, little) === 0x0112) return v.getUint16(e + 8, little);
  }
  return 1;
}

/**
 * Size of a JPEG that prints the same from its original bytes as through a
 * canvas: complete, 8-bit YCbCr in three components, upright, sRGB (or no
 * profile — read as sRGB). Null for anything else: CMYK, grey, rotated by
 * EXIF, a wide-gamut profile (phone photos in Display P3), cut off.
 */
export function ordinaryJpegSize(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  if (b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return null;
  let size: { width: number; height: number } | null = null;
  let at = 2;
  while (at + 4 <= b.length) {
    if (b[at] !== 0xff) return null;
    const marker: number = b[at + 1]!;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xda) return size;
    const start: number = at + 4;
    const end: number = at + 2 + ((b[at + 2]! << 8) | b[at + 3]!);
    if (end > b.length || end < start) return null;
    if (marker === 0xe1 && ascii(b, start, "Exif\0\0")) {
      try {
        if (exifOrientation(b, start + 6, end) !== 1) return null;
      } catch {
        return null;
      }
    } else if (marker === 0xe2 && ascii(b, start, "ICC_PROFILE\0")) {
      // The description sits in the first chunk; a profile we cannot name is not «ordinary».
      const first: boolean = b[start + 12] === 1;
      if (first && !includes(b, start, end, SRGB_ASCII) && !includes(b, start, end, SRGB_UTF16)) return null;
    } else if (marker === 0xee && ascii(b, start, "Adobe")) {
      if (b[start + 11] !== 1) return null;
    } else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      // Baseline, extended and progressive only; 3 components not named «R», «G», «B».
      if (marker > 0xc2 || b[start] !== 8 || b[start + 5] !== 3 || b[start + 6] === 0x52) return null;
      size = { height: (b[start + 1]! << 8) | b[start + 2]!, width: (b[start + 3]! << 8) | b[start + 4]! };
      if (!(size.width > 0 && size.height > 0)) return null;
    }
    at = end;
  }
  return null;
}

/** Deflated rows of an 8-bit RGB, not interlaced PNG (what an opaque canvas saves); null for other kinds. */
export function rgbPngRows(b: Uint8Array): { width: number; height: number; rows: Uint8Array } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 45 || v.getUint32(0) !== 0x89504e47 || !ascii(b, 12, "IHDR")) return null;
  if (b[24] !== 8 || b[25] !== 2 || b[28] !== 0) return null;
  const parts: Uint8Array[] = [];
  for (let at = 8; at + 12 <= b.length; ) {
    const length: number = v.getUint32(at);
    if (at + 12 + length > b.length) return null;
    if (ascii(b, at + 4, "IDAT")) parts.push(b.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  if (parts.length === 0) return null;
  const rows = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let to = 0;
  for (const p of parts) {
    rows.set(p, to);
    to += p.length;
  }
  return { width: v.getUint32(16), height: v.getUint32(20), rows };
}
