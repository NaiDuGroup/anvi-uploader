"use strict";

/**
 * Flat sublimation sheets (pillows, puzzles) as a PDF: every picture is its own
 * image on a white page of the sheet size, at the positions of
 * `computeFlatSheetLayout`. No cut outline (owner, 2026-12-14), nothing
 * mirrored (as the mug sheets). An ordinary JPEG keeps its original bytes, so a
 * photo page weighs as much as the photo; everything else is drawn on a canvas
 * at 300 dpi.
 */

import { PDFDocument, PDFName, type PDFRef, type PDFOperator, popGraphicsState, pushGraphicsState, concatTransformationMatrix, drawObject } from "pdf-lib";
import {
  canvasToPngBlob,
  disposeBitmap,
  drawRotatedContain,
  drawUprightContain,
  loadImageBitmap,
} from "@/lib/mug/composeMugSheetPng";
import { DEFAULT_DPI } from "@/lib/printDimensions";
import { ordinaryJpegSize, rgbPngRows } from "@/lib/pillow/rawImages";
import { MUG_ASPECT_TOLERANCE } from "@/lib/mug/composeMugSheetPng";
import type { SizeCm } from "./flatSheet";
import { computeFlatSheetLayout, drawPlan, type FlatSheetFit, type FlatSheetGeometry, type FlatSheetSlot } from "./flatSheetLayout";

const POINTS_PER_CM = 72 / 2.54;

/**
 * Original JPEG bytes are used only near the print resolution: printers may
 * enlarge a small picture in blocks and thin out a huge one, the canvas does
 * both smoothly.
 */
const RAW_JPEG_MIN_DPI = 200;
const RAW_JPEG_MAX_DPI = 600;

/** One picture ready for the PDF. `fill`: drawn over the whole design area (white bars included). */
export interface FlatSheetPdfImage {
  bytes: Uint8Array;
  width: number;
  height: number;
  kind: "jpeg" | "png";
  fill: boolean;
  /** Print size on the sheet. */
  size: SizeCm;
  /** The picture's proportions differ from the print size: white fields at the edges. */
  aspectOff: boolean;
}

export interface FlatSheetImageOptions {
  /** Print size of this picture (pillows: from its own proportions; puzzles: the print file). */
  sizeOf: (px: { width: number; height: number }) => SizeCm;
  geometry: FlatSheetGeometry;
  dpi?: number;
  /**
   * Puzzles: how the picture goes into its exact-size print — turned when it
   * lies the other way round, and filling (cover) or fitted whole (contain).
   * Absent (pillows): the print has the picture's own proportions.
   */
  placement?: (px: { width: number; height: number }) => { turned: boolean; fit: FlatSheetFit };
}

/** Decodes the file (throws when it is not a readable picture) and picks how it goes into the PDF. */
export async function prepareFlatSheetImage(file: File, opts: FlatSheetImageOptions): Promise<FlatSheetPdfImage> {
  const bitmap = await loadImageBitmap(file);
  const dpi: number = opts.dpi ?? DEFAULT_DPI;
  try {
    if (bitmap.width === 0 || bitmap.height === 0) throw new Error("Picture decoded to zero dimensions");
    const size = opts.sizeOf(bitmap);
    const layout = computeFlatSheetLayout({ count: 1, size, geometry: opts.geometry, dpi });
    if (opts.placement) return await placedImage(file, bitmap, size, layout, opts.placement(bitmap));
    // Upright on the sheet the picture is compared with the print as it lies there.
    const want: number = size.widthCm / size.heightCm;
    const aspectOff: boolean = Math.abs(bitmap.width / bitmap.height - want) / want > MUG_ASPECT_TOLERANCE;
    const picDpi: number = Math.round((Math.max(bitmap.width, bitmap.height) / Math.max(size.widthCm, size.heightCm)) * 2.54);
    if (!layout.rotated && !aspectOff && picDpi >= RAW_JPEG_MIN_DPI && picDpi <= RAW_JPEG_MAX_DPI) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const jpeg = ordinaryJpegSize(bytes);
      if (jpeg && jpeg.width === bitmap.width && jpeg.height === bitmap.height) {
        return { bytes, ...jpeg, kind: "jpeg", fill: false, size, aspectOff };
      }
    }
    // The design area of the sheet, pixel for pixel as the sheet composer draws it.
    const slot: FlatSheetSlot = { ...layout.slots[0]!, designXPx: 0, designYPx: 0 };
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
      ? { bytes: rows.rows, width: rows.width, height: rows.height, kind: "png", fill: true, size, aspectOff }
      : { bytes: png, width: slot.designWidthPx, height: slot.designHeightPx, kind: "png", fill: true, size, aspectOff };
  } finally {
    disposeBitmap(bitmap);
  }
}

/**
 * A picture placed by `placement` (puzzles): turned on the sheet when the
 * layout or the picture lies the other way (both = upright again), drawn to
 * cover or contain the print, clipped to it. Raw JPEG bytes only when nothing
 * is turned or cut.
 */
async function placedImage(
  file: File,
  bitmap: ImageBitmap | HTMLImageElement,
  size: SizeCm,
  layout: ReturnType<typeof computeFlatSheetLayout>,
  place: { turned: boolean; fit: FlatSheetFit },
): Promise<FlatSheetPdfImage> {
  const rotate: boolean = layout.rotated !== place.turned;
  const aspectOff: boolean = place.fit !== "exact";
  const picDpi: number = Math.round((Math.max(bitmap.width, bitmap.height) / Math.max(size.widthCm, size.heightCm)) * 2.54);
  if (!rotate && !aspectOff && picDpi >= RAW_JPEG_MIN_DPI && picDpi <= RAW_JPEG_MAX_DPI) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const jpeg = ordinaryJpegSize(bytes);
    if (jpeg && jpeg.width === bitmap.width && jpeg.height === bitmap.height) {
      // An exact JPEG is drawn over the whole print (`fill: false` contains it, the proportions match).
      return { bytes, ...jpeg, kind: "jpeg", fill: false, size, aspectOff };
    }
  }
  const slot = layout.slots[0]!;
  const canvas = document.createElement("canvas");
  canvas.width = slot.designWidthPx;
  canvas.height = slot.designHeightPx;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("2D canvas context is unavailable");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const plan = drawPlan(bitmap, { width: canvas.width, height: canvas.height }, rotate, place.fit === "contain" ? "contain" : "cover");
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, canvas.width, canvas.height);
  ctx.clip();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (plan.rotate) ctx.rotate(Math.PI / 2);
  ctx.drawImage(bitmap, -plan.drawWidth / 2, -plan.drawHeight / 2, plan.drawWidth, plan.drawHeight);
  ctx.restore();
  const png = new Uint8Array(await (await canvasToPngBlob(canvas)).arrayBuffer());
  canvas.width = 0;
  const rows = rgbPngRows(png);
  return rows
    ? { bytes: rows.rows, width: rows.width, height: rows.height, kind: "png", fill: true, size, aspectOff }
    : { bytes: png, width: slot.designWidthPx, height: slot.designHeightPx, kind: "png", fill: true, size, aspectOff };
}

/** A PDF being put together; a picture used on several pages is stored once. */
export class FlatSheetPdf {
  private readonly refs = new Map<FlatSheetPdfImage, PDFRef>();
  private bytesTotal = 0;
  private constructor(
    private readonly pdf: PDFDocument,
    private readonly geometry: FlatSheetGeometry,
    private readonly dpi: number,
  ) {}

  static async create(title: string, geometry: FlatSheetGeometry, dpi: number = DEFAULT_DPI): Promise<FlatSheetPdf> {
    const pdf = await PDFDocument.create();
    pdf.setTitle(title);
    return new FlatSheetPdf(pdf, geometry, dpi);
  }

  get pageCount(): number {
    return this.pdf.getPageCount();
  }

  /** Size of the file with these pictures added (pages take next to nothing). */
  sizeWith(images: readonly FlatSheetPdfImage[]): number {
    return [...new Set(images)].reduce((n, i) => (this.refs.has(i) ? n : n + i.bytes.length), this.bytesTotal);
  }

  /** One page; `geometry` = this sheet's own (puzzles of A3 and A3+ in one file), else the book's. */
  async addSheet(images: readonly FlatSheetPdfImage[], geometry: FlatSheetGeometry = this.geometry): Promise<void> {
    const layout = computeFlatSheetLayout({
      count: images.length,
      size: images[0]!.size,
      geometry,
      dpi: this.dpi,
    });
    const pageW: number = geometry.sheet.widthCm * POINTS_PER_CM;
    const pageH: number = geometry.sheet.heightCm * POINTS_PER_CM;
    const sx: number = pageW / layout.sheetWidthPx;
    const sy: number = pageH / layout.sheetHeightPx;
    const refs: PDFRef[] = [];
    for (const image of images) refs.push(await this.imageRef(image));
    const page = this.pdf.addPage([pageW, pageH]);
    // The print's true size in points (as it lies on the sheet): whole pixels at 300 dpi would make a
    // 54 mm ball 54,02 mm; the picture is drawn at the exact size, centred on its slot.
    const size = images[0]!.size;
    const designWPt: number = (layout.rotated ? size.heightCm : size.widthCm) * POINTS_PER_CM;
    const designHPt: number = (layout.rotated ? size.widthCm : size.heightCm) * POINTS_PER_CM;
    images.forEach((image, i) => {
      const slot = layout.slots[i]!;
      const scale: number = image.fill ? 1 : Math.min(slot.designWidthPx / image.width, slot.designHeightPx / image.height);
      const w: number = image.fill ? slot.designWidthPx : image.width * scale;
      const h: number = image.fill ? slot.designHeightPx : image.height * scale;
      const dw: number = (w / slot.designWidthPx) * designWPt;
      const dh: number = (h / slot.designHeightPx) * designHPt;
      // Slot centre: sheet pixels (from the top left) → PDF points (from the bottom left).
      const cx: number = (slot.designXPx + slot.designWidthPx / 2) * sx;
      const cy: number = pageH - (slot.designYPx + slot.designHeightPx / 2) * sy;
      const x: number = cx - dw / 2;
      const y: number = cy - dh / 2;
      const name = page.node.newXObject("Pic", refs[i]!);
      const ops: PDFOperator[] = [
        pushGraphicsState(),
        concatTransformationMatrix(dw, 0, 0, dh, x, y),
        drawObject(name),
        popGraphicsState(),
      ];
      page.pushOperators(...ops);
    });
  }

  save(): Promise<Uint8Array> {
    return this.pdf.save();
  }

  private async imageRef(image: FlatSheetPdfImage): Promise<PDFRef> {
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
