import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { storeLayoutFile } from "@/lib/largeFormat/storeRollLayoutPdf";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import { buildSheetPdf, type SheetPdfPage } from "@/lib/businessCard/businessCardSheetPdf";
import { BUSINESS_CARD_ARTWORK_NOT_RASTER } from "@/lib/businessCard/businessCardSheetPng";
import { SHEET_ARTWORK_PDF_UNREADABLE } from "@/lib/sheetProduct/pdfArtworkToPng";
import { effectiveSheetLine } from "@/lib/sheetProduct/workshopSheet";
import { sheetPaperDisplayName } from "@/lib/sheetProduct/sheetProductConfig";
import {
  SheetPrintError,
  lineNumbersByOrder,
  renderSheetLineRasters,
  sheetLineArtwork,
  sheetLineGeometry,
  sheetLineGsm,
  sheetLinePdfPages,
  type SheetLineGeometry,
  type SheetPrintLine,
} from "@/lib/sheetProduct/lineSheetPrint";
import {
  parsePaperGangFileKey,
  planPaperGangFiles,
  sortGangLines,
  type PaperGangLineInfo,
} from "@/lib/postcard/postcardGang";

export const runtime = "nodejs";
/** Every picked line rasterised at 300 DPI, one after another. */
export const maxDuration = 300;

/** A paper card rarely holds more; caps the work (and memory) of one request. */
const PAPER_GANG_MAX_LINES = 60;

const bodySchema = z.object({
  orderLineIds: z.array(z.string().uuid()).min(1).max(PAPER_GANG_MAX_LINES),
  /** «plan» = the files and their sheets (cheap, no rasters); «pdf» = build the file `fileKey`. */
  mode: z.enum(["plan", "pdf"]),
  fileKey: z.string().max(10).optional(),
});

interface LineProblem {
  orderLineId: string;
  code: string;
  message: string;
}

/**
 * «Общий макет» of a postcard paper card: the picked lines of ONE paper as
 * Ricoh print files, one per (sheet format, sides) — see `postcardGang.ts`.
 * Every line keeps whole sheets of its own and prints all of them (pages
 * physically repeated, each line's raster embedded once). Purcell lines come
 * with their marks (their CUT stays per line). Lines that cannot be printed
 * (no file, «Нужен макет», not a postcard, a «Пакет файлов», another paper) are listed as
 * problems and left out. Workshop and super admin only.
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
  const { mode, fileKey } = parsed.data;
  const ids = [...new Set(parsed.data.orderLineIds)];

  const rows = await prisma.orderLine.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      orderId: true,
      productType: true,
      productionStatus: true,
      businessCardLineData: true,
      workshopCut: true,
      workshopSheet: true,
      order: { select: { orderNumber: true } },
      files: { select: { id: true, fileName: true, fileUrl: true, paperType: true } },
    },
  });
  const siblings = await prisma.orderLine.findMany({
    where: { orderId: { in: [...new Set(rows.map((r) => r.orderId))] } },
    select: { id: true, orderId: true, sortOrder: true },
  });
  const lineNumbers = lineNumbersByOrder(siblings);

  const problems: LineProblem[] = [];
  const ok: Array<{ line: SheetPrintLine; geometry: SheetLineGeometry; info: PaperGangLineInfo; paperName: string }> = [];
  for (const id of ids) {
    const row = rows.find((r) => r.id === id);
    if (!row || row.productType !== "postcard") {
      problems.push({ orderLineId: id, code: "not_postcard", message: "Не открытка — в общий макет не входит" });
      continue;
    }
    if (row.productionStatus === "NEEDS_LAYOUT") {
      problems.push({ orderLineId: id, code: "line_needs_layout", message: "Ждёт новый макет — сначала замените файл" });
      continue;
    }
    const stored = parseBusinessCardLineData(row.businessCardLineData);
    // On the sheet the workshop chose: files never mix A4+ and A3+.
    const data = stored && effectiveSheetLine(row.productType, stored, row.workshopSheet);
    if (!data?.postcard) {
      problems.push({ orderLineId: id, code: "line_data_missing", message: "Нет данных открытки — откройте заказ и сохраните позицию заново" });
      continue;
    }
    if (data.postcard.pack) {
      problems.push({ orderLineId: id, code: "postcard_pack", message: "Пакет карточек печатается своим файлом — скачайте макет в его карточке" });
      continue;
    }
    const line: SheetPrintLine = {
      id: row.id,
      productType: "postcard",
      orderNumber: row.order.orderNumber,
      lineNumber: lineNumbers.get(row.id) ?? 1,
      data,
      files: row.files,
      workshopCut: row.workshopCut,
    };
    try {
      sheetLineArtwork(line);
      const geometry = sheetLineGeometry(line);
      ok.push({
        line,
        geometry,
        paperName: sheetPaperDisplayName(data.paperSnapshot),
        info: {
          orderLineId: row.id,
          orderNumber: line.orderNumber,
          lineNumber: line.lineNumber,
          format: geometry.format ?? data.postcard.format,
          sides: geometry.sides,
          sheets: geometry.sheets,
          purcell: geometry.cut != null,
        },
      });
    } catch (e) {
      if (e instanceof SheetPrintError) {
        problems.push({ orderLineId: id, code: e.code, message: e.messageRu });
        continue;
      }
      throw e;
    }
  }

  // One paper per file: the board card is one paper, a stray id must not change the stock printed on.
  const papers = [...new Set(ok.map((o) => o.paperName))];
  if (papers.length > 1) {
    return NextResponse.json(
      { error: "mixed_papers", message: `Выбраны разные бумаги (${papers.join(", ")}) — общий макет только для одной бумаги` },
      { status: 422 },
    );
  }
  const gsm = ok[0] ? sheetLineGsm(ok[0].line.data) : null;
  const files = planPaperGangFiles(
    ok.map((o) => o.info),
    gsm,
  );

  if (mode === "plan") {
    return NextResponse.json({
      paperName: papers[0] ?? null,
      files,
      problems,
      lines: ok.map((o) => ({
        ...o.info,
        perSheet: o.geometry.layout.cardsPerSheet,
        perSheetChanged: o.geometry.perSheetChanged,
        orderSheets: o.line.data.sheetsUsed,
      })),
    });
  }

  const key = fileKey ? parsePaperGangFileKey(fileKey) : null;
  const file = key ? files.find((f) => f.format === key.format && f.sides === key.sides) : undefined;
  if (!file) return NextResponse.json({ error: "file_not_found", message: "Такого файла в выборе нет — обновите список" }, { status: 404 });

  try {
    const picked = sortGangLines(ok.filter((o) => file.orderLineIds.includes(o.line.id)).map((o) => ({ ...o, ...o.info })));
    const rasters: Buffer[] = [];
    const pages: SheetPdfPage[] = [];
    let slugsSkipped = 0;
    // One line at a time: its rasters are built, then only their compressed bytes are kept.
    for (const o of picked) {
      const imageBase = rasters.length;
      rasters.push(...(await renderSheetLineRasters(o.line, o.geometry)));
      const built = sheetLinePdfPages({ line: o.line, geometry: o.geometry, imageBase });
      pages.push(...built.pages);
      slugsSkipped += built.slugsSkipped;
    }
    const pdf = await buildSheetPdf(rasters, pages, {
      title: file.fileName.replace(/\.pdf$/, ""),
      landscape: true,
    });
    const stored = await storeLayoutFile(pdf, file.fileName, "application/pdf");
    return NextResponse.json({
      ...stored,
      key: file.key,
      orderLineIds: file.orderLineIds,
      sheets: file.sheets,
      pages: pages.length,
      slugsSkipped,
    });
  } catch (error) {
    if (error instanceof SheetPrintError) {
      return NextResponse.json({ error: error.code, message: error.messageRu }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "Failed to build layout";
    if (message === BUSINESS_CARD_ARTWORK_NOT_RASTER || message === SHEET_ARTWORK_PDF_UNREADABLE) {
      return NextResponse.json(
        { error: message, message: "Файл макета не картинка и не читаемый PDF — замените файл" },
        { status: 409 },
      );
    }
    console.error("POST /api/workshop-board/paper-gang-layout:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
