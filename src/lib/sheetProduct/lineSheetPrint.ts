/**
 * Server side of the Ricoh sheet files of one sheet-product line (business
 * cards, flyers, postcards): what is printed on a sheet (geometry), the 300
 * DPI rasters of its sides, and the PDF pages of its sheets — shared by the
 * per-line «Скачать макет» / «Печать» / «Рез» (`sheet-product-layout`) and the
 * postcard «Общий макет» of a paper (`paper-gang-layout`).
 *
 * Figured-cut postcards (Purcell) are laid out on the cut plane (A4 / A3)
 * centred on the paper, with CameraCut marks: the sheet raster has no
 * guillotine frame, the PDF draws the marks, and the CUT file is the trim of
 * every card as closed red paths on that plane.
 */

import { businessCardFaces } from "@/lib/businessCard/businessCardConstants";
import {
  businessCardLayoutFromPersisted,
  type BusinessCardSheetLayout,
} from "@/lib/businessCard/businessCardSheetLayout";
import { buildBusinessCardSheetPngs, buildButtSheetPngs, type BusinessCardSheetSide } from "@/lib/businessCard/businessCardSheetPng";
import type { SheetPdfPage } from "@/lib/businessCard/businessCardSheetPdf";
import { businessCardTrimSize } from "@/lib/businessCard/parseBusinessCardLineData";
import type { BusinessCardLineData } from "@/lib/businessCard/types";
import { buildCutFrameCutPdf } from "@/lib/largeFormat/cutFramePdf";
import { polygonPath, roundedRectPath, type PathOp } from "@/lib/largeFormat/contourGeometry";
import type { CutFramePlan } from "@/lib/largeFormat/lfCutFrames";
import { readOrderFileBuffer } from "@/lib/largeFormat/readOrderFileBuffer";
import {
  POSTCARD_BLEED_CM,
  postcardCutPrintLayout,
  postcardWorkshopCut,
  type PostcardCutLayout,
  type PostcardSheetFormat,
} from "@/lib/postcard/postcard";
import {
  guillotineSlugPlacement,
  linePageSequence,
  postcardSizeSlug,
  postcardSlugText,
  purcellSlugPlacement,
  type PostcardSides,
} from "@/lib/postcard/postcardGang";
import { postcardCutShape, type PostcardCutShape } from "@/lib/postcard/postcardCutShape";
import { sheetProductConfig, type SheetProductType } from "./sheetProductConfig";
import {
  BUTT_MARK_WIDTH_PT,
  buttCropMarksMm,
  buttSheetGeometry,
  sheetWorkshopLayout,
  type ButtSheetGeometry,
  type SheetWorkshopLayout,
} from "./buttCut";
import { sideEdgeVerdict, type EdgeFlatResult } from "./edgeFlatColour";
import { cachedEdgeFlat } from "./edgeFlatServer";
import { StandardFontEmbedder, StandardFonts } from "pdf-lib";

/** Helvetica AFM metrics, as pdf-lib draws the slug (WinAnsi). */
const StandardFontsMetrics = { Helvetica: StandardFontEmbedder.for(StandardFonts.Helvetica as unknown as Parameters<typeof StandardFontEmbedder.for>[0]) };

/** One stored sheet line as the routes load it. */
export interface SheetPrintLine {
  id: string;
  productType: SheetProductType;
  orderNumber: number;
  /** 1-based position in the order («#11472.2»). */
  lineNumber: number;
  /** The line as printed: `effectiveSheetLine` of the stored data (the board's «Лист»). */
  data: BusinessCardLineData;
  files: ReadonlyArray<{ id: string; fileName: string; fileUrl: string; paperType: string | null }>;
  /** Postcards: `OrderLine.workshopCut` (the board's «Рез»); null / absent = the line's default. */
  workshopCut?: string | null;
  /** `OrderLine.workshopLayout` (the board's «Раскладка»); null / absent = «С припусками». */
  workshopLayout?: string | null;
}

export class SheetPrintError extends Error {
  constructor(
    readonly code: string,
    /** Russian text for the board. */
    readonly messageRu: string,
    readonly status = 409,
  ) {
    super(code);
  }
}

export interface SheetLineGeometry {
  /** Cards on the paper sheet (cm): the raster. */
  layout: BusinessCardSheetLayout;
  /** Purcell: the cut plane layout; null = guillotine / whole sheet. */
  cut: PostcardCutLayout | null;
  /** Sheets the workshop prints. */
  sheets: number;
  /** Purcell: the per-sheet count printed now differs from the stored one. */
  perSheetChanged: boolean;
  format: PostcardSheetFormat | null;
  sides: PostcardSides;
}

/** What one sheet of the line holds and how many sheets are printed. */
export function sheetLineGeometry(line: Pick<SheetPrintLine, "data" | "workshopCut">): SheetLineGeometry {
  const data = line.data;
  const sides: PostcardSides = data.sides === "two" ? "two" : "one";
  // Purcell or guillotine is the workshop's choice on the board, not the order's.
  const cutPrint = postcardCutPrintLayout(data, postcardWorkshopCut(data, line.workshopCut));
  if (cutPrint) {
    return {
      layout: cutPrint.cut.layout,
      cut: cutPrint.cut,
      sheets: cutPrint.sheets,
      perSheetChanged: cutPrint.perSheetChanged,
      format: data.postcard!.format,
      sides,
    };
  }
  const layout = businessCardLayoutFromPersisted({
    // Printed on A4+ or A3+ (32 × 45), not necessarily the paper's A4+ sheet.
    sheetWidthCm: data.postcard?.sheetWidthCm ?? data.printSheet?.widthCm ?? data.paperSnapshot.sheetWidthCm,
    sheetHeightCm: data.postcard?.sheetHeightCm ?? data.printSheet?.heightCm ?? data.paperSnapshot.sheetHeightCm,
    ...data.layout,
  });
  if (layout.cardsPerSheet === 0) {
    throw new SheetPrintError("business_card_layout_card_does_not_fit", "Изделие не помещается на лист — откройте заказ и сохраните позицию заново");
  }
  return { layout, cut: null, sheets: data.sheetsUsed, perSheetChanged: false, format: data.postcard?.format ?? data.printSheet?.format ?? null, sides };
}

/** Front / back artwork of the line (back only for two-sided lines). */
export function sheetLineArtwork(line: Pick<SheetPrintLine, "data" | "files">): {
  front: SheetPrintLine["files"][number];
  back: SheetPrintLine["files"][number] | null;
} {
  // Never the first design of a «Пакет файлов» as if it were the whole line (`packSheetPrint.ts` prints it).
  if (line.data.postcard?.pack) {
    throw new SheetPrintError("postcard_pack_not_supported", "Пакет карточек печатается своим файлом «Скачать макет» — здесь его нет");
  }
  const { front, back } = businessCardFaces(line.files);
  if (!front) throw new SheetPrintError("business_card_no_artwork", "У позиции нет файла макета — загрузите файл");
  if (line.data.sides === "two" && !back) {
    throw new SheetPrintError("business_card_back_artwork_missing", "Нет файла оборота — загрузите вторую сторону");
  }
  return { front, back: line.data.sides === "two" ? back : null };
}

/**
 * The 300 DPI sheet rasters of the line: [front] or [front, back] (the back
 * turned per product: 180° for flyers and postcards).
 */
async function loadSheetLineSides(line: SheetPrintLine): Promise<Array<BusinessCardSheetSide & { fileUrl: string }>> {
  const config = sheetProductConfig(line.productType);
  const { front, back } = sheetLineArtwork(line);
  const wanted: Array<{ label: string; file: SheetPrintLine["files"][number]; rotateDeg: 0 | 180 }> = [
    { label: "front", file: front, rotateDeg: 0 },
    ...(back ? [{ label: "back", file: back, rotateDeg: config.layoutBackRotateDeg }] : []),
  ];
  const sides: Array<BusinessCardSheetSide & { fileUrl: string }> = [];
  for (const { label, file, rotateDeg } of wanted) {
    const buffer = await readOrderFileBuffer(file.fileUrl).catch(() => null);
    if (!buffer || buffer.byteLength === 0) {
      throw new SheetPrintError("file_load_failed", `Не удалось загрузить файл «${file.fileName}» заказа №${line.orderNumber} — перезагрузите файл`, 422);
    }
    sides.push({ label, fileName: file.fileName, buffer, rotateDeg, fileUrl: file.fileUrl });
  }
  return sides;
}

export async function renderSheetLineRasters(line: SheetPrintLine, geometry: SheetLineGeometry): Promise<Buffer[]> {
  const config = sheetProductConfig(line.productType);
  const sides = await loadSheetLineSides(line);
  const data = line.data;
  const trim = businessCardTrimSize(data);
  const bleedCm = data.bleedCm ?? config.bleedCm;
  const sheets = await buildBusinessCardSheetPngs({
    layout: geometry.layout,
    sides,
    artworkFit: data.artworkFit ?? "fill",
    // A whole sheet (bleed 0) is printed as drawn.
    generateMissingBleed: config.generatesMissingBleed && bleedCm > 0 ? { trim, bleedCm, byShape: geometry.cut != null } : undefined,
    // No guillotine frame where the guillotine cuts nothing: the Purcell cuts every
    // card, a whole sheet goes to the client uncut (the frame would be the sheet's edge).
    outline: geometry.cut == null && data.postcard?.wholeSheet !== true,
    // A whole sheet (bleed 0): a PDF (by its trim box, its own bleed left out) and a picture of known size print at their real size.
    bleedCm,
  });
  return sheets.map((s) => s.png);
}

/** «Раскладка» the workshop chose for the line (null: not a guillotine sheet with bleed). */
export function sheetLineWorkshopLayout(line: Pick<SheetPrintLine, "productType" | "data" | "workshopCut" | "workshopLayout">): SheetWorkshopLayout | null {
  return sheetWorkshopLayout(line.productType, line.data, line.workshopLayout, line.workshopCut);
}

function sheetLineSizes(line: Pick<SheetPrintLine, "productType" | "data">): { trim: { widthCm: number; heightCm: number }; bleedCm: number } {
  return { trim: businessCardTrimSize(line.data), bleedCm: line.data.bleedCm ?? sheetProductConfig(line.productType).bleedCm };
}

export interface SheetLineEdges {
  front: EdgeFlatResult;
  back: EdgeFlatResult | null;
  /** Every printed side ends in one flat colour. */
  flat: boolean;
}

function lineEdges(front: EdgeFlatResult, back: EdgeFlatResult | null): SheetLineEdges {
  return { front, back, flat: front.flat && (back ? back.flat : true) };
}

/** Board hint «Край однотонный»: edge verdicts of the line's sides (cached per file). */
export async function sheetLineEdges(line: Pick<SheetPrintLine, "productType" | "data" | "files">): Promise<SheetLineEdges> {
  const { front, back } = sheetLineArtwork(line);
  const sizes = sheetLineSizes(line);
  const [f, b] = await Promise.all([
    cachedEdgeFlat(front, sizes),
    back ? cachedEdgeFlat(back, sizes) : Promise.resolve(null),
  ]);
  return lineEdges(sideEdgeVerdict([f]), b ? sideEdgeVerdict([b]) : null);
}

/**
 * «Стык в стык» rasters of the line: [front] or [front, back], cards at the
 * trim size butted together, each side's band in its own edge colour (the
 * median edge colour even when not flat; white when unreadable).
 */
export async function renderButtSheetLineRasters(
  line: SheetPrintLine,
  geometry: SheetLineGeometry,
): Promise<{ rasters: Buffer[]; butt: ButtSheetGeometry; edges: SheetLineEdges }> {
  const sides = await loadSheetLineSides(line);
  const sizes = sheetLineSizes(line);
  const verdicts = await Promise.all(sides.map((s) => cachedEdgeFlat({ fileUrl: s.fileUrl }, sizes, s.buffer)));
  const butt = buttSheetGeometry(geometry.layout, sizes.bleedCm);
  const sheets = await buildButtSheetPngs({
    layout: geometry.layout,
    butt,
    trim: sizes.trim,
    bleedCm: sizes.bleedCm,
    artworkFit: line.data.artworkFit ?? "fill",
    sides: sides.map((s, i) => ({ label: s.label, fileName: s.fileName, buffer: s.buffer, rotateDeg: s.rotateDeg, bandRgb: verdicts[i]!.colour })),
  });
  return {
    rasters: sheets.map((s) => s.png),
    butt,
    edges: lineEdges(sideEdgeVerdict([verdicts[0]!]), verdicts[1] ? sideEdgeVerdict([verdicts[1]]) : null),
  };
}

/** «Стык в стык» pages: one per side, crop marks on the front only. */
export function buttSheetLinePages(butt: ButtSheetGeometry, rasterCount: number): SheetPdfPage[] {
  const marks = buttCropMarksMm(butt);
  return Array.from({ length: rasterCount }, (_, image) => ({
    image,
    widthCm: butt.sheetWidthMm / 10,
    heightCm: butt.sheetHeightMm / 10,
    ...(image === 0 ? { cropMarksMm: marks, cropMarkWidthPt: BUTT_MARK_WIDTH_PT } : {}),
  }));
}

/** Exact Helvetica width (mm) of an ASCII slug — the font the PDF draws it with (standard AFM metrics). */
const HELVETICA = StandardFontsMetrics.Helvetica;
export function helveticaWidthMm(text: string, sizePt: number): number {
  return (HELVETICA.widthOfTextAtSize(text, sizePt) * 25.4) / 72;
}

/** The cut plane on the paper (mm, top-left origin). */
export function cutPlaneRectMm(cut: PostcardCutLayout): { xMm: number; yMm: number; widthMm: number; heightMm: number } {
  return { xMm: cut.offset.xMm, yMm: cut.offset.yMm, widthMm: cut.plane.widthMm, heightMm: cut.plane.heightMm };
}

/** Footprint block of the cards on the paper sheet (mm, top-left origin). */
export function cardBlockRectMm(layout: BusinessCardSheetLayout): { xMm: number; yMm: number; widthMm: number; heightMm: number } {
  const xs = layout.placements.map((p) => p.xCm);
  const ys = layout.placements.map((p) => p.yCm);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const x1 = Math.max(...layout.placements.map((p) => p.xCm + p.widthCm));
  const y1 = Math.max(...layout.placements.map((p) => p.yCm + p.heightCm));
  return { xMm: x0 * 10, yMm: y0 * 10, widthMm: (x1 - x0) * 10, heightMm: (y1 - y0) * 10 };
}

/**
 * PDF pages of every sheet of the line (front, back, front, back…), the
 * rasters referenced by index (`imageBase` = index of this line's front).
 * Slug on the front only; Purcell: marks on the front only, the back
 * registered to it as the guillotine sheets are (turned 180°, plane centred).
 * `window`: the page is the cut plane (per-line Purcell PRINT), not the paper.
 */
export function sheetLinePdfPages(input: {
  line: Pick<SheetPrintLine, "orderNumber" | "lineNumber" | "data">;
  geometry: SheetLineGeometry;
  imageBase: number;
  window?: boolean;
  measure?: (text: string, sizePt: number) => number;
}): { pages: SheetPdfPage[]; slugsSkipped: number } {
  const { line, geometry } = input;
  const data = line.data;
  const W = geometry.layout.sheetWidthCm;
  const H = geometry.layout.sheetHeightCm;
  const pc = data.postcard;
  const trim = businessCardTrimSize(data);
  const sizeSlug = postcardSizeSlug(data.presetId, trim.widthCm, trim.heightCm, pc?.wholeSheet === true, geometry.format ?? "A4+");
  const plane = geometry.cut ? cutPlaneRectMm(geometry.cut) : null;
  const block = cardBlockRectMm(geometry.layout);
  const pages: SheetPdfPage[] = [];
  let slugsSkipped = 0;
  for (const { sheet, side } of linePageSequence(geometry.sheets, geometry.sides)) {
    const base: SheetPdfPage = {
      image: input.imageBase + (side === "back" ? 1 : 0),
      widthCm: W,
      heightCm: H,
      ...(plane && input.window ? { windowMm: plane } : {}),
    };
    if (side === "back") {
      pages.push(base);
      continue;
    }
    const text = postcardSlugText({
      orderNumber: line.orderNumber,
      lineNumber: line.lineNumber,
      sizeSlug,
      quantity: data.quantity,
      sheet,
      sheets: geometry.sheets,
    });
    if (plane) {
      const at = purcellSlugPlacement({ planeMm: plane, text, measure: input.measure ?? helveticaWidthMm });
      pages.push({ ...base, marksMm: plane, slug: at });
      continue;
    }
    const at = guillotineSlugPlacement({ sheetWidthMm: W * 10, sheetHeightMm: H * 10, blockMm: block, text, measure: input.measure ?? helveticaWidthMm });
    if (!at) slugsSkipped++;
    pages.push({ ...base, slug: at ? { text, ...at } : null });
  }
  return { pages, slugsSkipped };
}

/**
 * Cut contours of a Purcell sheet: the trim of every card (footprint minus the
 * bleed) as a rectangle, in cut-plane mm. Corners stay square — the line
 * stores no corner radius; «скругление углов» stays the corner-punch step.
 * Neighbouring footprints never overlap (gap ≥ 0), so no card's bleed has to
 * be clipped: the trim lines are `gap + 2 × bleed` apart.
 */
export function postcardCutContoursMm(cut: PostcardCutLayout, bleedMm = POSTCARD_BLEED_CM * 10): Array<{ xMm: number; yMm: number; widthMm: number; heightMm: number }> {
  return cut.planePlacements.map((p) => ({
    xMm: p.xMm + bleedMm,
    yMm: p.yMm + bleedMm,
    widthMm: p.widthMm - 2 * bleedMm,
    heightMm: p.heightMm - 2 * bleedMm,
  }));
}

/**
 * Cut shape of a Purcell postcard line: traced from the FRONT file when it
 * has real transparency (the trim shape: the visible outline moved inward by
 * the bleed), else the trim rectangle ({@link postcardCutShape}). Laid in the
 * footprint exactly as {@link renderSheetLineRasters} places the artwork.
 */
export async function sheetLinePostcardCutShape(
  line: Pick<SheetPrintLine, "productType" | "orderNumber" | "data" | "files">,
  geometry: SheetLineGeometry,
  /** The front file's bytes, when the caller already has them. */
  frontBuffer?: Buffer,
): Promise<PostcardCutShape> {
  const cut = geometry.cut;
  const first = cut?.planePlacements[0];
  const slot = geometry.layout.placements[0];
  if (!cut || !first || !slot) return { kind: "rect", reason: "empty" };
  const { front } = sheetLineArtwork(line);
  const buffer = frontBuffer ?? (await readOrderFileBuffer(front.fileUrl).catch(() => null));
  if (!buffer || buffer.byteLength === 0) {
    throw new SheetPrintError("file_load_failed", `Не удалось загрузить файл «${front.fileName}» заказа №${line.orderNumber} — перезагрузите файл`, 422);
  }
  const config = sheetProductConfig(line.productType);
  return postcardCutShape({
    buffer,
    fileName: front.fileName,
    footprintMm: { widthMm: first.widthMm, heightMm: first.heightMm },
    placement: { widthCm: slot.widthCm, heightCm: slot.heightCm, rotated: slot.rotated },
    trim: businessCardTrimSize(line.data),
    bleedCm: line.data.bleedCm ?? config.bleedCm,
    artworkFit: line.data.artworkFit ?? "fill",
    generatesMissingBleed: config.generatesMissingBleed,
  });
}

/** Footprint-local cut path of one card: the traced shape, else the trim rectangle. */
export function postcardCardCutPath(shape: PostcardCutShape | null | undefined, footprint: { widthMm: number; heightMm: number }, bleedMm: number): PathOp[] {
  if (shape?.kind === "traced") return shape.loops.flatMap((l) => polygonPath(l));
  return roundedRectPath(bleedMm, bleedMm, footprint.widthMm - bleedMm, footprint.heightMm - bleedMm, 0);
}

/**
 * CUT pdf of a Purcell postcard line: one cut-plane page, closed red 1 pt
 * paths only — the trim rectangle of every card, or (`shape` traced) the
 * card's shape at the same place as the PRINT draws its artwork.
 */
export async function buildPostcardCutPdf(input: {
  cut: PostcardCutLayout;
  orderNumber: number;
  orderLineId: string;
  bleedMm?: number;
  shape?: PostcardCutShape | null;
}): Promise<Uint8Array> {
  const bleedMm = input.bleedMm ?? POSTCARD_BLEED_CM * 10;
  // Footprints (not trims): the path is footprint-local, the trim `bleedMm` inside.
  const cards = input.cut.planePlacements;
  const plan: CutFramePlan = {
    frameWidthMm: input.cut.plane.widthMm,
    frameLengthMm: input.cut.plane.heightMm,
    keepOutMm: 0,
    gapMm: 0,
    unplacedTileIds: [],
    frames: [
      {
        index: 0,
        lengthMm: input.cut.plane.heightMm,
        groups: [],
        fileIds: ["card"],
        placements: cards.map((r, i) => ({
          tileId: `c${i}`,
          fileId: "card",
          orderLineId: input.orderLineId,
          orderNumber: input.orderNumber,
          xMm: r.xMm,
          yMm: r.yMm,
          widthMm: r.widthMm,
          heightMm: r.heightMm,
          rotated: false,
        })),
      },
    ],
  };
  return buildCutFrameCutPdf({
    plan,
    frameIndex: 0,
    frameLabel: "",
    artworkSizeMm: (p) => ({ widthMm: p.widthMm, heightMm: p.heightMm }),
    cutPath: (p) => postcardCardCutPath(input.shape, p, bleedMm),
  });
}

/** gsm of the line's paper (snapshot, else «300gr» in its name); null when unknown. */
export function sheetLineGsm(data: BusinessCardLineData): number | null {
  const gsm = data.paperSnapshot.gsm ?? Number(/(\d{2,3})\s*g/i.exec(data.paperSnapshot.name ?? "")?.[1] ?? NaN);
  return Number.isFinite(gsm) && gsm > 0 ? gsm : null;
}

/** 1-based line positions in their orders, for the given order ids. */
export function lineNumbersByOrder(
  siblings: ReadonlyArray<{ id: string; orderId: string; sortOrder: number }>,
): Map<string, number> {
  const byOrder = new Map<string, Array<{ id: string; sortOrder: number }>>();
  for (const s of siblings) {
    const list = byOrder.get(s.orderId) ?? [];
    list.push(s);
    byOrder.set(s.orderId, list);
  }
  const out = new Map<string, number>();
  for (const list of byOrder.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
    list.forEach((s, i) => out.set(s.id, i + 1));
  }
  return out;
}
