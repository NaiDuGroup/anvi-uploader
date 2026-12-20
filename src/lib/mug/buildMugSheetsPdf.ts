"use strict";

/**
 * Pack already-composed mug sheet PNGs into one multi-page A4 PDF, so the
 * operator sends a single file to the sublimation printer instead of one
 * PNG per sheet.
 *
 * Each PNG fills its page edge to edge. The page is exactly A4, so a
 * 2480 x 3508 px sheet lands at 300 DPI and prints at 100 % scale with the
 * same geometry as the PNG did.
 */

import { PDFDocument, type PDFImage } from "pdf-lib";
import { isoDateStampLocal } from "@/lib/notebook/parseNotebookColorFromFileName";
import { orderNumbersFileNamePart } from "@/lib/workshopBoard/orderNumbersFileNamePart";
import { MUG_SHEET_HEIGHT_CM, MUG_SHEET_WIDTH_CM } from "./composeMugSheetPng";
import type { MugSheetOverlay } from "./mugSheetLabel";

const POINTS_PER_CM = 72 / 2.54;

export const MUG_SHEET_PDF_WIDTH_PT = MUG_SHEET_WIDTH_CM * POINTS_PER_CM;
export const MUG_SHEET_PDF_HEIGHT_PT = MUG_SHEET_HEIGHT_CM * POINTS_PER_CM;

/**
 * A sheet with small pictures laid over it (the mug label tabs): the sheet
 * image is shared by copies of one design, the overlays differ per copy.
 */
export interface SheetPdfPage {
  png: Uint8Array;
  /** Sheet size in pixels, to place the overlays (given in sheet pixels). */
  sheetWidthPx: number;
  sheetHeightPx: number;
  overlays: readonly MugSheetOverlay[];
}

export async function buildMugSheetsPdf(
  pngPages: readonly (Uint8Array | SheetPdfPage)[],
): Promise<Uint8Array> {
  return buildSheetPagesPdf(pngPages, {
    title: "Mug sheets",
    widthCm: MUG_SHEET_WIDTH_CM,
    heightCm: MUG_SHEET_HEIGHT_CM,
  });
}

/** One PDF page of the given paper size per PNG, each filling its page edge to edge (mug A4, pillow A3). */
export async function buildSheetPagesPdf(
  pngPages: readonly (Uint8Array | SheetPdfPage)[],
  paper: { title: string; widthCm: number; heightCm: number },
): Promise<Uint8Array> {
  if (pngPages.length === 0) {
    throw new Error("buildSheetPagesPdf: no pages");
  }
  const width = paper.widthCm * POINTS_PER_CM;
  const height = paper.heightCm * POINTS_PER_CM;
  const pdf = await PDFDocument.create();
  pdf.setTitle(paper.title);
  // Copies of one sheet (the same array) are embedded once and shown on every page.
  const embedded = new Map<Uint8Array, PDFImage>();
  for (const entry of pngPages) {
    const png = entry instanceof Uint8Array ? entry : entry.png;
    const image = embedded.get(png) ?? (await pdf.embedPng(png));
    embedded.set(png, image);
    const page = pdf.addPage([width, height]);
    page.drawImage(image, { x: 0, y: 0, width, height });
    if (entry instanceof Uint8Array) continue;
    const kx = width / entry.sheetWidthPx;
    const ky = height / entry.sheetHeightPx;
    for (const o of entry.overlays) {
      // PDF y runs up from the bottom of the page.
      page.drawImage(await pdf.embedPng(o.png), {
        x: o.xPx * kx,
        y: height - (o.yPx + o.heightPx) * ky,
        width: o.widthPx * kx,
        height: o.heightPx * ky,
      });
    }
  }
  return pdf.save();
}

/**
 * `mug-sheets_<order1>_<order2>_…_<N>p_<YYYYMMDD>.pdf` — every order inside
 * the PDF is listed (see `orderNumbersFileNamePart`).
 */
export function buildMugSheetsPdfFileName(
  orderNumbers: readonly (number | null)[],
  pageCount: number,
  date: Date = new Date(),
): string {
  return sheetPagesPdfFileName("mug-sheets", orderNumbers, pageCount, date);
}

/** {@link buildMugSheetsPdfFileName} with another prefix. */
export function sheetPagesPdfFileName(
  prefix: string,
  orderNumbers: readonly (number | null)[],
  pageCount: number,
  date: Date = new Date(),
): string {
  const parts = [prefix];
  const orders = orderNumbersFileNamePart(orderNumbers);
  if (orders) parts.push(orders);
  parts.push(`${pageCount}p`, isoDateStampLocal(date));
  return `${parts.join("_")}.pdf`;
}
