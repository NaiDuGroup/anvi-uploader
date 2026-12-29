import { parseJpegHead, parseJpegOrientation } from "@/lib/files/localFileMeta";
import { turnPaper, type PaperCm, type PhotoPx } from "./geometry";
import { withJpegDensity } from "./jfif";
import { fileReader } from "./multiFrame";

/**
 * A picture whose proportions already match its paper: nothing to ask, but the
 * file still has to measure the paper. Here its pixels stay as they are and it
 * only gets the right density.
 */

/** A file this much off the paper at most, mm a side; it still reads as the ordered size in cm. */
export const EXACT_OFF_MM = 0.4;

/** The dpi (`whole`: a whole one) at which the picture's own pixels measure the paper; null when none does. */
export function losslessDpi(px: PhotoPx, paper: PaperCm, whole = true): number | null {
  const p = turnPaper(px, paper);
  const best: number = ((px.width / p.widthCm + px.height / p.heightCm) / 2) * 2.54;
  const dpi: number = whole ? Math.round(best) : best;
  if (dpi < 2) return null;
  const off = (pixels: number, cm: number): number => Math.abs((pixels * 25.4) / dpi - cm * 10);
  return Math.max(off(px.width, p.widthCm), off(px.height, p.heightCm)) <= EXACT_OFF_MM ? dpi : null;
}

/** Pixels as seen and the EXIF turn of a JPEG; null for anything else. */
export function jpegFacts(jpeg: Uint8Array): { px: PhotoPx; orientation: number } | null {
  const head = parseJpegHead(jpeg);
  return head && head.width > 0 && head.height > 0 ? { px: { width: head.width, height: head.height }, orientation: parseJpegOrientation(jpeg) } : null;
}

/** The same JPEG with the paper's density, turned as it was; null when no whole dpi fits (a few pixels too many). */
export function exactJpeg(jpeg: Uint8Array, paper: PaperCm): { bytes: Uint8Array; px: PhotoPx; dpi: number } | null {
  const facts = jpegFacts(jpeg);
  if (!facts) return null;
  const { px, orientation } = facts;
  const dpi = losslessDpi(px, paper);
  const bytes = dpi ? withJpegDensity(jpeg, dpi, orientation) : null;
  // Read back: an unusual header could still hold another density or turn.
  const made = bytes && parseJpegHead(bytes);
  const same: boolean = !!made && made.dpi === dpi && made.width === px.width && made.height === px.height && parseJpegOrientation(bytes!) === orientation;
  return dpi && bytes && same ? { bytes, px, dpi } : null;
}

/**
 * The same PNG with the paper's density. Only the header is read: the pixels
 * of a large sheet stay on the disk. `px` = as seen. Null when it cannot be done.
 */
export async function exactPng(png: Blob, px: PhotoPx, paper: PaperCm): Promise<{ parts: BlobPart[]; dpi: number } | null> {
  const dpi = losslessDpi(px, paper, false);
  if (!dpi) return null;
  const read = fileReader(png);
  const head = await read(0, 33);
  if (head.length < 33 || String.fromCharCode(...head.subarray(1, 4), ...head.subarray(12, 16)) !== "PNGIHDR") return null;
  const parts: BlobPart[] = [head as BlobPart, physChunk(Math.round(dpi / 0.0254)) as BlobPart];
  let at = 33;
  for (let n = 0; n < 1000; n++) {
    const c = await read(at, 8);
    if (c.length < 8) return null;
    const type: string = String.fromCharCode(...c.subarray(4, 8));
    if (type === "IDAT") return { parts: [...parts, png.slice(at)], dpi: Math.round(dpi) };
    const end: number = at + 12 + new DataView(c.buffer).getUint32(0);
    if (type !== "pHYs") parts.push(png.slice(at, end));
    at = end;
  }
  return null;
}

function physChunk(perMetre: number): Uint8Array {
  const b = new Uint8Array(21);
  const v = new DataView(b.buffer);
  v.setUint32(0, 9);
  b.set([0x70, 0x48, 0x59, 0x73], 4);
  v.setUint32(8, perMetre);
  v.setUint32(12, perMetre);
  b[16] = 1;
  v.setUint32(17, crc32(b.subarray(4, 17)));
  return b;
}

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}
