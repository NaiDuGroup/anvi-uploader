import type { ByteReader } from "@/lib/files/tiffHead";

/**
 * Files that hold more than one picture (a scanned TIFF, an animation). A
 * browser shows and draws only the first one, so a file made from it would
 * lose the others without a word: these go as they were picked. Reads headers
 * only, never pixels.
 */

const text = (b: Uint8Array, at: number, length: number): string => String.fromCharCode(...b.subarray(at, at + length));
const view = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);
const MAX_STEPS = 100_000;

/** Classic and BigTIFF. */
export function isTiff(head: Uint8Array): boolean {
  if (head.length < 4) return false;
  const order: string = text(head, 0, 2);
  const magic: number = order === "II" ? head[2]! | (head[3]! << 8) : order === "MM" ? (head[2]! << 8) | head[3]! : 0;
  return magic === 42 || magic === 43;
}

export async function hasMoreFrames(read: ByteReader): Promise<boolean> {
  const head = await read(0, 32);
  if (isTiff(head)) return (await tiffPageCount(read)) !== 1;
  if (text(head, 0, 4) === "GIF8") return gifFrames(read);
  if (text(head, 0, 4) === "RIFF" && text(head, 8, 4) === "WEBP") return text(head, 12, 4) === "VP8X" && (head[20]! & 2) !== 0;
  if (text(head, 1, 3) === "PNG") return pngFrames(read);
  // HEIF / AVIF: the brands of image sequences.
  if (text(head, 4, 4) === "ftyp") {
    const brands = await read(8, Math.min(256, Math.max(0, view(head).getUint32(0) - 8)));
    return /msf1|hevc|hevx|avis/.test(text(brands, 0, brands.length));
  }
  return false;
}

/** Pages of a TIFF; the small previews some programs add are not pages. Null: no TIFF, or its list of pages cannot be read. */
export async function tiffPageCount(read: ByteReader): Promise<number | null> {
  const head = await read(0, 32);
  if (!isTiff(head)) return null;
  const le: boolean = head[0] === 0x49;
  const big: boolean = (le ? head[2] : head[3]) === 43;
  const offset = (v: DataView, at: number): number => (big ? Number(v.getBigUint64(at, le)) : v.getUint32(at, le));
  const [countSize, entrySize, offsetSize] = big ? [8, 20, 8] : [2, 12, 4];
  if (head.length < (big ? 16 : 8)) return null;
  let at: number = offset(view(head), big ? 8 : 4);
  let pages = 0;
  for (let n = 0; at > 0; n++) {
    if (n >= 1000) return null;
    const c = await read(at, countSize);
    if (c.length < countSize) return null;
    const count: number = big ? offset(view(c), 0) : view(c).getUint16(0, le);
    if (count > 0xffff) return null;
    const ifd = await read(at + countSize, count * entrySize + offsetSize);
    if (ifd.length < count * entrySize + offsetSize) return null;
    const v = view(ifd);
    let preview = false;
    for (let e = 0; e < count * entrySize; e += entrySize) {
      if (v.getUint16(e, le) === 254) preview = (v.getUint32(e + (big ? 12 : 8), le) & 1) === 1;
    }
    if (!preview) pages++;
    at = offset(v, count * entrySize);
  }
  return Math.max(1, pages);
}

/** An animated PNG announces its frames before the first picture data. */
async function pngFrames(read: ByteReader): Promise<boolean> {
  let at = 8;
  for (let n = 0; n < MAX_STEPS; n++) {
    const c = await read(at, 12);
    if (c.length < 12) return false;
    const type: string = text(c, 4, 4);
    if (type === "acTL") return view(c).getUint32(8) > 1;
    if (type === "IDAT" || type === "IEND") return false;
    at += 12 + view(c).getUint32(0);
  }
  return false;
}

async function gifFrames(read: ByteReader): Promise<boolean> {
  const b = await read(0, Number.MAX_SAFE_INTEGER);
  const palette = (flags: number): number => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  const skipBlocks = (from: number): number => {
    let p = from;
    while (p < b.length && b[p]! > 0) p += b[p]! + 1;
    return p + 1;
  };
  let p: number = 13 + palette(b[10] ?? 0);
  let frames = 0;
  while (p < b.length) {
    if (b[p] === 0x21) p = skipBlocks(p + 2);
    else if (b[p] === 0x2c) {
      if (++frames > 1) return true;
      p = skipBlocks(p + 11 + palette(b[p + 9] ?? 0));
    } else break;
  }
  return false;
}

/** What a picked picture is, by its header. */
export interface PictureKind {
  png: boolean;
  /** A JPEG in print colours (four components): drawn by a browser it would come out as RGB. */
  cmyk: boolean;
  /** Taken by a camera or a phone: the maker or the model is in its EXIF, or it is a HEIC. */
  camera: boolean;
}

export async function pictureKind(read: ByteReader): Promise<PictureKind> {
  const head = await read(0, 12);
  const kind: PictureKind = {
    png: text(head, 1, 3) === "PNG",
    cmyk: false,
    camera: text(head, 4, 4) === "ftyp" && /hei[cxms]|mif1/.test(text(head, 8, 4)),
  };
  if (head[0] !== 0xff || head[1] !== 0xd8) return kind;
  let at = 2;
  for (let n = 0; n < MAX_STEPS; n++) {
    const c = await read(at, 10);
    if (c.length < 10 || c[0] !== 0xff) return kind;
    const marker: number = c[1]!;
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { ...kind, cmyk: c[9] === 4 };
    if (marker === 0xda || marker === 0xd9) return kind;
    const length: number = view(c).getUint16(2);
    if (marker === 0xe1 && text(c, 4, 4) === "Exif") kind.camera ||= namesCamera(await read(at + 10, length - 8));
    at += 2 + length;
  }
  return kind;
}

/** Whether the first list of an EXIF block (from its TIFF header) names a maker or a model. */
function namesCamera(b: Uint8Array): boolean {
  if (b.length < 8) return false;
  const v = view(b);
  const le: boolean = b[0] === 0x49;
  const ifd: number = v.getUint32(4, le);
  if (ifd + 2 > b.length) return false;
  for (let i = 0, n = v.getUint16(ifd, le); i < n; i++) {
    const e: number = ifd + 2 + i * 12;
    if (e + 12 > b.length) return false;
    const tag: number = v.getUint16(e, le);
    const length: number = v.getUint32(e + 4, le);
    if ((tag !== 0x010f && tag !== 0x0110) || v.getUint16(e + 2, le) !== 2) continue;
    const from: number = length <= 4 ? e + 8 : v.getUint32(e + 8, le);
    if (/[a-z0-9]/i.test(text(b, from, Math.min(length, 64)))) return true;
  }
  return false;
}

/** Reads a picked file by parts. */
export function fileReader(file: Blob): ByteReader {
  return async (offset, length) => new Uint8Array(await file.slice(offset, Math.min(file.size, offset + length)).arrayBuffer());
}
