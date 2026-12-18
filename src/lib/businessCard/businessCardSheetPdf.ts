/**
 * Sheet-product imposition sheets (business cards, flyers, postcards) as ONE
 * print-ready PDF for the Ricoh: one page per printed side in print order
 * (front, back), each page exactly the physical sheet and filled edge to edge
 * by that side's 300 DPI raster. Duplex printing of the file gives the job.
 *
 * The PNG's compressed pixel data (IDAT) is copied into the PDF unchanged as a
 * FlateDecode image with the PNG predictor, so nothing is decoded, resampled or
 * re-compressed: the page holds bit-for-bit the pixels of the sheet PNG, and a
 * 300 DPI SRA3 sheet costs only its compressed size in memory.
 */

import sharp from "sharp";
import {
  PDFDocument,
  StandardFonts,
  type PDFOperator,
  type PDFRef,
  concatTransformationMatrix,
  degrees,
  drawObject,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setLineCap,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
  LineCapStyle,
} from "pdf-lib";
import { cmToPt } from "@/lib/largeFormat/rollLayoutPdfCore";
import { registrationMarkOperators } from "@/lib/largeFormat/cutFramePdf";

export interface BusinessCardSheetPdfPage {
  /** The sheet raster for one printed side (already turned for duplex if needed). */
  png: Buffer;
  /** Physical sheet size the raster covers. */
  widthCm: number;
  heightCm: number;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export const SHEET_PDF_PNG_INVALID = "sheet_pdf_png_invalid";

interface ParsedPng {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  interlace: number;
  /** Concatenated IDAT payload: one zlib stream of PNG-filtered scanlines. */
  idat: Buffer;
}

export function parsePng(png: Buffer): ParsedPng {
  if (png.length < 33 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error(SHEET_PDF_PNG_INVALID);
  }
  let offset = 8;
  let header: Omit<ParsedPng, "idat"> | null = null;
  const idat: Buffer[] = [];
  while (offset + 8 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("latin1", offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > png.length) throw new Error(SHEET_PDF_PNG_INVALID);
    if (type === "IHDR") {
      header = {
        width: png.readUInt32BE(dataStart),
        height: png.readUInt32BE(dataStart + 4),
        bitDepth: png[dataStart + 8]!,
        colorType: png[dataStart + 9]!,
        interlace: png[dataStart + 12]!,
      };
    } else if (type === "IDAT") {
      idat.push(png.subarray(dataStart, dataEnd));
    } else if (type === "IEND") {
      break;
    }
    offset = dataEnd + 4; // skip CRC
  }
  if (!header || idat.length === 0) throw new Error(SHEET_PDF_PNG_INVALID);
  return { ...header, idat: Buffer.concat(idat) };
}

/** 8-bit, non-interlaced gray or RGB: the IDAT stream is valid PDF Flate + predictor data as-is. */
function isPassThrough(p: ParsedPng): boolean {
  return p.bitDepth === 8 && (p.colorType === 0 || p.colorType === 2) && p.interlace === 0;
}

/**
 * Sheets are flattened on white, so an alpha channel (or 16 bit / palette /
 * interlace) carries nothing visible; re-encode such a PNG once, losslessly, as
 * 8-bit RGB so it can be passed through.
 */
async function passThroughPng(png: Buffer): Promise<ParsedPng> {
  const parsed = parsePng(png);
  if (isPassThrough(parsed)) return parsed;
  const rgb = await sharp(png, { limitInputPixels: false })
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .toColourspace("srgb")
    .png({ palette: false, progressive: false, compressionLevel: 6 })
    .toBuffer();
  const reparsed = parsePng(rgb);
  if (reparsed.bitDepth === 16) {
    // libvips keeps 16 bit for 16-bit input; drop to 8 bit explicitly.
    return parsePng(
      await sharp(rgb, { limitInputPixels: false }).toColourspace("srgb").png({ palette: false }).toBuffer(),
    );
  }
  if (!isPassThrough(reparsed)) throw new Error(SHEET_PDF_PNG_INVALID);
  return reparsed;
}

function embedPngPassThrough(doc: PDFDocument, p: ParsedPng): PDFRef {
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

/** Ricoh slug line: ASCII text in Helvetica, sheet coordinates (mm, top-left origin). */
export interface SheetPdfSlug {
  text: string;
  /** Baseline start (mm from the sheet's left / top edge). */
  xMm: number;
  yMm: number;
  sizePt: number;
  /** 90 = reads bottom-to-top (a slug in a side margin). */
  rotateDeg?: 0 | 90;
}

export interface SheetPdfPage {
  /** Index into the raster list: a raster used by many pages is embedded once. */
  image: number;
  /** Physical sheet the raster covers. */
  widthCm: number;
  heightCm: number;
  /**
   * The page shows only this window of the sheet (mm, top-left origin) — the
   * Purcell cut plane, printed at 100 % centred on the paper. Default: the
   * whole sheet.
   */
  windowMm?: { xMm: number; yMm: number; widthMm: number; heightMm: number };
  /** CameraCut marks 10 mm inside this rectangle of the sheet (mm, top-left origin). */
  marksMm?: { xMm: number; yMm: number; widthMm: number; heightMm: number };
  /** Guillotine crop marks («Стык в стык»): thin black strokes, sheet mm (top-left origin). */
  cropMarksMm?: ReadonlyArray<{ x1Mm: number; y1Mm: number; x2Mm: number; y2Mm: number }>;
  /** Width of the crop-mark strokes (pt). */
  cropMarkWidthPt?: number;
  slug?: SheetPdfSlug | null;
}

const MM = 72 / 25.4;

/**
 * Sheet pages for the Ricoh from 300 DPI sheet rasters. Each raster is embedded
 * ONCE (lossless PNG pass-through) and drawn on every page that uses it, so a
 * run of N identical sheets costs one raster. Pages may carry CameraCut marks
 * and a slug line, drawn as vectors over the raster; with `landscape` a
 * portrait page is turned 90° clockwise (top of the sheet → right edge), every
 * page alike so duplex registration is unchanged.
 */
export async function buildSheetPdf(
  images: readonly Buffer[],
  pages: readonly SheetPdfPage[],
  meta?: { title?: string; landscape?: boolean },
): Promise<Uint8Array> {
  if (pages.length === 0) throw new Error("business_card_layout_no_sides");
  const doc = await PDFDocument.create();
  if (meta?.title) doc.setTitle(meta.title);
  doc.setProducer("anvi print");
  doc.setCreator("anvi print");

  const refs = new Map<number, PDFRef>();
  const refOf = async (i: number): Promise<PDFRef> => {
    let ref = refs.get(i);
    if (!ref) {
      const png = images[i];
      if (!png) throw new Error("business_card_layout_no_sides");
      ref = embedPngPassThrough(doc, await passThroughPng(png));
      refs.set(i, ref);
    }
    return ref;
  };
  const font = pages.some((p) => p.slug) ? await doc.embedFont(StandardFonts.Helvetica) : null;

  for (const page of pages) {
    if (!(page.widthCm > 0) || !(page.heightCm > 0)) {
      throw new Error("business_card_layout_bad_sheet_size");
    }
    const ref = await refOf(page.image);
    const sheetW = cmToPt(page.widthCm);
    const sheetH = cmToPt(page.heightCm);
    const sheetHmm = page.heightCm * 10;
    const win = page.windowMm ?? { xMm: 0, yMm: 0, widthMm: page.widthCm * 10, heightMm: sheetHmm };
    const winW = win.widthMm * MM;
    const winH = win.heightMm * MM;
    const turn = Boolean(meta?.landscape) && winH > winW;
    const pageW = turn ? winH : winW;
    const pageH = turn ? winW : winH;
    const pdfPage = doc.addPage([pageW, pageH]);
    const name = pdfPage.node.newXObject("Sheet", ref);
    // Sheet space (pt, bottom-left origin) → page: window to the origin, then the turn.
    const ops: PDFOperator[] = [pushGraphicsState()];
    if (turn) ops.push(concatTransformationMatrix(0, -1, 1, 0, 0, winW));
    if (page.windowMm) ops.push(concatTransformationMatrix(1, 0, 0, 1, -win.xMm * MM, -(sheetHmm - win.yMm - win.heightMm) * MM));
    ops.push(
      pushGraphicsState(),
      concatTransformationMatrix(sheetW, 0, 0, sheetH, 0, 0),
      drawObject(name),
      popGraphicsState(),
    );
    if (page.marksMm) {
      const m = page.marksMm;
      ops.push(
        pushGraphicsState(),
        concatTransformationMatrix(1, 0, 0, 1, m.xMm * MM, (sheetHmm - m.yMm - m.heightMm) * MM),
        ...registrationMarkOperators(m.widthMm, m.heightMm),
        popGraphicsState(),
      );
    }
    if (page.cropMarksMm && page.cropMarksMm.length > 0) {
      ops.push(
        pushGraphicsState(),
        setStrokingRgbColor(0, 0, 0),
        setLineWidth(page.cropMarkWidthPt ?? 0.3),
        setLineCap(LineCapStyle.Butt),
      );
      for (const m of page.cropMarksMm) {
        ops.push(moveTo(m.x1Mm * MM, (sheetHmm - m.y1Mm) * MM), lineTo(m.x2Mm * MM, (sheetHmm - m.y2Mm) * MM), stroke());
      }
      ops.push(popGraphicsState());
    }
    pdfPage.pushOperators(...ops);
    if (page.slug && font) {
      const sl = page.slug;
      pdfPage.drawText(asciiSlug(sl.text), {
        x: sl.xMm * MM,
        y: (sheetHmm - sl.yMm) * MM,
        size: sl.sizePt,
        font,
        color: rgb(0, 0, 0),
        ...(sl.rotateDeg === 90 ? { rotate: degrees(90) } : {}),
      });
    }
    pdfPage.pushOperators(popGraphicsState());
    // The page is the finished print size (no extra margins).
    pdfPage.setTrimBox(0, 0, pageW, pageH);
  }

  return doc.save({ useObjectStreams: false });
}

/** Helvetica (WinAnsi) only: anything outside printable ASCII becomes «?». */
export function asciiSlug(text: string): string {
  return text.replace(/[^\x20-\x7e]/g, "?");
}

/**
 * One page per sheet side, in the given order. Each page's MediaBox is the
 * physical sheet, the raster stretched over the whole page (its pixel size is
 * the sheet at 300 DPI, so this is 1:1 up to sub-pixel rounding).
 */
export async function buildBusinessCardSheetPdf(
  pages: readonly BusinessCardSheetPdfPage[],
  meta?: { title?: string; landscape?: boolean },
): Promise<Uint8Array> {
  return buildSheetPdf(
    pages.map((p) => p.png),
    pages.map((p, image) => ({ image, widthCm: p.widthCm, heightCm: p.heightCm })),
    meta,
  );
}
