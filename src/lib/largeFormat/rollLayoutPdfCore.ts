/**
 * Roll layout PDF builder (browser + server safe — no sharp / Node-only deps).
 */

import {
  PDFDocument,
  StandardFonts,
  appendBezierCurve,
  clip,
  concatTransformationMatrix,
  drawObject,
  endPath,
  fill,
  moveTo,
  popGraphicsState,
  degrees,
  pushGraphicsState,
  rectangle,
  rgb,
  setFillingRgbColor,
  type PDFFont,
  type PDFPage,
  type PDFRef,
} from "pdf-lib";
import { ownBytes } from "@/lib/files/ownBytes";
import { parseJpegOrientation, parsePngOrientation } from "@/lib/files/localFileMeta";
import {
  IMAGE_TO_STORED,
  apply,
  mul,
  orientationMatrix,
  pageToStored,
  pdfRotationToOrientation,
  slotMatrix,
  grownAbout,
  visibleSize,
  wrapMirrors,
  type Mat,
  type SlotRectPt,
} from "./artworkPlacement";
import type { GroupTilePackPlacement } from "./groupTilePack";
import { splitRollLayoutParts, type LayoutPdfPage } from "./rollLayoutParts";
import { shouldTurnArtworkInSlot } from "./artworkTurn";
import {
  LF_EYELET_MARK_DOT_CM,
  LF_EYELET_MARK_OUTER_CM,
  eyeletCaption,
  eyeletMarksTurn,
  lfEyeletMarkPoints,
  type LfEyeletMarks,
} from "./lfEyeletMarks";

export { ROLL_LAYOUT_MAX_PAGE_CM, splitRollLayoutParts, type LayoutPdfPage } from "./rollLayoutParts";
// The turn rules live in a pdf-lib-free module (the layout planner reads them too).
export { shouldRotateContentForPlacement, shouldTurnArtworkInSlot } from "./artworkTurn";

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

export type PreparedRaster = {
  kind: "png" | "jpeg";
  buffer: Uint8Array;
  /**
   * Already laid out for the whole slot (a canvas gallery wrap built on the
   * server: turned, mirror-extended): drawn over the slot as it is.
   */
  fillsSlot?: boolean;
};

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
   * placement footprint already includes this margin: the artwork is drawn on
   * the face (slot minus the margin) and mirrored into the margin all round,
   * for rasters and PDFs alike.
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
   * Banner eyelets per tile id: a punch dot on the artwork for each, and a
   * caption in the white border when the tile has one.
   */
  eyeletMarksByTileId?: ReadonlyMap<string, LfEyeletMarks>;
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

/**
 * A file embedded once in the layout PDF: the XObject, its size as stored and
 * how it is stored (EXIF orientation of a JPEG / TIFF, /Rotate of a PDF page,
 * as an EXIF code). {@link placeArtwork} turns that into the picture as seen.
 */
interface EmbeddedArtwork {
  ref: PDFRef;
  storedWidth: number;
  storedHeight: number;
  orientation: number;
  /** The XObject's own space → the stored picture normalised (unit square, y down). */
  objToStored: Mat;
  /** A PDF page (a form XObject), not a raster. */
  pdfPage?: true;
}

/** Draw an XObject under matrix `m`, optionally clipped to a rectangle (page space). */
function drawXObject(page: PDFPage, art: EmbeddedArtwork, m: Mat, clipRect?: SlotRectPt): void {
  // pdf-lib's own resource names (as `drawImage` / `drawPage` give them).
  const name = page.node.newXObject(art.pdfPage ? "EmbeddedPdfPage" : "Image", art.ref);
  page.pushOperators(
    pushGraphicsState(),
    ...(clipRect
      ? [rectangle(clipRect.x, clipRect.y, clipRect.width, clipRect.height), clip(), endPath()]
      : []),
    concatTransformationMatrix(m[0], m[1], m[2], m[3], m[4], m[5]),
    drawObject(name),
    popGraphicsState(),
  );
}

/**
 * Embed a PDF's first page by its trim box (the finished size: bleed and crop
 * marks stay outside the piece; the box's own origin is honoured, so a page
 * whose media box does not start at 0,0 is not shifted out of its slot) and
 * remember its /Rotate.
 */
async function embedPdfArtwork(pdfDoc: PDFDocument, bytes: Uint8Array): Promise<EmbeddedArtwork> {
  const source = (await PDFDocument.load(bytes)).getPage(0);
  const box = source.getTrimBox();
  const embedded = await pdfDoc.embedPage(source, {
    left: box.x,
    bottom: box.y,
    right: box.x + box.width,
    top: box.y + box.height,
  });
  return {
    ref: embedded.ref,
    storedWidth: embedded.width,
    storedHeight: embedded.height,
    orientation: pdfRotationToOrientation(source.getRotation().angle),
    objToStored: pageToStored(embedded.width, embedded.height),
    pdfPage: true,
  };
}

/** How far the face and its mirror images overlap so no seam shows between them (≈ 0.18 mm). */
const WRAP_OVERLAP_PT = 0.5;

/**
 * Draw an artwork on its face: as it is seen (orientation applied), given a
 * quarter turn when it clearly lies the other way than the face, stretched over
 * the face. With a gallery wrap (`piece` = the whole slot) the face is also
 * mirrored across each edge into the wrap, for rasters and PDFs alike: the
 * mirror images first, then the face on top, each a hair larger than its place
 * so neighbours overlap instead of meeting edge to edge, all clipped to the piece.
 */
function placeArtwork(
  page: PDFPage,
  art: EmbeddedArtwork,
  face: SlotRectPt,
  faceSlot: { widthCm: number; heightCm: number; rotated: boolean },
  piece: SlotRectPt | null,
): void {
  const seen = visibleSize(art.storedWidth, art.storedHeight, art.orientation);
  const turn = shouldTurnArtworkInSlot(seen.width, seen.height, faceSlot);
  const faceMatrix = mul(slotMatrix(face, turn), mul(orientationMatrix(art.orientation), art.objToStored));
  if (!piece) {
    drawXObject(page, art, faceMatrix);
    return;
  }
  const grown = mul(grownAbout(face, WRAP_OVERLAP_PT), faceMatrix);
  for (const mirror of wrapMirrors(face)) drawXObject(page, art, mul(mirror, grown), piece);
  drawXObject(page, art, grown, piece);
}

/** Bezier handle of a quarter circle, as a share of its radius. */
const CIRCLE_K = 0.5522847498;

/**
 * Filled circle, gray 0 (black) to 1 (white). Own operators: pdf-lib's
 * `drawCircle` restores the graphics state between the path and its fill,
 * which the PDF format does not allow and a print RIP may refuse.
 */
function fillCircle(page: PDFPage, x: number, y: number, r: number, gray: number): void {
  const k = r * CIRCLE_K;
  page.pushOperators(
    pushGraphicsState(),
    setFillingRgbColor(gray, gray, gray),
    moveTo(x + r, y),
    appendBezierCurve(x + r, y + k, x + k, y + r, x, y + r),
    appendBezierCurve(x - k, y + r, x - r, y + k, x - r, y),
    appendBezierCurve(x - r, y - k, x - k, y - r, x, y - r),
    appendBezierCurve(x + k, y - r, x + r, y - k, x + r, y),
    fill(),
    popGraphicsState(),
  );
}

/** Cap height of the eyelet caption as a share of its font size (Helvetica). */
const CAPTION_CAP_HEIGHT = 0.72;
const EYELET_CAPTION_FONT_PT = 28;

/**
 * Banner eyelets on a placed artwork: a black dot in a white ring per hole, and
 * the caption in the white border under the picture's bottom edge. Both go with
 * the piece when it is turned on the roll.
 */
function drawEyeletMarks(
  page: PDFPage,
  marks: LfEyeletMarks,
  art: EmbeddedArtwork,
  face: SlotRectPt,
  faceSlot: { widthCm: number; heightCm: number; rotated: boolean },
  captionBandPt: number,
  font: PDFFont | null,
): void {
  const seen = visibleSize(art.storedWidth, art.storedHeight, art.orientation);
  const artworkTurned = shouldTurnArtworkInSlot(seen.width, seen.height, faceSlot);
  const known = eyeletMarksTurn(marks, artworkTurned, faceSlot.rotated);
  const turn = known ?? faceSlot.rotated;
  const laid = turn
    ? { widthCm: faceSlot.heightCm, heightCm: faceSlot.widthCm }
    : { widthCm: faceSlot.widthCm, heightCm: faceSlot.heightCm };
  const points = known === null ? null : lfEyeletMarkPoints(marks, laid);
  const toPage = slotMatrix(face, turn);
  for (const p of points ?? []) {
    const [x, y] = apply(toPage, p.xCm / laid.widthCm, p.yCm / laid.heightCm);
    fillCircle(page, x, y, cmToPt(LF_EYELET_MARK_OUTER_CM / 2), 1);
    fillCircle(page, x, y, cmToPt(LF_EYELET_MARK_DOT_CM / 2), 0);
  }
  if (!font) return;

  const text = eyeletCaption(marks, points, laid);
  const edgePt = turn ? face.height : face.width;
  const size = Math.min(
    EYELET_CAPTION_FONT_PT,
    captionBandPt * 0.5,
    edgePt / font.widthOfTextAtSize(text, 1),
  );
  // Centred across the band, starting at the picture's left edge.
  const baseline = (captionBandPt + size * CAPTION_CAP_HEIGHT) / 2;
  page.drawText(text, {
    ...(turn
      ? { x: face.x + face.width + baseline, y: face.y, rotate: degrees(90) }
      : { x: face.x, y: face.y - baseline }),
    size,
    font,
    color: rgb(0, 0, 0),
  });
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
  const tiffImages = new WeakMap<Uint8Array, { ref: PDFRef; width: number; height: number; orientation?: number }>();
  /** …and one embedded PDF page. */
  const pdfArtworks = new WeakMap<Uint8Array, EmbeddedArtwork>();
  /**
   * …and one prepared + embedded raster per piece geometry (the prep depends on
   * the piece's size, turn and canvas margin only): ten copies of a banner put
   * the picture in the PDF once.
   */
  const rasterArtworks = new WeakMap<Uint8Array, Map<string, Promise<{ art: EmbeddedArtwork; fillsSlot: boolean }>>>();
  let captionFont: PDFFont | null = null;
  const embedRaster = (
    prepared: { kind: "png" | "jpeg"; buffer: Uint8Array; fillsSlot?: boolean },
  ): Promise<{ art: EmbeddedArtwork; fillsSlot: boolean }> =>
    (prepared.kind === "png" ? pdfDoc.embedPng(prepared.buffer) : pdfDoc.embedJpg(ownBytes(prepared.buffer))).then((image) => ({
      art: {
        ref: image.ref,
        storedWidth: image.width,
        storedHeight: image.height,
        // A file passed through keeps its EXIF orientation (JPEG, or a PNG's eXIf chunk): applied at draw time.
        orientation: prepared.fillsSlot
          ? 1
          : prepared.kind === "jpeg"
            ? parseJpegOrientation(prepared.buffer)
            : parsePngOrientation(prepared.buffer),
        objToStored: IMAGE_TO_STORED,
      },
      fillsSlot: prepared.fillsSlot === true,
    }));
  const preparedRaster = (
    asset: RollLayoutPdfAssetInput,
    placement: GroupTilePackPlacement,
    key: string,
    run: () => Promise<{ kind: "png" | "jpeg"; buffer: Uint8Array; fillsSlot?: boolean }>,
  ): Promise<{ art: EmbeddedArtwork; fillsSlot: boolean }> => {
    let byKey = rasterArtworks.get(asset.buffer);
    if (!byKey) {
      byKey = new Map();
      rasterArtworks.set(asset.buffer, byKey);
    }
    const k = `${key}|${placement.widthCm}|${placement.heightCm}|${placement.rotated ? 1 : 0}`;
    let hit = byKey.get(k);
    if (!hit) {
      hit = run().then(embedRaster);
      byKey.set(k, hit);
    }
    return hit;
  };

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

      // Canvas gallery wrap: the face is the slot minus the wrap; the wrap is
      // the face mirrored outwards. White border (e.g. BANNER MATT) and canvas
      // with white sides: the slot is painted white and the artwork drawn on
      // the face inside it. The three are mutually exclusive per material.
      const galleryWrapCm = input.galleryWrapCmByTileId?.get(placement.tileId) ?? 0;
      const whiteEdgeCm = galleryWrapCm > 0 ? 0 : input.whiteEdgeCmByTileId?.get(placement.tileId) ?? 0;
      const borderCm =
        galleryWrapCm > 0 ? 0 : whiteEdgeCm || (input.borderCmByTileId?.get(placement.tileId) ?? 0);
      let insetCm = galleryWrapCm > 0 ? galleryWrapCm : borderCm;
      if (!(placement.widthCm - 2 * insetCm > 0 && placement.heightCm - 2 * insetCm > 0)) insetCm = 0;
      const insetPt = cmToPt(insetCm);
      const face: SlotRectPt = {
        x: xPt + insetPt,
        y: yPt + insetPt,
        width: wPt - 2 * insetPt,
        height: hPt - 2 * insetPt,
      };
      const faceSlot = {
        widthCm: placement.widthCm - 2 * insetCm,
        heightCm: placement.heightCm - 2 * insetCm,
        rotated: placement.rotated,
      };
      const wrapPiece: SlotRectPt | null =
        galleryWrapCm > 0 && insetCm > 0 ? { x: xPt, y: yPt, width: wPt, height: hPt } : null;

      if (borderCm > 0) {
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

      /** The piece's cut line: grey inside the outer edge for white-edge canvas, else the layout's line. */
      const drawCutLine = (): void => {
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
      };

      // Server canvas gallery wrap: the raster prep turns the picture (same rule)
      // and mirrors it out into one seamless raster for the whole slot — PDFs
      // are rendered first. Drawn over the slot as it is.
      const canvasKey = `w${galleryWrapCm}|e${whiteEdgeCm}`;
      if (wrapPiece && input.prepareRaster) {
        const prepareRaster = input.prepareRaster;
        const prepared = await preparedRaster(asset, placement, `slot|${canvasKey}`, () => prepareRaster(asset, placement));
        if (prepared.fillsSlot) {
          drawXObject(page, prepared.art, mul(slotMatrix(wrapPiece, false), IMAGE_TO_STORED));
          drawCutLine();
          continue;
        }
      }

      let art: EmbeddedArtwork;
      if (kind === "pdf") {
        let cached = pdfArtworks.get(asset.buffer);
        if (!cached) {
          cached = await embedPdfArtwork(pdfDoc, asset.buffer);
          pdfArtworks.set(asset.buffer, cached);
        }
        art = cached;
      } else if (kind === "tiff" && !input.prepareRaster) {
        // Browser path: decode in JS and embed the pixels directly (no canvas,
        // CMYK kept). The decoder is only loaded when a TIFF is actually met.
        let image = tiffImages.get(asset.buffer);
        if (!image) {
          const { embedTiffImage } = await import("./tiffPdfImage");
          image = embedTiffImage(pdfDoc, asset.buffer, asset.fileName);
          tiffImages.set(asset.buffer, image);
        }
        art = {
          ref: image.ref,
          storedWidth: image.width,
          storedHeight: image.height,
          orientation: image.orientation ?? 1,
          objToStored: IMAGE_TO_STORED,
        };
      } else {
        // PNG / JPEG — and TIFF when the caller converts rasters itself (server,
        // sharp). A JPEG keeps its EXIF orientation in the browser (pass-through):
        // it is applied here, at draw time.
        art = (await preparedRaster(asset, placement, `slot|${canvasKey}`, () => prepare(asset, placement))).art;
      }
      placeArtwork(page, art, face, faceSlot, wrapPiece);

      const eyelets = input.eyeletMarksByTileId?.get(placement.tileId);
      if (eyelets) {
        const hasBand = borderCm > 0 && insetCm > 0;
        if (hasBand) captionFont ??= await pdfDoc.embedFont(StandardFonts.Helvetica);
        drawEyeletMarks(page, eyelets, art, face, faceSlot, insetPt, hasBand ? captionFont : null);
      }

      drawCutLine();
    }
  }

  input.releaseAssets?.();
  return pdfDoc.save({ useObjectStreams: false });
}
