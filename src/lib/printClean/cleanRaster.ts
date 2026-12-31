/**
 * Clean copy of a stored picture for the printer, and a before / after picture
 * of it. Server only (sharp).
 */
import sharp from "sharp";
import { rasterMeta } from "@/lib/files/fileMeta";
import {
  cleanAlphaInPlace,
  type PrintCleanReport,
  type PrintCleanStrength,
} from "./cleanAlpha";

const SHARP_OPTS = { limitInputPixels: false, failOn: "none" as const };
const COMPARE_MAX_PX = 900;

export type CleanRasterResult =
  | { kind: "not_transparent" }
  | { kind: "ok"; report: PrintCleanReport; changed: boolean; width: number; height: number; rgba: Buffer; density: number | null };

/** Decode upright and clean. Throws when the bytes are not a picture. */
export async function cleanRaster(buffer: Buffer, strength: PrintCleanStrength): Promise<CleanRasterResult> {
  const meta = await sharp(buffer, SHARP_OPTS).metadata();
  if (!meta.hasAlpha) return { kind: "not_transparent" };
  // From the header: sharp says 72 dpi for a file that has none.
  const density = (await rasterMeta(buffer)).dpi;
  // Raw pixels come out as sRGB whatever profile the file has, as in the film layouts.
  const { data, info } = await sharp(buffer, SHARP_OPTS)
    .rotate()
    .toColourspace("srgb")
    .ensureAlpha()
    .raw({ depth: "uchar" })
    .toBuffer({ resolveWithObject: true });
  const { report, changed } = cleanAlphaInPlace(data, info.width, info.height, { strength, dpi: density });
  return { kind: "ok", report, changed, width: info.width, height: info.height, rgba: data, density };
}

/** libvips writes 25.4 dpi into a PNG that has none: a printer would believe it, so the chunk goes. */
function dropPngDensity(png: Buffer): Buffer {
  // Chunks: length (4) + type (4) + data + crc (4), after the 8-byte signature; pHYs stands before the pixels.
  for (let at = 8; at + 12 <= png.length; ) {
    const size = png.readUInt32BE(at) + 12;
    const type = png.toString("latin1", at + 4, at + 8);
    if (type === "pHYs") return Buffer.concat([png.subarray(0, at), png.subarray(at + size)]);
    if (type === "IDAT") break;
    at += size;
  }
  return png;
}

/** PNG with the pixels and the dpi of the file; a file without dpi stays without. */
export async function encodeCleanPng(r: Extract<CleanRasterResult, { kind: "ok" }>): Promise<Buffer> {
  const img = sharp(r.rgba, { raw: { width: r.width, height: r.height, channels: 4 }, ...SHARP_OPTS });
  const png = await (r.density ? img.withMetadata({ density: r.density }) : img).png({ compressionLevel: 6 }).toBuffer();
  return r.density ? png : dropPngDensity(png);
}

function shrink(img: sharp.Sharp): Promise<Buffer> {
  return img
    .resize(COMPARE_MAX_PX, COMPARE_MAX_PX, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 88 })
    .toBuffer();
}

/** Small transparent pictures of the file as it came and as it will be printed. */
export async function compareCleanPictures(
  buffer: Buffer,
  r: Extract<CleanRasterResult, { kind: "ok" }>,
): Promise<{ before: string; after: string }> {
  const [before, after] = await Promise.all([
    shrink(sharp(buffer, SHARP_OPTS).rotate()),
    shrink(sharp(r.rgba, { raw: { width: r.width, height: r.height, channels: 4 }, ...SHARP_OPTS })),
  ]);
  const url = (b: Buffer): string => `data:image/webp;base64,${b.toString("base64")}`;
  return { before: url(before), after: url(after) };
}
