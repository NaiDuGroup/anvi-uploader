import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { LF_ROLL_WIDTH_MAX_METERS } from "@/lib/largeFormat/lfSheet";
import { buildRollLayoutPdfBuffer, buildSheetLayoutPdfBuffer } from "@/lib/largeFormat/rollLayoutPdf";
import { loadLfSheetSpecs } from "@/lib/largeFormat/lfSheetSpecs";
import { resolveGalleryWrapCm } from "@/lib/largeFormat/lfLayoutBorder";
import { canvasEdgeTileMargins, lfLineCanvasEdge } from "@/lib/largeFormat/canvasEdge";
import { parseLargeFormatLineData } from "@/lib/largeFormat/parseLargeFormatLineData";
import { readOrderFileBuffer } from "@/lib/largeFormat/readOrderFileBuffer";
import { storeRollLayoutPdf } from "@/lib/largeFormat/storeRollLayoutPdf";
import { buildRollLayoutPdfFileName } from "@/lib/largeFormat/rollLayoutPdfFileName";
import { getOrCreateAccountingSettings } from "@/lib/accounting/accountingSettings";
import { parseProductionCostsJson } from "@/lib/accounting/types";
import { loadCutFramePlan } from "@/lib/largeFormat/cutFramePlanServer";
import { ensureCutFramePrint, readCachedCutFramePrint } from "@/lib/largeFormat/cutFramePrintServer";
import { lfContourCutSettings } from "@/lib/largeFormat/lfContourCut";
import { cutFrameNumberLabel } from "@/lib/largeFormat/lfCutFrames";
import { LayoutFileLoadError, layoutRouteErrorBody } from "@/lib/largeFormat/layoutRouteErrors";
import { lfFillerLayoutErrorBody, loadLayoutFillers, type LayoutFillerAssets } from "@/lib/lfFillers/fillerLayoutServer";

/** A layout call builds at most this many missing cut frames itself; the board pre-builds them one call each. */
const LAYOUT_MAX_INLINE_CUT_FRAMES = 2;

export const runtime = "nodejs";
/** Large 300 DPI banners can take minutes to assemble on the server. */
export const maxDuration = 300;

/** «Край холста» stored on the order line of a tile's file. */
function fileCanvasEdge(file: { orderLine: { largeFormatLineData: unknown } } | undefined) {
  return lfLineCanvasEdge(parseLargeFormatLineData(file?.orderLine.largeFormatLineData));
}

const placementSchema = z.object({
  tileId: z.string().min(1),
  label: z.string(),
  xCm: z.number().finite().nonnegative(),
  yCm: z.number().finite().nonnegative(),
  widthCm: z.number().finite().positive(),
  heightCm: z.number().finite().positive(),
  rotated: z.boolean(),
});

const tilesSchema = z
  .array(
    z.object({
      tileId: z.string().min(1),
      fileId: z.string().min(1),
    }),
  )
  .min(1);

/**
 * «Резка по контуру» frames placed as tiles of the roll layout: the plan of
 * these cut lines is recomputed here; each frame tile is that frame's PRINT
 * pdf (cached by the board before this call), embedded as is.
 */
const cutFramesSchema = z.object({
  orderLineIds: z.array(z.string().min(1)).min(1).max(200),
  frameLengthMm: z.number().int().min(200).max(5000).optional(),
  frames: z.array(z.object({ tileId: z.string().min(1), frameIndex: z.number().int().min(0) })).min(1).max(500),
});

const rollBodySchema = z.object({
  materialLabel: z.string().min(1).max(200),
  /** Listed in the downloaded file name. Optional for older clients. */
  orderNumbers: z.array(z.number().int()).max(500).optional(),
  // A roll is at most LF_ROLL_WIDTH_MAX_METERS wide (a «5500 cm» width is a cm-as-metres mistake).
  printableWidthCm: z.number().finite().positive().max(LF_ROLL_WIDTH_MAX_METERS * 100),
  totalAlongCm: z.number().finite().positive(),
  placements: z.array(placementSchema).min(1),
  // Plain prints; may be empty when the layout holds cut frames only.
  tiles: z.array(z.object({ tileId: z.string().min(1), fileId: z.string().min(1) })),
  cutFrames: cutFramesSchema.optional(),
  /** «Для остатков»: which own design lies on which tile; file and size come from the database. */
  fillers: z.array(z.object({ tileId: z.string().min(1), designId: z.string().min(1) })).min(1).max(500).optional(),
  /** One part of a layout longer than a PDF page: named `…-part1of2.pdf`. */
  part: z
    .object({ index: z.number().int().min(0), count: z.number().int().min(1).max(100) })
    .refine((p) => p.index < p.count)
    .optional(),
});

/**
 * Sheet layout (VATMAN A1): pieces per sheet, one PDF page per sheet. The page
 * size is the material's sheet size read on the server, never the client's.
 */
const sheetBodySchema = z.object({
  layout: z.literal("sheet"),
  materialLabel: z.string().min(1).max(200),
  orderNumbers: z.array(z.number().int()).max(500).optional(),
  sheets: z.array(z.array(placementSchema).min(1)).min(1).max(500),
  tiles: tilesSchema,
});

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (user.role !== "workshop" && user.role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (body && typeof body === "object" && (body as { layout?: unknown }).layout === "sheet") {
    return postSheetLayout(body);
  }

  const parsed = rollBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const {
    materialLabel,
    orderNumbers,
    printableWidthCm,
    totalAlongCm,
    placements,
    tiles,
    cutFrames,
    fillers,
    part,
  } = parsed.data;
  if (tiles.length === 0 && !cutFrames) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const placementIds = new Set(placements.map((p) => p.tileId));
  const uniqueTileIds = [...new Set([...tiles.map((t) => t.tileId), ...(cutFrames?.frames.map((f) => f.tileId) ?? [])])];
  for (const tileId of uniqueTileIds) {
    if (!placementIds.has(tileId)) {
      return NextResponse.json(
        { error: `Tile ${tileId} has no placement` },
        { status: 400 },
      );
    }
  }

  const fileIds = [...new Set(tiles.map((t) => t.fileId))];
  const files = await prisma.file.findMany({
    where: { id: { in: fileIds } },
    select: {
      id: true,
      fileName: true,
      fileUrl: true,
      orderLine: {
        select: {
          productionStatus: true,
          largeFormatLineData: true,
          largeFormatMaterial: { select: { materialForm: true } },
          order: { select: { orderNumber: true } },
        },
      },
    },
  });
  // Sheet materials (VATMAN A1) are printed sheet by sheet, never on a roll layout —
  // also lines priced while the material was still a roll.
  if (files.some((f) => f.orderLine.largeFormatMaterial?.materialForm === "sheet")) {
    return NextResponse.json({ error: "material_is_sheet" }, { status: 409 });
  }
  // «Нужен макет» lines are never laid out (the planner does not offer them either).
  if (files.some((f) => f.orderLine.productionStatus === "NEEDS_LAYOUT")) {
    return NextResponse.json({ error: "line_needs_layout" }, { status: 409 });
  }
  const fileMap = new Map(files.map((f) => [f.id, f]));

  const tileToFileId = new Map(tiles.map((t) => [t.tileId, t.fileId]));
  const bufferByFileId = new Map<string, Buffer>();

  // Cut frames: PRINT pdf per frame tile, from the cache (built inline only for a few).
  const frameAssets = new Map<string, { fileName: string; buffer: Uint8Array }>();
  if (cutFrames) {
    const acct = await getOrCreateAccountingSettings();
    const frameLengthMm =
      cutFrames.frameLengthMm ?? lfContourCutSettings(parseProductionCostsJson(acct.productionCosts)).lfContourCutFrameLengthMm;
    const loaded = await loadCutFramePlan(prisma, cutFrames.orderLineIds, frameLengthMm);
    if (!loaded.ok) {
      return NextResponse.json(
        { error: loaded.error, ...(loaded.message ? { message: loaded.message } : {}) },
        { status: loaded.status },
      );
    }
    const { plan, lines } = loaded;
    const placementById = new Map(placements.map((p) => [p.tileId, p]));
    const cached: Array<Uint8Array | null> = [];
    for (const f of cutFrames.frames) {
      const frame = plan.frames[f.frameIndex];
      const pl = placementById.get(f.tileId);
      if (!frame || !pl) return NextResponse.json({ error: "frame_not_found" }, { status: 404 });
      // The tile must be the frame: 37 cm × its length, either way round.
      const w = plan.frameWidthMm / 10;
      const l = frame.lengthMm / 10;
      const fits = (a: number, b: number) => Math.abs(pl.widthCm - a) < 0.05 && Math.abs(pl.heightCm - b) < 0.05;
      if (!fits(w, l) && !fits(l, w)) return NextResponse.json({ error: "frame_size_mismatch" }, { status: 409 });
      cached.push(await readCachedCutFramePrint(plan, lines, f.frameIndex));
    }
    const missing = cutFrames.frames.filter((_, i) => !cached[i]).map((f) => f.frameIndex);
    if (missing.length > LAYOUT_MAX_INLINE_CUT_FRAMES) {
      return NextResponse.json({ error: "cut_frames_not_ready", missingFrameIndexes: missing }, { status: 409 });
    }
    for (let i = 0; i < cutFrames.frames.length; i++) {
      const f = cutFrames.frames[i]!;
      let buffer = cached[i];
      if (!buffer) {
        try {
          buffer = (await ensureCutFramePrint(plan, lines, f.frameIndex)).bytes;
        } catch (error) {
          // A frame's sticker file is missing: name it instead of a bare 500.
          const known = layoutRouteErrorBody(error);
          if (known) return NextResponse.json(known.body, { status: known.status });
          throw error;
        }
      }
      if (!buffer) buffer = await readCachedCutFramePrint(plan, lines, f.frameIndex);
      if (!buffer) return NextResponse.json({ error: "cut_frames_not_ready" }, { status: 409 });
      frameAssets.set(f.tileId, { fileName: `${cutFrameNumberLabel(plan, f.frameIndex)}-PRINT.pdf`, buffer });
    }
  }

  let fillerAssets: LayoutFillerAssets | null = null;
  if (fillers) {
    const clientTileIds = new Set(uniqueTileIds);
    if (fillers.some((f) => clientTileIds.has(f.tileId))) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    try {
      fillerAssets = await loadLayoutFillers(prisma, {
        materialLabel,
        page: { widthCm: printableWidthCm, heightCm: totalAlongCm },
        placements,
        fillers,
      });
    } catch (error) {
      const known = lfFillerLayoutErrorBody(error);
      if (known) return NextResponse.json(known.body, { status: known.status });
      throw error;
    }
  }

  // Canvas ("Panza din bumbac") has a wrap margin on every side, already in the
  // placement footprint: mirrored or white as the order line says (read here,
  // never taken from the client). Other materials have none.
  const canvasMargins = canvasEdgeTileMargins(
    placements.map((p) => p.tileId),
    resolveGalleryWrapCm(materialLabel),
    (tileId) => fileCanvasEdge(fileMap.get(tileToFileId.get(tileId) ?? "")),
  );

  try {
    const pdfBytes = await buildRollLayoutPdfBuffer({
      printableWidthCm,
      totalAlongCm,
      placements,
      ...canvasMargins,
      getAsset: async (tileId) => {
        const frame = frameAssets.get(tileId);
        if (frame) return { tileId, fileName: frame.fileName, buffer: frame.buffer };
        if (fillerAssets?.has(tileId)) return { tileId, ...(await fillerAssets.load(tileId)) };
        const fileId = tileToFileId.get(tileId);
        if (!fileId) {
          throw new Error(`No file mapped for tile ${tileId}`);
        }
        const file = fileMap.get(fileId);
        if (!file) {
          throw new Error(`File not found: ${fileId}`);
        }
        let buffer = bufferByFileId.get(fileId);
        if (!buffer) {
          const loaded = await readOrderFileBuffer(file.fileUrl).catch((err: unknown) => {
            console.error("[layout-pdf] file read failed", {
              orderNumber: file.orderLine.order?.orderNumber ?? null,
              fileName: file.fileName,
              error: err,
            });
            return null;
          });
          if (!loaded || loaded.byteLength === 0) {
            throw new LayoutFileLoadError(file.fileName, file.orderLine.order?.orderNumber ?? null);
          }
          buffer = loaded;
          bufferByFileId.set(fileId, buffer);
        }
        return { tileId, fileName: file.fileName, buffer };
      },
      releaseAssets: () => {
        bufferByFileId.clear();
        frameAssets.clear();
        fillerAssets?.release();
      },
    });

    const fileName = buildRollLayoutPdfFileName(materialLabel, orderNumbers ?? [], new Date(), part);

    // Vercel caps function response bodies (~4.5 MB); wide-format PDFs are much larger.
    const stored = await storeRollLayoutPdf(pdfBytes, fileName);
    return NextResponse.json(stored);
  } catch (error) {
    const known = layoutRouteErrorBody(error) ?? lfFillerLayoutErrorBody(error);
    if (known) return NextResponse.json(known.body, { status: known.status });
    console.error("POST /api/workshop-board/layout-pdf:", error);
    const message =
      error instanceof Error ? error.message : "Failed to build layout PDF";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

async function postSheetLayout(body: unknown) {
  const parsed = sheetBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const { materialLabel, orderNumbers, sheets, tiles } = parsed.data;

  const placements = sheets.flat();
  const placementIds = new Set(placements.map((p) => p.tileId));
  for (const tileId of new Set(tiles.map((t) => t.tileId))) {
    if (!placementIds.has(tileId)) {
      return NextResponse.json({ error: `Tile ${tileId} has no placement` }, { status: 400 });
    }
  }

  const fileIds = [...new Set(tiles.map((t) => t.fileId))];
  const files = await prisma.file.findMany({
    where: { id: { in: fileIds } },
    select: {
      id: true,
      fileName: true,
      fileUrl: true,
      orderLine: {
        select: { productionStatus: true, largeFormatLineData: true, largeFormatMaterialId: true, order: { select: { orderNumber: true } } },
      },
    },
  });
  if (files.length !== fileIds.length) {
    return NextResponse.json({ error: "file_not_found" }, { status: 404 });
  }
  // One sheet material per layout; roll materials keep their roll layout.
  const materialIds = new Set(files.map((f) => f.orderLine.largeFormatMaterialId ?? ""));
  const specs = await loadLfSheetSpecs(prisma, materialIds);
  if (files.some((f) => !f.orderLine.largeFormatMaterialId || !specs.has(f.orderLine.largeFormatMaterialId))) {
    return NextResponse.json({ error: "material_is_roll" }, { status: 409 });
  }
  const sizes = new Set([...specs.values()].map((sp) => `${sp.sheetWidthCm}x${sp.sheetHeightCm}`));
  if (sizes.size !== 1) {
    return NextResponse.json({ error: "mixed_sheet_sizes" }, { status: 409 });
  }
  if (files.some((f) => f.orderLine.productionStatus === "NEEDS_LAYOUT")) {
    return NextResponse.json({ error: "line_needs_layout" }, { status: 409 });
  }
  const spec = [...specs.values()][0]!;
  const EPS = 1e-3;
  if (
    placements.some(
      (p) => p.xCm + p.widthCm > spec.sheetWidthCm + EPS || p.yCm + p.heightCm > spec.sheetHeightCm + EPS,
    )
  ) {
    return NextResponse.json({ error: "placement_outside_sheet" }, { status: 400 });
  }

  const fileMap = new Map(files.map((f) => [f.id, f]));
  const tileToFileId = new Map(tiles.map((t) => [t.tileId, t.fileId]));
  const bufferByFileId = new Map<string, Buffer>();
  const canvasMargins = canvasEdgeTileMargins(
    placements.map((p) => p.tileId),
    resolveGalleryWrapCm(materialLabel),
    (tileId) => fileCanvasEdge(fileMap.get(tileToFileId.get(tileId) ?? "")),
  );

  try {
    const pdfBytes = await buildSheetLayoutPdfBuffer({
      sheetWidthCm: spec.sheetWidthCm,
      sheetHeightCm: spec.sheetHeightCm,
      sheets,
      ...canvasMargins,
      getAsset: async (tileId) => {
        const fileId = tileToFileId.get(tileId);
        if (!fileId) throw new Error(`No file mapped for tile ${tileId}`);
        const file = fileMap.get(fileId);
        if (!file) throw new Error(`File not found: ${fileId}`);
        let buffer = bufferByFileId.get(fileId);
        if (!buffer) {
          const loaded = await readOrderFileBuffer(file.fileUrl).catch((err: unknown) => {
            console.error("[layout-pdf] file read failed", {
              orderNumber: file.orderLine.order?.orderNumber ?? null,
              fileName: file.fileName,
              error: err,
            });
            return null;
          });
          if (!loaded || loaded.byteLength === 0) {
            throw new LayoutFileLoadError(file.fileName, file.orderLine.order?.orderNumber ?? null);
          }
          buffer = loaded;
          bufferByFileId.set(fileId, buffer);
        }
        return { tileId, fileName: file.fileName, buffer };
      },
      releaseAssets: () => bufferByFileId.clear(),
    });
    const fileName = buildRollLayoutPdfFileName(materialLabel, orderNumbers ?? []);
    const stored = await storeRollLayoutPdf(pdfBytes, fileName);
    return NextResponse.json(stored);
  } catch (error) {
    const known = layoutRouteErrorBody(error);
    if (known) return NextResponse.json(known.body, { status: known.status });
    console.error("POST /api/workshop-board/layout-pdf (sheet):", error);
    const message = error instanceof Error ? error.message : "Failed to build layout PDF";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
