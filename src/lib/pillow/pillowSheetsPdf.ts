"use strict";

/**
 * Pillow A3 sheets as a PDF: every picture is its own image on a white page
 * and the cut outline is a vector line (1 px of the 300 dpi sheet), at exactly
 * the positions of `composePillowSheetPng`. An ordinary JPEG keeps its
 * original bytes, so a photo page weighs as much as the photo; everything else
 * is drawn on a canvas at 300 dpi, as the whole sheet was before.
 */

import { PDFDocument, PDFName, type PDFRef, type PDFOperator, popGraphicsState, pushGraphicsState, concatTransformationMatrix, drawObject, setLineWidth, setStrokingRgbColor, rectangle, stroke } from "pdf-lib";
import {
  canvasToPngBlob,
  disposeBitmap,
  drawRotatedContain,
  drawUprightContain,
  loadImageBitmap,
} from "@/lib/mug/composeMugSheetPng";
import {
  PILLOW_SHEET_HEIGHT_CM,
  PILLOW_SHEET_WIDTH_CM,
  computePillowSheetLayout,
  type PillowPrintSizeCm,
  type PillowSheetSlot,
} from "./composePillowSheetPng";
import { checkPillowArtwork } from "./pillowArtwork";
import { ordinaryJpegSize, rgbPngRows } from "./rawImages";

const POINTS_PER_CM = 72 / 2.54;

/**
 * Original JPEG bytes are used only near the print resolution: printers may
 * enlarge a small picture in blocks and thin out a huge one, the canvas does
 * both smoothly.
 */
const RAW_JPEG_MIN_DPI = 200;
const RAW_JPEG_MAX_DPI = 600;

/** One picture ready for the PDF. `fill`: drawn over the whole design area (white bars included). */
export interface PillowPdfImage {
  bytes: Uint8Array;
  width: number;
  height: number;
  kind: "jpeg" | "png";
  fill: boolean;
  aspectWarning: boolean;
}

/** Decodes the file (throws when it is not a readable picture) and picks how it goes into the PDF. */
export async function preparePillowImage(file: File, size: PillowPrintSizeCm): Promise<PillowPdfImage> {
  const layout = computePillowSheetLayout({ count: 1, size });
  const bitmap = await loadImageBitmap(file);
  try {
    if (bitmap.width === 0 || bitmap.height === 0) throw new Error("Picture decoded to zero dimensions");
    const check = checkPillowArtwork(bitmap, size)!;
    const aspectWarning: boolean = check.white === "ratio";
    if (!layout.rotated && check.dpi >= RAW_JPEG_MIN_DPI && check.dpi <= RAW_JPEG_MAX_DPI) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const jpeg = ordinaryJpegSize(bytes);
      if (jpeg && jpeg.width === bitmap.width && jpeg.height === bitmap.height) {
        return { bytes, ...jpeg, kind: "jpeg", fill: false, aspectWarning };
      }
    }
    // The design area of the sheet, pixel for pixel as the sheet composer draws it.
    const slot: PillowSheetSlot = { ...layout.slots[0]!, designXPx: 0, designYPx: 0 };
    const canvas = document.createElement("canvas");
    canvas.width = slot.designWidthPx;
    canvas.height = slot.designHeightPx;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("2D canvas context is unavailable");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (layout.rotated) drawRotatedContain(ctx, bitmap, slot, { width: slot.designHeightPx, height: slot.designWidthPx });
    else drawUprightContain(ctx, bitmap, slot);
    const png = new Uint8Array(await (await canvasToPngBlob(canvas)).arrayBuffer());
    // Free the pixels now: a long batch must not keep a canvas per picture.
    canvas.width = 0;
    const rows = rgbPngRows(png);
    return rows
      ? { bytes: rows.rows, width: rows.width, height: rows.height, kind: "png", fill: true, aspectWarning }
      : { bytes: png, width: slot.designWidthPx, height: slot.designHeightPx, kind: "png", fill: true, aspectWarning };
  } finally {
    disposeBitmap(bitmap);
  }
}

/** A PDF being put together; a picture used on several pages is stored once. */
export class PillowPdf {
  private readonly refs = new Map<PillowPdfImage, PDFRef>();
  private bytesTotal = 0;
  private constructor(private readonly pdf: PDFDocument) {}

  static async create(): Promise<PillowPdf> {
    const pdf = await PDFDocument.create();
    pdf.setTitle("Pillow sheets");
    return new PillowPdf(pdf);
  }

  get pageCount(): number {
    return this.pdf.getPageCount();
  }

  /** Size of the file with these pictures added (pages and outlines take next to nothing). */
  sizeWith(images: readonly PillowPdfImage[]): number {
    return [...new Set(images)].reduce((n, i) => (this.refs.has(i) ? n : n + i.bytes.length), this.bytesTotal);
  }

  async addSheet(images: readonly PillowPdfImage[], size: PillowPrintSizeCm): Promise<void> {
    const layout = computePillowSheetLayout({ count: images.length, size });
    const pageW: number = PILLOW_SHEET_WIDTH_CM * POINTS_PER_CM;
    const pageH: number = PILLOW_SHEET_HEIGHT_CM * POINTS_PER_CM;
    const sx: number = pageW / layout.sheetWidthPx;
    const sy: number = pageH / layout.sheetHeightPx;
    const refs: PDFRef[] = [];
    for (const image of images) refs.push(await this.imageRef(image));
    const page = this.pdf.addPage([pageW, pageH]);
    /** Sheet pixels (from the top left) → PDF points (from the bottom left). */
    const box = (x: number, y: number, w: number, h: number) => [x * sx, pageH - (y + h) * sy, w * sx, h * sy] as const;
    images.forEach((image, i) => {
      const slot = layout.slots[i]!;
      const scale: number = image.fill ? 1 : Math.min(slot.designWidthPx / image.width, slot.designHeightPx / image.height);
      const w: number = image.fill ? slot.designWidthPx : image.width * scale;
      const h: number = image.fill ? slot.designHeightPx : image.height * scale;
      const [x, y, dw, dh] = box(
        slot.designXPx + (slot.designWidthPx - w) / 2,
        slot.designYPx + (slot.designHeightPx - h) / 2,
        w,
        h,
      );
      const name = page.node.newXObject("Pic", refs[i]!);
      const half = 0.5;
      const [cx, cy, cw, ch] = box(slot.cutXPx + half, slot.cutYPx + half, slot.cutWidthPx - 1, slot.cutHeightPx - 1);
      const ops: PDFOperator[] = [
        pushGraphicsState(),
        concatTransformationMatrix(dw, 0, 0, dh, x, y),
        drawObject(name),
        popGraphicsState(),
        pushGraphicsState(),
        setStrokingRgbColor(0, 0, 0),
        setLineWidth(sx),
        rectangle(cx, cy, cw, ch),
        stroke(),
        popGraphicsState(),
      ];
      page.pushOperators(...ops);
    });
  }

  save(): Promise<Uint8Array> {
    return this.pdf.save();
  }

  private async imageRef(image: PillowPdfImage): Promise<PDFRef> {
    const known = this.refs.get(image);
    if (known) return known;
    let ref: PDFRef;
    if (image.kind === "png" && image.bytes[0] === 0x89) {
      // A browser that saves canvases as RGBA: let pdf-lib unpack it.
      const embedded = await this.pdf.embedPng(image.bytes);
      ref = embedded.ref;
    } else {
      const { context } = this.pdf;
      ref = context.register(
        context.stream(image.bytes, {
          Type: "XObject",
          Subtype: "Image",
          Width: image.width,
          Height: image.height,
          ColorSpace: PDFName.of("DeviceRGB"),
          BitsPerComponent: 8,
          Interpolate: true,
          ...(image.kind === "jpeg"
            ? { Filter: "DCTDecode" }
            : {
                Filter: "FlateDecode",
                DecodeParms: { Predictor: 15, Colors: 3, BitsPerComponent: 8, Columns: image.width },
              }),
        }),
      );
    }
    this.refs.set(image, ref);
    this.bytesTotal += image.bytes.length;
    return ref;
  }
}
