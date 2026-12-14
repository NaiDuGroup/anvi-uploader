/**
 * Roll layout PDF builder (browser + server safe — no sharp / Node-only deps).
 */

import { PDFDocument, degrees, drawImage as drawImageOperators, rgb, type PDFRef } from "pdf-lib";
import type { GroupTilePackPlacement } from "./groupTilePack";
import { splitRollLayoutParts, type LayoutPdfPage } from "./rollLayoutParts";

export { ROLL_LAYOUT_MAX_PAGE_CM, splitRollLayoutParts, type LayoutPdfPage } from "./rollLayoutParts";

const CM_PER_INCH = 2.54;
const PT_PER_INCH = 72;

export const ROLL_LAYOUT_MAX_EMBED_DPI = 300;
const BORDER_WIDTH_PT = 0.5;

/** Cut-line drawn around every placement. */
export interface RollLayoutTileBorder {
  widthPt: number;
  /** 0 = black, 1 = white. */
  gray: number;
}

/** Roll layouts: thin black hairline. */
const DEFAULT_TILE_BORDER: RollLayoutTileBorder = { widthPt: BORDER_WIDTH_PT, gray: 0 };

/** Canvas with white sides: light-grey 0.2 mm line on the outer edge, inside the piece — where to cut. */
export const WHITE_EDGE_CUT_LINE: RollLayoutTileBorder = { widthPt: (0.02 / CM_PER_INCH) * PT_PER_INCH, gray: 0.75 };

export function cmToPt(cm: number): number {
  return (cm / CM_PER_INCH) * PT_PER_INCH;
}

export type RollLayoutAssetKind = "png" | "jpeg" | "pdf" | "tiff";

export interface RollLayoutPdfAssetInput {
  tileId: string;
  fileName: string;
  buffer: Uint8Array;
}

export type PreparedRaster = { kind: "png" | "jpeg"; buffer: Uint8Array };

export interface RollLayoutPdfBuildInput {
  printableWidthCm: number;
  totalAlongCm: number;
  placements: readonly GroupTilePackPlacement[];
  getAsset: (tileId: string) => Promise<RollLayoutPdfAssetInput>;
  releaseAssets?: () => void;
  /** Override raster prep (server uses sharp). Default: pass-through original bytes. */
  prepareRaster?: (
    asset: RollLayoutPdfAssetInput,
    placement: GroupTilePackPlacement,
  ) => Promise<PreparedRaster>;
  /**
   * White margin (cm) printed on every side of a placement, keyed by tile id
   * (e.g. BANNER MATT → 4 cm). The placement footprint already includes this
   * margin; the artwork is drawn inset so the surrounding band stays white.
   */
  borderCmByTileId?: ReadonlyMap<string, number>;
  /**
   * Mirrored gallery-wrap margin (cm) per tile id (e.g. canvas → 4 cm). The
   * placement footprint already includes this margin and the prepared raster
   * already contains the mirrored border, so the artwork is drawn across the
   * full slot (no white band, no inset). Requires a `prepareRaster` that
   * actually mirror-extends the source (server / sharp); the pass-through
   * default would merely stretch the face over the wrapped slot.
   */
  galleryWrapCmByTileId?: ReadonlyMap<string, number>;
  /**
   * Canvas with white sides: margin (cm) per tile id, part of the placement
   * footprint like the wrap above. The artwork is drawn exactly on the face,
   * the margin stays white, the outer edge gets {@link WHITE_EDGE_CUT_LINE}
   * instead of `tileBorder`.
   */
  whiteEdgeCmByTileId?: ReadonlyMap<string, number>;
  /**
   * Cut-line around each placement. Defaults to a black 0.5 pt hairline (roll
   * layouts); business card sheets pass a grey 1 px line. `"none"` skips it.
   */
  tileBorder?: RollLayoutTileBorder | "none";
}

export function extensionKind(fileName: string): RollLayoutAssetKind | null {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "pdf";
  if (ext === "png") return "png";
  if (ext === "jpg" || ext === "jpeg") return "jpeg";
  if (ext === "tif" || ext === "tiff") return "tiff";
  return null;
}

/** Classic TIFF magic: `II*\0` (little endian) or `MM\0*` (big endian). */
export function isTiffBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  const le = bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00;
  const be = bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a;
  return le || be;
}

/**
 * How to place an asset: by extension, except that TIFF is recognised by its
 * magic bytes too (and a mislabelled `.tif` that is really a PNG/JPEG is
 * embedded as what it is).
 */
export function detectAssetKind(
  bytes: Uint8Array,
  fileName: string,
): RollLayoutAssetKind | null {
  if (isTiffBytes(bytes)) return "tiff";
  const ext = extensionKind(fileName);
  if (ext === "tiff") return detectRasterKind(bytes, "") ?? "tiff";
  return ext;
}

export function detectRasterKind(
  bytes: Uint8Array,
  fileName: string,
): "png" | "jpeg" | null {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) return "jpeg";
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "png";
  }
  const ext = extensionKind(fileName);
  if (ext === "png" || ext === "jpeg") return ext;
  return null;
}

/** Embed print-ready rasters as-is (no recompress). Rotation is applied at PDF draw time. */
export async function prepareRollLayoutRasterPassThrough(
  asset: RollLayoutPdfAssetInput,
  _placement: GroupTilePackPlacement,
): Promise<PreparedRaster> {
  const kind = detectRasterKind(asset.buffer, asset.fileName);
  if (!kind) {
    throw new Error(`Unsupported raster: ${asset.fileName}`);
  }
  return { kind, buffer: asset.buffer };
}

function topDownCmToPdfY(pageHeightPt: number, yCm: number, heightCm: number): number {
  return pageHeightPt - cmToPt(yCm + heightCm);
}

const ASPECT_LOG_EPS = 0.02;

function aspectRatio(width: number, height: number): number {
  return width / height;
}

function aspectsClose(a: number, b: number): boolean {
  if (a <= 0 || b <= 0) return false;
  return Math.abs(Math.log(a / b)) <= ASPECT_LOG_EPS;
}

/**
 * Packer `rotated` swaps placement width/height to fit the roll — not always
 * "rotate file pixels". Print files are often already stored in the turned
 * orientation (e.g. order 235×115 cm but JPEG pixels are 115×235).
 */
export function shouldRotateContentForPlacement(
  pixelWidth: number,
  pixelHeight: number,
  placement: GroupTilePackPlacement,
): boolean {
  if (!placement.rotated) return false;

  const imgAspect = aspectRatio(pixelWidth, pixelHeight);
  const slotAspect = aspectRatio(placement.widthCm, placement.heightCm);
  const orderAspect = aspectRatio(placement.heightCm, placement.widthCm);

  if (aspectsClose(imgAspect, slotAspect)) return false;
  if (aspectsClose(imgAspect, orderAspect)) return true;

  return (
    Math.abs(Math.log(imgAspect / orderAspect)) <
    Math.abs(Math.log(imgAspect / slotAspect))
  );
}

/** Aspect (log) from which a picture or slot clearly lies or stands; closer to square it is ambiguous. */
const CLEAR_ORIENTATION_LOG = 0.1;

/**
 * Roll / sheet layouts: does the artwork need a quarter turn to fill its slot?
 * Unlike {@link shouldRotateContentForPlacement} (business cards) it also turns
 * the file in a tile the packer did NOT rotate: a lying 42×30 file ordered as
 * 30×42 would otherwise be squeezed into the standing slot. Nearly square files
 * stay as they are in such a tile, so no picture is put on its side for a few percent.
 */
export function shouldTurnArtworkInSlot(
  pixelWidth: number,
  pixelHeight: number,
  placement: GroupTilePackPlacement,
): boolean {
  if (placement.rotated) return shouldRotateContentForPlacement(pixelWidth, pixelHeight, placement);

  const imgAspect = aspectRatio(pixelWidth, pixelHeight);
  const slotAspect = aspectRatio(placement.widthCm, placement.heightCm);
  if (aspectsClose(imgAspect, slotAspect)) return false;
  if (aspectsClose(imgAspect, 1 / slotAspect)) return true;

  const img = Math.log(imgAspect);
  const slot = Math.log(slotAspect);
  return (
    Math.abs(img) > CLEAR_ORIENTATION_LOG &&
    Math.abs(slot) > CLEAR_ORIENTATION_LOG &&
    Math.sign(img) !== Math.sign(slot)
  );
}

function drawRotatedContent(
  draw: (
    x: number,
    y: number,
    width: number,
    height: number,
    rotate?: ReturnType<typeof degrees>,
  ) => void,
  xPt: number,
  yPt: number,
  wPt: number,
  hPt: number,
  rotateContent: boolean,
): void {
  if (rotateContent) {
    draw(xPt + wPt, yPt, hPt, wPt, degrees(90));
  } else {
    draw(xPt, yPt, wPt, hPt);
  }
}

/** {@link drawRotatedContent} for content that also needs its own quarter turns (counter-clockwise degrees). */
function drawTurnedContent(
  draw: (x: number, y: number, width: number, height: number, rotate: ReturnType<typeof degrees>) => void,
  xPt: number,
  yPt: number,
  wPt: number,
  hPt: number,
  turnCcw: number,
): void {
  const turn = ((turnCcw % 360) + 360) % 360;
  if (turn === 90) draw(xPt + wPt, yPt, hPt, wPt, degrees(90));
  else if (turn === 180) draw(xPt + wPt, yPt + hPt, wPt, hPt, degrees(180));
  else if (turn === 270) draw(xPt, yPt + hPt, hPt, wPt, degrees(270));
  else draw(xPt, yPt, wPt, hPt, degrees(0));
}

/** @deprecated name — the parts as pages of one PDF; see {@link splitRollLayoutParts}. */
export const splitRollLayoutPages = splitRollLayoutParts;

export async function buildRollLayoutPdfBuffer(
  input: RollLayoutPdfBuildInput,
): Promise<Uint8Array> {
  // The board downloads a long layout as separate part files, each ≤ 500 cm
  // (one page). Anything longer reaching here still gets balanced pages.
  return buildLayoutPdfPages({
    ...input,
    pages: splitRollLayoutParts(input.placements, input.printableWidthCm, input.totalAlongCm),
  });
}


export type SheetLayoutPdfBuildInput = Omit<
  RollLayoutPdfBuildInput,
  "printableWidthCm" | "totalAlongCm" | "placements"
> & {
  /** Sheet size (cm) = page size of every page, e.g. 61 × 86 (VATMAN A1). */
  sheetWidthCm: number;
  sheetHeightCm: number;
  /** Pieces per sheet, in sheet coordinates (margin included); one page each. */
  sheets: ReadonlyArray<readonly GroupTilePackPlacement[]>;
};

/**
 * Sheet layout PDF: one page per sheet, the page exactly the sheet size, the
 * pieces drawn and outlined exactly as on a roll layout.
 */
export async function buildSheetLayoutPdfBuffer(
  input: SheetLayoutPdfBuildInput,
): Promise<Uint8Array> {
  return buildLayoutPdfPages({
    ...input,
    pages: input.sheets.map((placements) => ({
      widthCm: input.sheetWidthCm,
      heightCm: input.sheetHeightCm,
      placements,
    })),
  });
}

async function buildLayoutPdfPages(
  input: Omit<RollLayoutPdfBuildInput, "printableWidthCm" | "totalAlongCm" | "placements"> & {
    pages: readonly LayoutPdfPage[];
  },
): Promise<Uint8Array> {
  const prepare =
    input.prepareRaster ?? prepareRollLayoutRasterPassThrough;
  const border = input.tileBorder ?? DEFAULT_TILE_BORDER;

  const pdfDoc = await PDFDocument.create();
  /** Copies of one file share one decoded TIFF image (keyed by the asset buffer, weakly). */
  const tiffImages = new WeakMap<Uint8Array, { ref: PDFRef; width: number; height: number }>();

  for (const pageSpec of input.pages) {
    const pageWidthPt = cmToPt(pageSpec.widthCm);
    const pageHeightPt = cmToPt(pageSpec.heightCm);
    const page = pdfDoc.addPage([pageWidthPt, pageHeightPt]);

    for (const placement of pageSpec.placements) {
      const asset = await input.getAsset(placement.tileId);

      const xPt = cmToPt(placement.xCm);
      const yPt = topDownCmToPdfY(pageHeightPt, placement.yCm, placement.heightCm);
      const wPt = cmToPt(placement.widthCm);
      const hPt = cmToPt(placement.heightCm);

      // Gallery wrap (canvas): the prepared raster already includes the mirrored
      // margins, so it fills the whole slot — no white band, no inset. This wins
      // over the white-border path (the two are mutually exclusive per material).
      const galleryWrapCm = input.galleryWrapCmByTileId?.get(placement.tileId) ?? 0;
      // White border (e.g. BANNER MATT): paint the full slot white, then draw the
      // artwork inset by `borderCm` on every side so the band stays blank.
      // Canvas with white sides is drawn the same way.
      const whiteEdgeCm = galleryWrapCm > 0 ? 0 : input.whiteEdgeCmByTileId?.get(placement.tileId) ?? 0;
      const borderCm =
        galleryWrapCm > 0 ? 0 : whiteEdgeCm || (input.borderCmByTileId?.get(placement.tileId) ?? 0);
      const borderPt = borderCm > 0 ? cmToPt(borderCm) : 0;
      const artXPt = xPt + borderPt;
      const artYPt = yPt + borderPt;
      const artWPt = wPt - 2 * borderPt;
      const artHPt = hPt - 2 * borderPt;
      const artPlacement =
        borderPt > 0
          ? {
              ...placement,
              widthCm: placement.widthCm - 2 * borderCm,
              heightCm: placement.heightCm - 2 * borderCm,
            }
          : placement;

      if (borderPt > 0) {
        page.drawRectangle({
          x: xPt,
          y: yPt,
          width: wPt,
          height: hPt,
          color: rgb(1, 1, 1),
        });
      }

      const kind = detectAssetKind(asset.buffer, asset.fileName);
      if (!kind) {
        throw new Error(`Unsupported file type: ${asset.fileName}`);
      }

      if (kind === "pdf" && whiteEdgeCm > 0) {
        // The page as it is seen (its own /Rotate applied) fills the face.
        const source = (await PDFDocument.load(asset.buffer)).getPage(0);
        const embeddedPage = await pdfDoc.embedPage(source);
        const pageTurn = source.getRotation().angle;
        const turned = Math.abs(pageTurn) % 180 === 90;
        const rotateContent = shouldTurnArtworkInSlot(
          turned ? embeddedPage.height : embeddedPage.width,
          turned ? embeddedPage.width : embeddedPage.height,
          artPlacement,
        );
        drawTurnedContent(
          (x, y, width, height, rotate) => {
            page.drawPage(embeddedPage, { x, y, width, height, rotate });
          },
          artXPt,
          artYPt,
          artWPt,
          artHPt,
          (rotateContent ? 90 : 0) - pageTurn,
        );
      } else if (kind === "pdf") {
        const [embeddedPage] = await pdfDoc.embedPdf(asset.buffer, [0]);
        const rotateContent = shouldTurnArtworkInSlot(
          embeddedPage.width,
          embeddedPage.height,
          artPlacement,
        );
        drawRotatedContent(
          (x, y, width, height, rotate) => {
            page.drawPage(embeddedPage, { x, y, width, height, rotate });
          },
          artXPt,
          artYPt,
          artWPt,
          artHPt,
          rotateContent,
        );
      } else if (kind === "tiff" && !input.prepareRaster) {
        // Browser path: decode in JS and embed the pixels directly (no canvas,
        // CMYK kept). The decoder is only loaded when a TIFF is actually met.
        let image = tiffImages.get(asset.buffer);
        if (!image) {
          const { embedTiffImage } = await import("./tiffPdfImage");
          image = embedTiffImage(pdfDoc, asset.buffer, asset.fileName);
          tiffImages.set(asset.buffer, image);
        }
        const { ref } = image;
        const rotateContent = shouldTurnArtworkInSlot(
          image.width,
          image.height,
          artPlacement,
        );
        drawRotatedContent(
          (x, y, width, height, rotate) => {
            const name = page.node.newXObject("Image", ref);
            page.pushOperators(
              ...drawImageOperators(name, {
                x,
                y,
                width,
                height,
                rotate: rotate ?? degrees(0),
                xSkew: degrees(0),
                ySkew: degrees(0),
              }),
            );
          },
          artXPt,
          artYPt,
          artWPt,
          artHPt,
          rotateContent,
        );
      } else {
        // PNG / JPEG — and TIFF when the caller converts rasters itself (server, sharp).
        const prepared = await prepare(asset, placement);
        const image =
          prepared.kind === "png"
            ? await pdfDoc.embedPng(prepared.buffer)
            : await pdfDoc.embedJpg(prepared.buffer);
        const rotateContent = shouldTurnArtworkInSlot(
          image.width,
          image.height,
          artPlacement,
        );
        drawRotatedContent(
          (x, y, width, height, rotate) => {
            page.drawImage(image, { x, y, width, height, rotate });
          },
          artXPt,
          artYPt,
          artWPt,
          artHPt,
          rotateContent,
        );
      }

      if (whiteEdgeCm > 0) {
        const { widthPt, gray } = WHITE_EDGE_CUT_LINE;
        page.drawRectangle({
          x: xPt + widthPt / 2,
          y: yPt + widthPt / 2,
          width: wPt - widthPt,
          height: hPt - widthPt,
          borderWidth: widthPt,
          borderColor: rgb(gray, gray, gray),
          borderOpacity: 1,
        });
      } else if (border !== "none") {
        page.drawRectangle({
          x: xPt,
          y: yPt,
          width: wPt,
          height: hPt,
          borderWidth: border.widthPt,
          borderColor: rgb(border.gray, border.gray, border.gray),
          borderOpacity: 1,
        });
      }
    }
  }

  input.releaseAssets?.();
  return pdfDoc.save({ useObjectStreams: false });
}
