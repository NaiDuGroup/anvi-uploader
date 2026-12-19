/**
 * PNG → PDF image without decoding: the PNG's compressed pixel data (IDAT) is
 * copied into the PDF unchanged as a FlateDecode image with the PNG predictor,
 * so nothing is decoded, resampled or re-compressed. Works on plain
 * `Uint8Array`s (no Node `Buffer`), so the server sheet PDFs
 * (`businessCardSheetPdf.ts`) and the browser booklet tool share it.
 */

import type { PDFDocument, PDFRef } from "pdf-lib";

export const SHEET_PDF_PNG_INVALID = "sheet_pdf_png_invalid";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

export interface ParsedPng {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
  /** Concatenated IDAT payload: one zlib stream of PNG-filtered scanlines. */
  idat: Uint8Array;
}

function chunkType(png: Uint8Array, at: number): string {
  return String.fromCharCode(png[at]!, png[at + 1]!, png[at + 2]!, png[at + 3]!);
}

export function parsePng(png: Uint8Array): ParsedPng {
  if (png.length < 33 || PNG_SIGNATURE.some((byte, i) => png[i] !== byte)) {
    throw new Error(SHEET_PDF_PNG_INVALID);
  }
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let offset = 8;
  let header: Omit<ParsedPng, "idat"> | null = null;
  const idat: Uint8Array[] = [];
  let idatLength = 0;
  while (offset + 8 <= png.length) {
    const length = view.getUint32(offset);
    const type = chunkType(png, offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > png.length) throw new Error(SHEET_PDF_PNG_INVALID);
    if (type === "IHDR") {
      header = {
        width: view.getUint32(dataStart),
        height: view.getUint32(dataStart + 4),
        bitDepth: png[dataStart + 8]!,
        colorType: png[dataStart + 9]!,
        interlace: png[dataStart + 12]!,
      };
    } else if (type === "IDAT") {
      idat.push(png.subarray(dataStart, dataEnd));
      idatLength += length;
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4; // skip CRC
  }
  if (!header || idat.length === 0) throw new Error(SHEET_PDF_PNG_INVALID);
  const joined = idat.length === 1 ? idat[0]! : new Uint8Array(idatLength);
  if (idat.length > 1) {
    let at = 0;
    for (const part of idat) {
      joined.set(part, at);
      at += part.length;
    }
  }
  return { ...header, idat: joined };
}

/** 8-bit, non-interlaced gray or RGB: the IDAT stream is valid PDF Flate + predictor data as-is. */
export function isPngPassThrough(p: ParsedPng): boolean {
  return p.bitDepth === 8 && (p.colorType === 0 || p.colorType === 2) && p.interlace === 0;
}

/** Register the PNG's pixel stream as an image XObject (check {@link isPngPassThrough} first). */
export function embedPngPassThrough(doc: PDFDocument, p: ParsedPng): PDFRef {
  const colors = p.colorType === 2 ? 3 : 1;
  const stream = doc.context.stream(p.idat, {
    Type: "XObject",
    Subtype: "Image",
    Width: p.width,
    Height: p.height,
    ColorSpace: colors === 3 ? "DeviceRGB" : "DeviceGray",
    BitsPerComponent: 8,
    Filter: "FlateDecode",
    DecodeParms: {
      Predictor: 15,
      Colors: colors,
      BitsPerComponent: 8,
      Columns: p.width,
    },
  });
  return doc.context.register(stream);
}
