/**
 * Business card / flyer imposition sheets as PNG (PDF artwork is rasterised
 * first): one image per printed side, each the
 * full sheet at 300 DPI with the card repeated across the centred grid and a
 * single grey cut line around the whole block (no lines between cards). The
 * reverse is turned 180° for duplex registration.
 */

import sharp from "sharp";
import { cmToPx } from "@/lib/printDimensions";
import { rasterMeta } from "@/lib/files/fileMeta";
import { detectRasterKind } from "@/lib/largeFormat/rollLayoutPdfCore";
import { addMissingBleed, artworkLacksBleed, carryEdgeOut, type TrimSizeCm } from "@/lib/sheetProduct/addMissingBleed";
import { exactBleedGeometry, shouldTurnSheetArtwork, type BusinessCardArtworkFit, type MissingBleedGeometry } from "@/lib/sheetProduct/sheetArtworkPlacement";
import { shapedTrim, shapedTrimPrint } from "@/lib/sheetProduct/shapedTrim";
import { declaredPictureSizeMm, pictureSizeOnSheet, printsAtRealSize, wholeSheetPictureSize } from "@/lib/sheetProduct/wholeSheet";
import type { ButtSheetGeometry } from "@/lib/sheetProduct/buttCut";
import { isPdfArtwork, pdfArtworkToPng } from "@/lib/sheetProduct/pdfArtworkToPng";
import type { BusinessCardSheetLayout } from "./businessCardSheetLayout";

export {
  shouldTurnArtworkForFit,
  shouldTurnSheetArtwork,
  type BusinessCardArtworkFit,
} from "@/lib/sheetProduct/sheetArtworkPlacement";

export const BUSINESS_CARD_SHEET_DPI = 300;

/** ≈ 0.75 pt at 300 DPI; grey so it reads as a cut guide, not artwork. */
const OUTLINE_WIDTH_PX = 3;
const OUTLINE_GRAY = 153;

const SHARP_OPTS = { limitInputPixels: false, failOn: "none" } as const;
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 } as const;

export const BUSINESS_CARD_ARTWORK_NOT_RASTER = "business_card_artwork_not_raster";

export interface BusinessCardSheetSide {
  /** "front" / "back" — used in file names and error messages. */
  label: string;
  fileName: string;
  buffer: Buffer;
  /**
   * Turn the finished sheet by this much. The reverse is printed at 180° so it
   * registers with the front after the press flips the sheet; the grid is
   * centred and uniform, so it maps onto itself.
   */
  rotateDeg?: 0 | 180;
}

export interface BusinessCardSheetPngInput {
  layout: BusinessCardSheetLayout;
  /** One entry per printed side, in print order. */
  sides: readonly BusinessCardSheetSide[];
  /**
   * When set, artwork made at this finished size gets its bleed generated
   * before imposition (flyers); artwork that already has it is used as-is.
   */
  generateMissingBleed?: {
    trim: TrimSizeCm;
    bleedCm: number;
    /**
     * Cut on the Purcell by its shape: a transparent shape drawn at the trim
     * size prints 1:1 with its edge colour carried out (`shapedTrim`).
     */
    byShape?: boolean;
    /** False: the generated band is the edge carried outwards only (`addMissingBleed`), quick enough for many files. */
    contentAware?: boolean;
    /** «Точный размер, не ужимать»: the file 1:1 at the trim size, its edge colour carried out over the bleed (`carryEdgeOut`). */
    exactSize?: boolean;
  };
  /**
   * How the artwork is scaled onto each card: `fill` stretches it (default,
   * studio lines), `cover` crops the overflow, `contain` fits it inside on white.
   */
  artworkFit?: BusinessCardArtworkFit;
  /**
   * Grey guillotine line around the block (default true). Off for sheets cut
   * on the Purcell (the plotter cuts every card, a printed frame would only
   * show beside the cut) and for whole sheets, which are not cut at all.
   */
  outline?: boolean;
  /**
   * The line's bleed per side (cm). 0: printed without bleed (a whole-sheet
   * postcard) — a PDF is rendered by its trim box, its own bleed left out; it
   * and a picture whose real size is known ({@link wholeSheetPictureSize}) are
   * laid at that size in the middle of the piece.
   * Absent / > 0: a PDF is rendered with its bleed box (`pdfArtworkToPng`).
   */
  bleedCm?: number;
}

export interface BusinessCardSheetPng {
  label: string;
  png: Buffer;
}

interface PxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function cmRectToPx(xCm: number, yCm: number, widthCm: number, heightCm: number): PxRect {
  const left = cmToPx(xCm, BUSINESS_CARD_SHEET_DPI);
  const top = cmToPx(yCm, BUSINESS_CARD_SHEET_DPI);
  // Edges are rounded independently so neighbouring cards share a pixel edge.
  return {
    left,
    top,
    width: cmToPx(xCm + widthCm, BUSINESS_CARD_SHEET_DPI) - left,
    height: cmToPx(yCm + heightCm, BUSINESS_CARD_SHEET_DPI) - top,
  };
}

/** Bounding box of the whole printed block — the only cut line drawn. */
export function businessCardBlockRectPx(layout: BusinessCardSheetLayout): PxRect {
  const blockWidthCm =
    layout.columns * layout.slotWidthCm + (layout.columns - 1) * layout.gapCm;
  const blockHeightCm =
    layout.rows * layout.slotHeightCm + (layout.rows - 1) * layout.gapCm;
  return cmRectToPx(layout.marginXCm, layout.marginYCm, blockWidthCm, blockHeightCm);
}

function outlineSvg(sheetWidthPx: number, sheetHeightPx: number, rect: PxRect): Buffer {
  const half = OUTLINE_WIDTH_PX / 2;
  const gray = `rgb(${OUTLINE_GRAY},${OUTLINE_GRAY},${OUTLINE_GRAY})`;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetWidthPx}" height="${sheetHeightPx}">` +
      `<rect x="${rect.left + half}" y="${rect.top + half}" ` +
      `width="${rect.width - OUTLINE_WIDTH_PX}" height="${rect.height - OUTLINE_WIDTH_PX}" ` +
      `fill="none" stroke="${gray}" stroke-width="${OUTLINE_WIDTH_PX}"/>` +
      `</svg>`,
  );
}

/**
 * The side's artwork as a raster (PDF rendered at 300 DPI: with its bleed box,
 * or — `withBleed` false, a line without bleed — its trim box); throws for anything else.
 */
async function sideSourceRaster(side: Pick<BusinessCardSheetSide, "fileName" | "buffer">, withBleed = true): Promise<Buffer> {
  const source = isPdfArtwork(side.buffer)
    ? await pdfArtworkToPng(side.buffer, BUSINESS_CARD_SHEET_DPI, { bleed: withBleed })
    : side.buffer;
  if (source === side.buffer && !detectRasterKind(side.buffer, side.fileName)) {
    throw new Error(BUSINESS_CARD_ARTWORK_NOT_RASTER);
  }
  return source;
}

/** The print of a transparent shape drawn at the trim size; null for any other file (or a line not cut by shape). */
async function shapeWithBleed(
  source: Buffer,
  bleed: NonNullable<BusinessCardSheetPngInput["generateMissingBleed"]>,
): Promise<Buffer | null> {
  if (!bleed.byShape) return null;
  const upright = await sharp(source, SHARP_OPTS).rotate().toBuffer();
  const shape = await shapedTrim(upright, bleed.trim, bleed.bleedCm);
  return shape ? shapedTrimPrint(shape, bleed.bleedCm) : null;
}

/**
 * A whole-sheet picture whose real size is known, upright and resampled to that
 * size at the sheet's dpi; null = not known, it is fitted to the sheet. Judged by
 * the same facts as the upload check (`rasterMeta`, `artworkProblem`).
 */
async function realSizePicture(source: Buffer, sheet: { widthCm: number; heightCm: number }): Promise<Buffer | null> {
  const size = wholeSheetPictureSize(await rasterMeta(source), sheet);
  if (!size) return null;
  const print = pictureSizeOnSheet(size, sheet);
  return sharp(source, SHARP_OPTS)
    .rotate()
    .flatten({ background: WHITE })
    .resize(cmToPx(print.widthCm, BUSINESS_CARD_SHEET_DPI), cmToPx(print.heightCm, BUSINESS_CARD_SHEET_DPI), { fit: "fill" })
    .png()
    .toBuffer();
}

/** The picture pixel for pixel in the middle of a white `width × height` piece, its overhang cut off. */
async function centredOnWhite(picture: Buffer, width: number, height: number): Promise<Buffer> {
  const meta = await sharp(picture, SHARP_OPTS).metadata();
  const w = Math.min(meta.width!, width);
  const h = Math.min(meta.height!, height);
  const input = await sharp(picture, SHARP_OPTS)
    .extract({ left: Math.floor((meta.width! - w) / 2), top: Math.floor((meta.height! - h) / 2), width: w, height: h })
    .toBuffer();
  return sharp({ create: { width, height, channels: 3, background: WHITE } })
    .composite([{ input, left: Math.floor((width - w) / 2), top: Math.floor((height - h) / 2) }])
    .removeAlpha()
    .png()
    .toBuffer();
}

/** «Точный размер, не ужимать»: where the file lies on its card (its own pixels); null = it carries the bleed already. */
async function exactGeometry(source: Buffer, isPdf: boolean, trim: TrimSizeCm, bleedCm: number): Promise<MissingBleedGeometry | null> {
  const meta = await rasterMeta(source);
  const mm = (px: number): number => (px / BUSINESS_CARD_SHEET_DPI) * 25.4;
  const [w, h] = [meta.pixelWidth ?? 0, meta.pixelHeight ?? 0];
  // A PDF was rendered at the sheet's dpi: its page is its real size.
  return exactBleedGeometry(w, h, trim, bleedCm, isPdf ? { widthMm: mm(w), heightMm: mm(h) } : declaredPictureSizeMm(meta));
}

/** One artwork ready for the grid: the card at any slot size, turned and with its bleed. */
export interface SheetCardRaster {
  (width: number, height: number): Promise<Buffer>;
  /** The artwork stands a quarter turn counter-clockwise in its slot. */
  readonly turned: boolean;
}

/** Prepare one artwork for the slots of `layout` (bleed, EXIF, quarter turn — decided once per file). */
async function sheetCardRaster(
  layout: BusinessCardSheetLayout,
  side: Pick<BusinessCardSheetSide, "fileName" | "buffer">,
  generateMissingBleed: BusinessCardSheetPngInput["generateMissingBleed"],
  artworkFit: BusinessCardArtworkFit = "fill",
  withBleed = true,
): Promise<SheetCardRaster> {
  const source = await sideSourceRaster(side, withBleed);

  const firstPlacement = layout.placements[0]!;
  const isPdf = isPdfArtwork(side.buffer);
  const exactSize = generateMissingBleed?.exactSize === true;
  const exact = generateMissingBleed && exactSize ? await exactGeometry(source, isPdf, generateMissingBleed.trim, generateMissingBleed.bleedCm) : null;

  const artwork = generateMissingBleed && !exactSize
    ? ((await shapeWithBleed(source, generateMissingBleed)) ??
      (await addMissingBleed(source, generateMissingBleed.trim, generateMissingBleed.bleedCm, { contentAware: generateMissingBleed.contentAware })).buffer)
    : source;

  const realPicture = withBleed || isPdf ? null : await realSizePicture(source, firstPlacement);

  // Bake EXIF orientation so the pixel axes match the visible artwork.
  const normalized =
    realPicture ?? (await sharp(artwork, SHARP_OPTS).rotate().flatten({ background: WHITE }).toBuffer());
  const meta = await sharp(normalized, SHARP_OPTS).metadata();
  const turnArtwork = shouldTurnSheetArtwork(exact?.widthPx ?? meta.width ?? 0, exact?.heightPx ?? meta.height ?? 0, firstPlacement, artworkFit);

  // A whole-sheet file is a drawing with real sizes: 10 cm in the file is 10 cm on paper.
  const pxCm = (px: number | undefined): number => ((px ?? 0) / BUSINESS_CARD_SHEET_DPI) * 2.54;
  const realSize =
    realPicture !== null ||
    (!withBleed && isPdf && printsAtRealSize({ widthCm: pxCm(meta.width), heightCm: pxCm(meta.height) }, firstPlacement));

  // Rounding can make slots differ by a pixel; resize once per distinct size.
  const cardBySize = new Map<string, Promise<Buffer>>();
  const card = (width: number, height: number): Promise<Buffer> => {
    const key = `${width}x${height}`;
    let raster = cardBySize.get(key);
    if (!raster) {
      let pipeline = sharp(normalized, SHARP_OPTS);
      // Counter-clockwise, matching the PDF layouts' 90° draw rotation.
      if (turnArtwork) pipeline = pipeline.rotate(270);
      if (exact) {
        raster = carryEdgeOut(pipeline, turnArtwork ? meta.height! : meta.width!, {
          width,
          height,
          content: trimOfSlotPx(firstPlacement, width, height, generateMissingBleed!.bleedCm),
        });
        cardBySize.set(key, raster);
        return raster;
      }
      raster = realSize
        ? pipeline
            .png()
            .toBuffer()
            .then((full) => centredOnWhite(full, width, height))
        : pipeline
            .resize(width, height, { fit: artworkFit, position: "centre", background: WHITE })
            .flatten({ background: WHITE })
            .png()
            .toBuffer();
      cardBySize.set(key, raster);
    }
    return raster;
  };
  return Object.assign(card, { turned: turnArtwork });
}

/** The trim inside a slot of `width × height` px. */
function trimOfSlotPx(slot: { widthCm: number; heightCm: number }, width: number, height: number, bleedCm: number): PxRect {
  const trimW = cmToPx(slot.widthCm - 2 * bleedCm, BUSINESS_CARD_SHEET_DPI);
  const trimH = cmToPx(slot.heightCm - 2 * bleedCm, BUSINESS_CARD_SHEET_DPI);
  return { left: Math.round((width - trimW) / 2), top: Math.round((height - trimH) / 2), width: trimW, height: trimH };
}

/** The same card upside down in its slot. */
export function upsideDownCard(card: SheetCardRaster): SheetCardRaster {
  const flipped = async (width: number, height: number): Promise<Buffer> =>
    sharp(await card(width, height), SHARP_OPTS).rotate(180).png().toBuffer();
  return Object.assign(flipped, { turned: card.turned });
}

async function buildSideSheet(
  layout: BusinessCardSheetLayout,
  side: BusinessCardSheetSide,
  generateMissingBleed: BusinessCardSheetPngInput["generateMissingBleed"],
  artworkFit: BusinessCardArtworkFit = "fill",
  outline = true,
  withBleed = true,
): Promise<Buffer> {
  const card = await sheetCardRaster(layout, side, generateMissingBleed, artworkFit, withBleed);
  return composeSheet({ layout, cells: layout.placements.map(() => card), rotateDeg: side.rotateDeg, outline });
}

/**
 * The full sheet at 300 DPI from prepared cards: `cells[i]` is the card in the
 * i-th slot of the grid (reading order, before the back's half turn), null = a
 * blank slot.
 */
async function composeSheet(input: {
  layout: BusinessCardSheetLayout;
  cells: ReadonlyArray<SheetCardRaster | null>;
  rotateDeg?: 0 | 180;
  outline: boolean;
}): Promise<Buffer> {
  const { layout, cells, rotateDeg, outline } = input;
  const sheetWidthPx = cmToPx(layout.sheetWidthCm, BUSINESS_CARD_SHEET_DPI);
  const sheetHeightPx = cmToPx(layout.sheetHeightCm, BUSINESS_CARD_SHEET_DPI);

  const cards = (
    await Promise.all(
      layout.placements.map(async (p, i) => {
        const card = cells[i];
        if (!card) return null;
        const rect = cmRectToPx(p.xCm, p.yCm, p.widthCm, p.heightCm);
        return { input: await card(rect.width, rect.height), left: rect.left, top: rect.top };
      }),
    )
  ).filter((c) => c != null);

  const sheet = await sharp({
    create: { width: sheetWidthPx, height: sheetHeightPx, channels: 3, background: WHITE },
  })
    .composite([
      ...cards,
      ...(outline
        ? [
            {
              input: outlineSvg(sheetWidthPx, sheetHeightPx, businessCardBlockRectPx(layout)),
              left: 0,
              top: 0,
            },
          ]
        : []),
    ])
    .png()
    .toBuffer();

  // Composite runs after rotate inside one pipeline, so turn in a second pass.
  const finished = rotateDeg === 180 ? sharp(sheet).rotate(180) : sharp(sheet);
  // The sheet is opaque white underneath, so the alpha that composite adds is
  // all 255: drop it so the PNG is plain RGB and its pixel stream can go into
  // the Ricoh PDF as-is (`businessCardSheetPdf`).
  return finished
    .removeAlpha()
    .withMetadata({ density: BUSINESS_CARD_SHEET_DPI })
    .png()
    .toBuffer();
}

export async function buildBusinessCardSheetPngs(
  input: BusinessCardSheetPngInput,
): Promise<BusinessCardSheetPng[]> {
  if (input.sides.length === 0) {
    throw new Error("business_card_layout_no_sides");
  }
  if (input.layout.cardsPerSheet === 0) {
    throw new Error("business_card_layout_card_does_not_fit");
  }

  return Promise.all(
    input.sides.map(async (side) => ({
      label: side.label,
      png: await buildSideSheet(
        input.layout,
        side,
        input.generateMissingBleed,
        input.artworkFit,
        input.outline !== false,
        input.bleedCm == null || input.bleedCm > 0,
      ),
    })),
  );
}

/**
 * Sheets of MANY artworks (postcard «Пакет файлов»): the same cards and the
 * same sheet as {@link buildBusinessCardSheetPngs} (one design in every slot
 * gives the identical raster), any artwork in any slot. Prepare each file once
 * with `card`, then build as many sheets with it as needed.
 */
export function mixedSheetBuilder(input: Pick<BusinessCardSheetPngInput, "layout" | "generateMissingBleed" | "artworkFit" | "bleedCm">): {
  card: (file: { fileName: string; buffer: Buffer }) => Promise<SheetCardRaster>;
  sheet: (cells: ReadonlyArray<SheetCardRaster | null>, rotateDeg: 0 | 180) => Promise<Buffer>;
} {
  if (input.layout.cardsPerSheet === 0) throw new Error("business_card_layout_card_does_not_fit");
  return {
    card: (file) =>
      sheetCardRaster(input.layout, file, input.generateMissingBleed, input.artworkFit, input.bleedCm == null || input.bleedCm > 0),
    sheet: (cells, rotateDeg) => composeSheet({ layout: input.layout, cells, rotateDeg, outline: true }),
  };
}

export interface ButtSheetSide extends BusinessCardSheetSide {
  /** Band colour around the block: the side's edge colour (white when unknown). */
  bandRgb: readonly [number, number, number] | null;
}

/**
 * «Стык в стык» sheets (see `src/lib/sheetProduct/buttCut.ts`): per side the
 * full sheet at 300 DPI, white, a band of the side's edge colour behind the
 * block, the cards at the trim size butted together — the bleed cropped off a
 * file that carries it, a file made at the trim size used whole. No outline:
 * the crop marks are vectors in the PDF. The back is turned like the bleed
 * sheet (the block is centred, so it registers).
 */
export async function buildButtSheetPngs(input: {
  /** The stored grid (footprint slots): decides the artwork turn exactly as the bleed sheet. */
  layout: BusinessCardSheetLayout;
  butt: ButtSheetGeometry;
  trim: TrimSizeCm;
  bleedCm: number;
  sides: readonly ButtSheetSide[];
  artworkFit?: BusinessCardArtworkFit;
}): Promise<BusinessCardSheetPng[]> {
  if (input.sides.length === 0) throw new Error("business_card_layout_no_sides");
  if (input.butt.cells.length === 0) throw new Error("business_card_layout_card_does_not_fit");
  return Promise.all(
    input.sides.map(async (side) => ({ label: side.label, png: await buildButtSide(input, side) })),
  );
}

const mmToPx = (mm: number): number => cmToPx(mm / 10, BUSINESS_CARD_SHEET_DPI);

function mmRectToPx(r: { xMm: number; yMm: number; widthMm: number; heightMm: number }): PxRect {
  const left = mmToPx(r.xMm);
  const top = mmToPx(r.yMm);
  return { left, top, width: mmToPx(r.xMm + r.widthMm) - left, height: mmToPx(r.yMm + r.heightMm) - top };
}

async function buildButtSide(
  input: Parameters<typeof buildButtSheetPngs>[0],
  side: ButtSheetSide,
): Promise<Buffer> {
  const { layout, butt, trim, bleedCm } = input;
  const artworkFit = input.artworkFit ?? "fill";
  const source = await sideSourceRaster(side);
  const normalized = await sharp(source, SHARP_OPTS).rotate().flatten({ background: WHITE }).toBuffer();
  const meta = await sharp(normalized, SHARP_OPTS).metadata();
  const srcW = meta.width ?? 0;
  const srcH = meta.height ?? 0;
  const firstPlacement = layout.placements[0]!;
  const turnArtwork = shouldTurnSheetArtwork(srcW, srcH, firstPlacement, artworkFit);
  // Made at the trim size → used whole; otherwise it covers trim + bleed and the bleed is cropped.
  const cropBleedPx = artworkLacksBleed(srcW, srcH, trim, bleedCm) ? 0 : mmToPx(bleedCm * 10);

  const cardBySize = new Map<string, Promise<Buffer>>();
  const cardRaster = (width: number, height: number): Promise<Buffer> => {
    const key = `${width}x${height}`;
    let raster = cardBySize.get(key);
    if (!raster) {
      let pipeline = sharp(normalized, SHARP_OPTS);
      if (turnArtwork) pipeline = pipeline.rotate(270);
      const fullW = width + 2 * cropBleedPx;
      const fullH = height + 2 * cropBleedPx;
      raster = pipeline
        .resize(fullW, fullH, { fit: artworkFit, position: "centre", background: WHITE })
        .flatten({ background: WHITE })
        .png()
        .toBuffer()
        .then((full) =>
          cropBleedPx > 0
            ? sharp(full, SHARP_OPTS).extract({ left: cropBleedPx, top: cropBleedPx, width, height }).png().toBuffer()
            : full,
        );
      cardBySize.set(key, raster);
    }
    return raster;
  };

  const sheetWidthPx = cmToPx(layout.sheetWidthCm, BUSINESS_CARD_SHEET_DPI);
  const sheetHeightPx = cmToPx(layout.sheetHeightCm, BUSINESS_CARD_SHEET_DPI);
  const band = mmRectToPx(butt.band);
  const [r, g, b] = side.bandRgb ?? [255, 255, 255];
  const cards = await Promise.all(
    butt.cells.map(async (cell) => {
      const rect = mmRectToPx(cell);
      return { input: await cardRaster(rect.width, rect.height), left: rect.left, top: rect.top };
    }),
  );
  const sheet = await sharp({
    create: { width: sheetWidthPx, height: sheetHeightPx, channels: 3, background: WHITE },
  })
    .composite([
      {
        input: { create: { width: band.width, height: band.height, channels: 3, background: { r, g, b } } },
        left: band.left,
        top: band.top,
      },
      ...cards,
    ])
    .png()
    .toBuffer();
  const finished = side.rotateDeg === 180 ? sharp(sheet).rotate(180) : sharp(sheet);
  return finished.removeAlpha().withMetadata({ density: BUSINESS_CARD_SHEET_DPI }).png().toBuffer();
}
