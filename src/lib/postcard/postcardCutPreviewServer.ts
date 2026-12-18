/**
 * Board preview of a Purcell postcard line's cut: one card as placed on the
 * sheet (thumbnail, transparency kept) with the cut line the CUT pdf draws —
 * the traced shape or the trim rectangle — in footprint-local mm. Cached
 * under `layouts/cut-previews/` per (front file, every shape input).
 * Server-only (sharp).
 */
import { createHash } from "node:crypto";
import { readOrderFileBuffer } from "@/lib/largeFormat/readOrderFileBuffer";
import { readStoredLayoutFile, storeLayoutFile } from "@/lib/largeFormat/storeRollLayoutPdf";
import { pathToSvgD, polygonPath } from "@/lib/largeFormat/contourGeometry";
import { simplifyClosed } from "@/lib/cutContour/trace";
import { CUT_PREVIEW_SIMPLIFY_MM } from "@/lib/cutContour/previewServer";
import { businessCardTrimSize } from "@/lib/businessCard/parseBusinessCardLineData";
import { sheetProductConfig } from "@/lib/sheetProduct/sheetProductConfig";
import {
  SheetPrintError,
  sheetLineArtwork,
  sheetLinePostcardCutShape,
  type SheetLineGeometry,
  type SheetPrintLine,
} from "@/lib/sheetProduct/lineSheetPrint";
import { POSTCARD_CUT_SHAPE_VERSION, postcardCardThumb, type PostcardCutRectReason } from "./postcardCutShape";

export interface PostcardCutPreview {
  /** «traced» = by the shape (transparent background), «rect» = the trim rectangle. */
  cutShape: "traced" | "rect";
  cutShapeReason: PostcardCutRectReason | null;
  /** One card's footprint as placed (mm): the frame of `thumb` and `cutD`. */
  footprintMm: { widthMm: number; heightMm: number };
  bleedMm: number;
  /** Cut line (footprint-local mm SVG `d`). */
  cutD: string;
  thumb: string | null;
  thinPartsWidened: boolean;
  trimSizedFile: boolean;
}

function cacheKey(fileUrl: string, line: Pick<SheetPrintLine, "data">, geometry: SheetLineGeometry, bleedMm: number): string {
  const first = geometry.cut?.planePlacements[0];
  const slot = geometry.layout.placements[0];
  const trim = businessCardTrimSize(line.data);
  const payload = JSON.stringify([
    "postcard-cut",
    POSTCARD_CUT_SHAPE_VERSION,
    fileUrl,
    first?.widthMm,
    first?.heightMm,
    slot?.widthCm,
    slot?.heightCm,
    slot?.rotated,
    trim.widthCm,
    trim.heightCm,
    bleedMm,
    line.data.artworkFit ?? "fill",
  ]);
  return `layouts/cut-previews/${createHash("sha256").update(payload).digest("hex").slice(0, 40)}.json`;
}

export async function postcardCutPreview(line: SheetPrintLine, geometry: SheetLineGeometry): Promise<PostcardCutPreview> {
  const first = geometry.cut?.planePlacements[0];
  const slot = geometry.layout.placements[0];
  if (!first || !slot) throw new SheetPrintError("sheet_line_no_cut", "Позиция режется на гильотине — файла «Рез» для неё нет");
  const config = sheetProductConfig(line.productType);
  const bleedMm = (line.data.bleedCm ?? config.bleedCm) * 10;
  const { front } = sheetLineArtwork(line);
  const key = cacheKey(front.fileUrl, line, geometry, bleedMm);
  const cached = await readStoredLayoutFile(key).catch(() => null);
  if (cached) {
    try {
      return JSON.parse(cached.toString("utf8")) as PostcardCutPreview;
    } catch {
      /* rebuild */
    }
  }
  const buffer = await readOrderFileBuffer(front.fileUrl).catch(() => null);
  if (!buffer || buffer.byteLength === 0) {
    throw new SheetPrintError("file_load_failed", `Не удалось загрузить файл «${front.fileName}» — перезагрузите файл`, 422);
  }
  const shape = await sheetLinePostcardCutShape(line, geometry, buffer);
  const fp = { widthMm: first.widthMm, heightMm: first.heightMm };
  const cutD =
    shape.kind === "traced"
      ? shape.loops.map((l) => pathToSvgD(polygonPath(simplifyClosed(l, CUT_PREVIEW_SIMPLIFY_MM)))).join("")
      : pathToSvgD(polygonPath([
          { x: bleedMm, y: bleedMm },
          { x: fp.widthMm - bleedMm, y: bleedMm },
          { x: fp.widthMm - bleedMm, y: fp.heightMm - bleedMm },
          { x: bleedMm, y: fp.heightMm - bleedMm },
        ]));
  const thumb = await postcardCardThumb({
    buffer,
    fileName: front.fileName,
    footprintMm: fp,
    placement: { widthCm: slot.widthCm, heightCm: slot.heightCm, rotated: slot.rotated },
    trim: businessCardTrimSize(line.data),
    bleedCm: bleedMm / 10,
    artworkFit: line.data.artworkFit ?? "fill",
    generatesMissingBleed: config.generatesMissingBleed,
  });
  const out: PostcardCutPreview = {
    cutShape: shape.kind,
    cutShapeReason: shape.kind === "rect" ? shape.reason : null,
    footprintMm: fp,
    bleedMm,
    cutD,
    thumb,
    thinPartsWidened: shape.kind === "traced" ? shape.thinPartsWidened : false,
    trimSizedFile: shape.kind === "traced" ? shape.trimSizedFile : false,
  };
  // A file that could not be read is not cached: the next look tries again.
  if (shape.kind === "traced" || shape.reason !== "unreadable") {
    await storeLayoutFile(Buffer.from(JSON.stringify(out)), "cut-preview.json", "application/json", { key }).catch((error) =>
      console.error("[postcard-cut-preview] cache write failed", error),
    );
  }
  return out;
}
