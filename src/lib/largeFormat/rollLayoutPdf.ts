/**
 * Server-side raster prep for roll layout PDF (sharp). PDF assembly lives in
 * {@link rollLayoutPdfCore.ts}; workshop UI builds PDFs in the browser instead.
 */

import sharp from "sharp";
import { cmToPx } from "@/lib/printDimensions";
import {
  ROLL_LAYOUT_MAX_EMBED_DPI,
  buildRollLayoutPdfBuffer as buildRollLayoutPdfBufferCore,
  buildSheetLayoutPdfBuffer as buildSheetLayoutPdfBufferCore,
  cmToPt,
  type RollLayoutPdfAssetInput,
  type RollLayoutPdfBuildInput,
  type SheetLayoutPdfBuildInput,
} from "./rollLayoutPdfCore";

export {
  ROLL_LAYOUT_MAX_EMBED_DPI,
  cmToPt,
  type RollLayoutPdfAssetInput,
  type RollLayoutPdfBuildInput,
};

const SHARP_OPTS = { limitInputPixels: false, failOn: "none" as const };

/** Re-encode target by extension. TIFF → lossless PNG (sharp reads it natively; 8-bit sRGB). */
function extensionKind(fileName: string): "png" | "jpeg" | null {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "png" || ext === "tif" || ext === "tiff") return "png";
  if (ext === "jpg" || ext === "jpeg") return "jpeg";
  return null;
}

/**
 * Plain pieces: the file as it is when it already fits (300 DPI of the slot at
 * most); otherwise re-encoded with its EXIF orientation baked in and scaled
 * down. The cap is checked whichever way the file lies — the PDF builder turns
 * a file that lies the other way, and capping it against the unturned slot
 * would throw away half its resolution. A JPEG passed through keeps its EXIF
 * orientation; the builder applies it when drawing.
 */
export async function prepareRollLayoutRaster(
  buffer: Buffer,
  fileName: string,
  targetWidthCm: number,
  targetHeightCm: number,
  _rotated: boolean,
): Promise<{ kind: "png" | "jpeg"; buffer: Buffer }> {
  const maxDim = Math.max(
    cmToPx(targetWidthCm, ROLL_LAYOUT_MAX_EMBED_DPI),
    cmToPx(targetHeightCm, ROLL_LAYOUT_MAX_EMBED_DPI),
  );
  const meta = await sharp(buffer, SHARP_OPTS).metadata();
  const srcW = meta.width ?? 0;
  const srcH = meta.height ?? 0;
  const needsResize = srcW > maxDim + 1 || srcH > maxDim + 1;
  const format = meta.format;
  const rasterKind: "png" | "jpeg" | null =
    format === "png" ? "png" : format === "jpeg" || format === "jpg" ? "jpeg" : null;

  if (!needsResize && rasterKind) {
    return { kind: rasterKind, buffer };
  }

  const kind = extensionKind(fileName);

  let pipeline = sharp(buffer, SHARP_OPTS).rotate();
  // TIFF may be CMYK / 16-bit: pdf-lib embeds 8-bit RGB(A) PNG/JPEG only.
  if (format === "tiff") pipeline = pipeline.toColourspace("srgb");

  if (needsResize) {
    pipeline = pipeline.resize(maxDim, maxDim, {
      fit: "inside",
      withoutEnlargement: true,
    });
  }

  const hasAlpha = meta.hasAlpha === true;
  if (hasAlpha || kind === "png" || format === "tiff") {
    return { kind: "png", buffer: await pipeline.png().toBuffer() };
  }
  return {
    kind: "jpeg",
    buffer: await pipeline.jpeg({ quality: 90 }).toBuffer(),
  };
}

/**
 * Raster of a canvas piece (white sides or mirrored gallery wrap): the artwork
 * alone; the PDF builder draws it on the face and leaves the margin white or
 * mirrors the face into it. EXIF rotation is baked in and colours go through
 * sharp, so both kinds match on one roll; transparency is flattened on white
 * (the canvas). Never enlarged, capped at 300 DPI of the face whichever way
 * the source lies.
 */
export async function prepareCanvasFaceRaster(
  buffer: Buffer,
  fileName: string,
  faceWidthCm: number,
  faceHeightCm: number,
): Promise<{ kind: "png" | "jpeg"; buffer: Buffer }> {
  const meta = await sharp(buffer, SHARP_OPTS).metadata();
  if (!meta.width || !meta.height) {
    throw new Error(`Unsupported raster for canvas: ${fileName}`);
  }
  const maxDim = Math.max(
    cmToPx(faceWidthCm, ROLL_LAYOUT_MAX_EMBED_DPI),
    cmToPx(faceHeightCm, ROLL_LAYOUT_MAX_EMBED_DPI),
  );
  const needsResize = meta.width > maxDim + 1 || meta.height > maxDim + 1;
  const isTiff = meta.format === "tiff";
  const plain =
    (meta.format === "png" || meta.format === "jpeg") &&
    (meta.orientation ?? 1) === 1 &&
    meta.hasAlpha !== true &&
    meta.icc == null &&
    meta.space === "srgb";
  if (plain && !needsResize) {
    return { kind: meta.format === "png" ? "png" : "jpeg", buffer };
  }

  let pipeline = sharp(buffer, SHARP_OPTS).rotate();
  if (meta.hasAlpha === true) pipeline = pipeline.flatten({ background: "#ffffff" });
  if (isTiff) pipeline = pipeline.toColourspace("srgb");
  if (needsResize) {
    pipeline = pipeline.resize(maxDim, maxDim, { fit: "inside", withoutEnlargement: true });
  }
  if (meta.hasAlpha === true || isTiff || extensionKind(fileName) === "png") {
    return { kind: "png", buffer: await pipeline.png().toBuffer() };
  }
  return { kind: "jpeg", buffer: await pipeline.jpeg({ quality: 90 }).toBuffer() };
}

function sharpPrepareRaster(
  input: Pick<RollLayoutPdfBuildInput, "galleryWrapCmByTileId" | "whiteEdgeCmByTileId">,
): NonNullable<RollLayoutPdfBuildInput["prepareRaster"]> {
  return async (asset, placement) => {
    const galleryWrapCm = input.galleryWrapCmByTileId?.get(placement.tileId) ?? 0;
    const whiteEdgeCm = galleryWrapCm > 0 ? 0 : input.whiteEdgeCmByTileId?.get(placement.tileId) ?? 0;
    const canvasMarginCm = galleryWrapCm || whiteEdgeCm;
    const faceWidthCm = placement.widthCm - 2 * canvasMarginCm;
    const faceHeightCm = placement.heightCm - 2 * canvasMarginCm;
    if (canvasMarginCm > 0 && faceWidthCm > 0 && faceHeightCm > 0) {
      return prepareCanvasFaceRaster(Buffer.from(asset.buffer), asset.fileName, faceWidthCm, faceHeightCm);
    }
    const prepared = await prepareRollLayoutRaster(
      Buffer.from(asset.buffer),
      asset.fileName,
      placement.widthCm,
      placement.heightCm,
      placement.rotated,
    );
    return { kind: prepared.kind, buffer: prepared.buffer };
  };
}

export async function buildRollLayoutPdfBuffer(
  input: RollLayoutPdfBuildInput,
): Promise<Uint8Array> {
  return buildRollLayoutPdfBufferCore({
    ...input,
    prepareRaster: sharpPrepareRaster(input),
  });
}

/** Sheet layout PDF (one page per sheet) with sharp raster prep, as the roll one. */
export async function buildSheetLayoutPdfBuffer(
  input: SheetLayoutPdfBuildInput,
): Promise<Uint8Array> {
  return buildSheetLayoutPdfBufferCore({
    ...input,
    prepareRaster: sharpPrepareRaster(input),
  });
}
