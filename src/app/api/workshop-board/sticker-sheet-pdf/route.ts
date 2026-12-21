import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { businessCardFaces } from "@/lib/businessCard/businessCardConstants";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import { readOrderFileBuffer } from "@/lib/largeFormat/readOrderFileBuffer";
import { storeLayoutFile } from "@/lib/largeFormat/storeRollLayoutPdf";
import { CutArtworkUnsupportedError } from "@/lib/cutContour/artwork";
import { cutFilePreview } from "@/lib/cutContour/previewServer";
import { StickerSheetPdfError, buildStickerSheetPdf, stickerTraceRequest } from "@/lib/stickerSheet/stickerSheetCutPdf";
import { stickerPooledFileOrder } from "@/lib/stickerSheet/stickerSheetFiles";
import { stickerPackDesignsOfLine } from "@/lib/stickerSheet/stickerSheet";
import { mapLimit } from "@/lib/largeFormat/cutFramePrintServer";

export const runtime = "nodejs";
/** Artwork at 300 ppi (+ its trace): one design on N identical pages, or a «Пакет файлов» pooled over N pages. */
export const maxDuration = 300;

const bodySchema = z.object({
  orderLineId: z.string().min(1),
  /**
   * «print» = Ricoh sheets (one page per sheet); «cut» = CameraCut file (one
   * page, all sheets alike); «preview» = artwork thumbnail + traced cut line
   * of the sticker for the board card (JSON, cached).
   */
  kind: z.enum(["print", "cut", "preview"]),
});

/**
 * «Наклейки на листе»: PRINT / CUT pdf of one sticker line for the Ricoh and
 * the Purcell (CameraCut), built from the stored line and its artwork.
 * Workshop and super admin only, like the Oracal cut frames.
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "workshop" && user.role !== "superadmin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { orderLineId, kind } = parsed.data;

  const line = await prisma.orderLine.findUnique({
    where: { id: orderLineId },
    select: {
      id: true,
      orderId: true,
      sortOrder: true,
      productType: true,
      productionStatus: true,
      businessCardLineData: true,
      order: { select: { orderNumber: true } },
      files: { select: { id: true, fileName: true, fileUrl: true, paperType: true, copies: true, stickerWidthMm: true, stickerHeightMm: true } },
    },
  });
  if (!line || line.productType !== "sticker_sheet") return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (line.productionStatus === "NEEDS_LAYOUT" && kind !== "preview") {
    return NextResponse.json({ error: "line_needs_layout", message: "Позиция ждёт новый макет — сначала замените файл" }, { status: 409 });
  }
  const data = parseBusinessCardLineData(line.businessCardLineData);
  if (!data?.stickerSheet) {
    return NextResponse.json(
      { error: "sticker_line_data_missing", message: "У позиции нет данных наклеек — откройте заказ и сохраните позицию заново" },
      { status: 409 },
    );
  }
  const st = data.stickerSheet;
  // «Пакет файлов»: every file is a design with its own copies, in name order (as picked).
  const pooled = st.pooled === true;
  const lineFiles = pooled ? stickerPooledFileOrder(line.files) : [];
  const file = pooled ? lineFiles[0] : businessCardFaces(line.files).front;
  if (!file) {
    return NextResponse.json({ error: "sticker_no_artwork", message: "У позиции нет файла макета — загрузите файл" }, { status: 409 });
  }

  if (kind === "preview") {
    const size = { widthMm: st.widthMm, heightMm: st.heightMm };
    const trace = stickerTraceRequest(st);
    if (!pooled) return NextResponse.json(await cutFilePreview(file, size, trace));
    // Mixed sizes: each design traced at its own size.
    const own = new Map(st.mixedSizes ? stickerPackDesignsOfLine(st, lineFiles).map((d) => [d.id, { widthMm: d.widthMm, heightMm: d.heightMm }] as const) : []);
    const previews = await mapLimit(lineFiles, 4, (f) => {
      const fs = own.get(f.id);
      return fs ? cutFilePreview(f, fs, stickerTraceRequest({ ...st, ...fs })) : cutFilePreview(f, size, trace);
    });
    return NextResponse.json({
      ...previews[0]!,
      files: previews.map((p, i) => ({ ...p, copies: lineFiles[i]!.copies })),
    });
  }

  // One artwork per (non-pooled) sticker line: with several files the PDFs would silently use only one of them.
  if (!pooled && line.files.length > 1) {
    const n = line.files.length;
    const word = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "файла" : "файлов";
    return NextResponse.json(
      {
        error: "sticker_multiple_files",
        message: `На позиции ${n} ${word}: наклейки печатаются из одного файла — разделите на отдельные строки или удалите лишний`,
      },
      { status: 422 },
    );
  }

  // 1-based position of the line in its order («#11669.2»).
  const siblings = await prisma.orderLine.findMany({
    where: { orderId: line.orderId },
    select: { id: true },
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
  });
  const lineNumber = Math.max(1, siblings.findIndex((s) => s.id === line.id) + 1);
  const orderNumber = line.order.orderNumber;

  const wanted = pooled ? lineFiles : [file];
  const buffers = await mapLimit(wanted, 6, async (f) => ({ f, buffer: await readOrderFileBuffer(f.fileUrl).catch(() => null) }));
  const missing = buffers.find((b) => !b.buffer || b.buffer.byteLength === 0);
  if (missing) {
    return NextResponse.json(
      { error: "file_load_failed", message: `Не удалось загрузить файл «${missing.f.fileName}» заказа №${orderNumber} — перезагрузите файл` },
      { status: 422 },
    );
  }

  try {
    const built = await buildStickerSheetPdf({
      data,
      orderNumber,
      lineNumber,
      orderLineId: line.id,
      files: buffers.map(({ f, buffer }) => ({
        id: f.id,
        fileName: f.fileName,
        buffer: buffer!,
        copies: f.copies,
        stickerWidthMm: f.stickerWidthMm,
        stickerHeightMm: f.stickerHeightMm,
      })),
      kind,
    });
    const stored = await storeLayoutFile(built.bytes, built.fileName, "application/pdf");
    return NextResponse.json({
      ...stored,
      sheets: built.sheets,
      pages: built.pages,
      perSheet: built.perSheet,
      perSheetChanged: built.perSheetChanged,
      tracedFallback: built.tracedFallback,
      thinPartsWidened: built.thinPartsWidened,
      backgroundRemoved: built.backgroundRemoved,
      aspectMismatch: built.aspectMismatch,
      pageWidthMm: built.pageWidthMm,
      pageHeightMm: built.pageHeightMm,
    });
  } catch (error) {
    if (error instanceof StickerSheetPdfError) {
      return NextResponse.json({ error: error.code, message: error.messageRu }, { status: 422 });
    }
    if (error instanceof CutArtworkUnsupportedError) {
      return NextResponse.json({ error: "file_unsupported", message: error.message, fileName: error.fileName }, { status: 422 });
    }
    console.error("POST /api/workshop-board/sticker-sheet-pdf:", error);
    const message = error instanceof Error ? error.message : "Failed to build sticker sheet PDF";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
