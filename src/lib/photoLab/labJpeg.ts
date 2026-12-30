import { deflateSync } from "node:zlib";
import sharp from "sharp";

/**
 * The lab prints JPG only. A JPG goes as the customer uploaded it (no second
 * compression); PNG, WebP, TIFF, AVIF and HEIC become a JPG with the picture
 * upright and its colours converted to sRGB. The type is read from the bytes:
 * a file name may lie. Anything that is not a readable picture throws, so the
 * shipment can name the file instead of dropping it. Server only.
 */
export class NotConvertibleError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "NotConvertibleError";
  }
}

const QUALITY = { quality: 95, chromaSubsampling: "4:4:4" } as const;
/** Largest picture taken (pixels): sharp's own guard, enough for a 16000×16000 scan. */
const MAX_PIXELS = 268_402_689;

export type PictureKind = "jpeg" | "heic" | "other";

const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]);

export function pictureKind(bytes: Buffer): PictureKind {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length > 16 && bytes.toString("latin1", 4, 8) === "ftyp") {
    const end = Math.min(bytes.length, bytes.readUInt32BE(0), 128);
    const brands = [bytes.toString("latin1", 8, 12)];
    for (let i = 16; i + 4 <= end; i += 4) brands.push(bytes.toString("latin1", i, i + 4));
    // An AVIF may list «mif1» too: sharp reads it itself.
    if (!brands.includes("avif") && !brands.includes("avis") && brands.some((b) => HEIC_BRANDS.has(b))) return "heic";
  }
  return "other";
}

/** The picture as JPG bytes. Throws {@link NotConvertibleError}. */
export async function toLabJpeg(bytes: Buffer): Promise<Buffer> {
  try {
    const kind = pictureKind(bytes);
    if (kind === "jpeg") return await checkedJpeg(bytes);
    if (kind === "heic") return await heicToJpeg(bytes);
    const meta = await sharp(bytes, { limitInputPixels: MAX_PIXELS }).metadata();
    // A document or a drawing is not a photo: its size in pixels would be a guess.
    if (!meta.format || !["png", "webp", "tiff", "heif", "gif"].includes(meta.format)) {
      throw new NotConvertibleError(`format ${meta.format ?? "unknown"}`);
    }
    return await finishJpeg(sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: "truncated" }));
  } catch (e) {
    if (e instanceof NotConvertibleError) throw e;
    throw new NotConvertibleError(e instanceof Error ? e.message.slice(0, 200) : String(e));
  }
}

const finishJpeg = (image: sharp.Sharp): Promise<Buffer> =>
  image.rotate().flatten({ background: "#ffffff" }).toColourspace("srgb").jpeg(QUALITY).toBuffer();

async function checkedJpeg(bytes: Buffer): Promise<Buffer> {
  const image = sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: "truncated" });
  // CMYK out of a layout program: the lab's machine expects RGB.
  if ((await image.metadata()).space === "cmyk") return finishJpeg(image);
  // Reads the picture to its end, cheaply: half an upload must not reach the lab.
  await image.resize(64, 64, { fit: "inside" }).raw().toBuffer();
  return bytes;
}

async function heicToJpeg(bytes: Buffer): Promise<Buffer> {
  // Loaded only when a HEIC comes: the decoder is a 1.5 MB wasm bundle.
  const { default: decode } = await import("heic-decode");
  // The decoder turns the picture upright itself.
  const { width, height, data } = await decode({ buffer: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) });
  const png = await sharp(Buffer.from(data.buffer, data.byteOffset, data.byteLength), { raw: { width, height, channels: 4 } })
    .png({ compressionLevel: 0 })
    .toBuffer();
  const icc = heicIccProfile(bytes);
  return finishJpeg(sharp(icc ? pngWithProfile(png, icc) : png, { limitInputPixels: MAX_PIXELS }));
}

/** The colour profile of a HEIC (iPhones: Display P3): the `colr` box of type «prof». */
export function heicIccProfile(bytes: Buffer): Buffer | null {
  // The boxes before the picture data only.
  for (let at = bytes.indexOf("colrprof", 0, "latin1"); at >= 4; at = bytes.indexOf("colrprof", at + 8, "latin1")) {
    const size = bytes.readUInt32BE(at - 4);
    const icc = bytes.subarray(at + 8, at - 4 + size);
    if (size > 140 && icc.length === size - 12 && icc.readUInt32BE(0) === icc.length && icc.toString("latin1", 36, 40) === "acsp") return icc;
  }
  return null;
}

/** The same PNG tagged with a colour profile (an `iCCP` chunk after the header). */
function pngWithProfile(png: Buffer, icc: Buffer): Buffer {
  const afterHeader = 8 + 25;
  const data = Buffer.concat([Buffer.from("icc\0\0", "latin1"), deflateSync(icc)]);
  const typed = Buffer.concat([Buffer.from("iCCP", "latin1"), data]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed));
  return Buffer.concat([png.subarray(0, afterHeader), len, typed, crc, png.subarray(afterHeader)]);
}

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
