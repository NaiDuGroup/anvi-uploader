import { describe, expect, it } from "vitest";
import { lineStatusForOrderStatus } from "@/lib/orderLineProductionStatus";
import type { ProductType } from "@/lib/validations";
import { buildStickerSheetLineData, type StickerSheetFormat } from "@/lib/stickerSheet/stickerSheet";
import { groupLines, type RawOrder } from "./groupLines";
import { sheetLinePrintedSheets, summarizeBoard, summarizeSection } from "./sectionSummary";
import type {
  BoardSectionKey,
  LineFacts,
  WorkshopBoardAggregate,
  WorkshopBoardLine,
  WorkshopBoardSection,
} from "./types";

function line(
  productType: ProductType,
  status: string,
  facts: LineFacts,
  lineStatus: string = lineStatusForOrderStatus(status),
): WorkshopBoardLine {
  return {
    uid: `o::${status}`,
    orderId: "o",
    orderLineId: "l",
    orderNumber: 1,
    lineIndex: 1,
    totalLines: 1,
    phone: "079999999",
    clientName: null,
    status,
    lineStatus,
    isPrio: false,
    unreadCommentCount: 0,
    commentCount: 0,
    createdAt: "2026-10-22T12:00:00Z",
    productType,
    facts,
    files: [],
    notes: null,
    createdByName: null,
    sentToWorkshopByName: null,
  };
}

function section(
  productType: ProductType,
  lines: WorkshopBoardLine[],
  totals: Partial<WorkshopBoardAggregate> = {},
  key: BoardSectionKey = productType,
): WorkshopBoardSection {
  const aggregate: WorkshopBoardAggregate = {
    lineCount: lines.length,
    orderCount: lines.length,
    totalQty: 0,
    ...totals,
  };
  return {
    key,
    productType,
    groups: [{ key: "g", label: "g", aggregate, lines, meta: {} }],
    totals: aggregate,
  };
}

const flyerFacts = (sheetsUsed: number): LineFacts => ({
  kind: "sheet_product",
  data: {
    paperName: "Coated 300",
    sheetWidthCm: 32,
    sheetHeightCm: 45,
    cardWidthCm: 15.4,
    cardHeightCm: 7.4,
    cardTrimWidthCm: 15,
    cardTrimHeightCm: 7,
    quantity: 100,
    cardsPerSheet: 10,
    sheetsUsed,
    sides: "two",
  },
});

/** A sticker sheet line: `sheetsUsed` and `printSheets` are sheets of `format` (A4+: halves). */
const stickerFacts = (format: StickerSheetFormat, printSheets: number, sheetsUsed = printSheets): LineFacts => ({
  kind: "sheet_product",
  data: {
    paperName: "Самоклейка",
    sheetWidthCm: 32,
    sheetHeightCm: 45,
    cardWidthCm: 20,
    cardHeightCm: 8,
    cardTrimWidthCm: 20,
    cardTrimHeightCm: 8,
    quantity: 12,
    cardsPerSheet: 2,
    sheetsUsed,
    sides: "one",
    sticker: {
      shape: "contour",
      format,
      cut: true,
      sheetWidthCm: 29.7,
      sheetHeightCm: 42,
      marginMm: 12,
      columns: 1,
      rows: 2,
      slotWidthCm: 20,
      slotHeightCm: 8,
      gapCm: 0.3,
      marginXCm: 1.2,
      marginYCm: 1.2,
      summaryRu: `${format} · по контуру · 20×8 см · с резкой`,
      printPerSheet: 2,
      printSheets,
      perSheetChanged: false,
    },
  },
});

const paperFacts: LineFacts = { kind: "paper", data: { paperType: "A4", label: "A4", color: "bw", quantity: 5 } };

describe("summarizeSection", () => {
  it("splits lines by status", () => {
    const summary = summarizeSection(
      section("paper_print", [
        line("paper_print", "SENT_TO_WORKSHOP", paperFacts),
        line("paper_print", "SENT_TO_WORKSHOP", paperFacts),
        line("paper_print", "WORKSHOP_READY", paperFacts),
      ], { totalQty: 15 }),
    );
    expect(summary.lineCount).toBe(3);
    expect(summary.byStatus).toEqual({ SENT_TO_WORKSHOP: 2, WORKSHOP_READY: 1 });
    expect(summary.volume).toEqual({ unit: "pieces", value: 15 });
  });

  it("counts each line under its OWN status, not its order's", () => {
    // Order 9452 is WORKSHOP_PRINTING because its banner prints; its mug waits, its notebook is done.
    const summary = summarizeSection(
      section("paper_print", [
        line("paper_print", "WORKSHOP_PRINTING", paperFacts, "WAITING"),
        line("paper_print", "WORKSHOP_PRINTING", paperFacts, "PRINTING"),
        line("paper_print", "WORKSHOP_PRINTING", paperFacts, "DONE"),
        line("paper_print", "SENT_TO_WORKSHOP", paperFacts, "NEEDS_LAYOUT"),
        // Past the workshop the order status counts.
        line("paper_print", "DELIVERED", paperFacts, "DONE"),
      ]),
    );
    expect(summary.byStatus).toEqual({
      SENT_TO_WORKSHOP: 2,
      WORKSHOP_PRINTING: 1,
      WORKSHOP_READY: 1,
      DELIVERED: 1,
    });
  });

  it("measures flyers and business cards in printed sheets", () => {
    const summary = summarizeSection(
      section("flyer", [
        line("flyer", "SENT_TO_WORKSHOP", flyerFacts(10)),
        line("flyer", "WORKSHOP_PRINTING", flyerFacts(4)),
      ]),
    );
    expect(summary.volume).toEqual({ unit: "sheets", value: 14 });
  });

  it("counts A4+ sticker halves as the A3+ sheets they are printed on (2 halves = 1 sheet)", () => {
    const summary = summarizeSection(section("sticker_sheet", [line("sticker_sheet", "SENT_TO_WORKSHOP", stickerFacts("A4+", 6))]));
    expect(summary.volume).toEqual({ unit: "sheets", value: 3 });
  });

  it("rounds an odd number of A4+ halves up to whole A3+ sheets", () => {
    expect(sheetLinePrintedSheets((stickerFacts("A4+", 5) as Extract<LineFacts, { kind: "sheet_product" }>).data)).toBe(3);
    const summary = summarizeSection(section("sticker_sheet", [line("sticker_sheet", "SENT_TO_WORKSHOP", stickerFacts("A4+", 5))]));
    expect(summary.volume).toEqual({ unit: "sheets", value: 3 });
  });

  it("counts A3+ sticker sheets as they are", () => {
    const summary = summarizeSection(
      section("sticker_sheet", [
        line("sticker_sheet", "SENT_TO_WORKSHOP", stickerFacts("A3+", 3)),
        line("sticker_sheet", "WORKSHOP_PRINTING", stickerFacts("A3+", 4)),
      ]),
    );
    expect(summary.volume).toEqual({ unit: "sheets", value: 7 });
  });

  it("counts the sheets the line card shows (`printSheets`), not the stored ones", () => {
    // An old line re-laid on the A3 page now prints more sheets than it stored.
    const summary = summarizeSection(section("sticker_sheet", [line("sticker_sheet", "SENT_TO_WORKSHOP", stickerFacts("A3+", 5, 4))]));
    expect(summary.volume).toEqual({ unit: "sheets", value: 5 });
  });

  it("adds A4+ and A3+ sticker lines up in A3+ sheets (prod #12231 + #12223: 16, not 22)", () => {
    const summary = summarizeSection(
      section("sticker_sheet", [
        // #12231: two A4+ lines, 6 halves each = 3 A3+ sheets each.
        line("sticker_sheet", "SENT_TO_WORKSHOP", stickerFacts("A4+", 6)),
        line("sticker_sheet", "SENT_TO_WORKSHOP", stickerFacts("A4+", 6)),
        // #12223: three A3+ «Пакет файлов» lines.
        line("sticker_sheet", "WORKSHOP_PRINTING", stickerFacts("A3+", 3)),
        line("sticker_sheet", "WORKSHOP_PRINTING", stickerFacts("A3+", 4)),
        line("sticker_sheet", "WORKSHOP_PRINTING", stickerFacts("A3+", 3)),
      ]),
    );
    expect(summary.lineCount).toBe(5);
    expect(summary.volume).toEqual({ unit: "sheets", value: 16 });
  });

  it("counts a stored A4+ sticker line (12 pcs 20×8 cm, 2 per half) as 3 A3+ sheets, as its card says", () => {
    const built = buildStickerSheetLineData({
      paperSnapshot: { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never,
      avgPaperCostPerSheet: null,
      shape: "rect",
      widthMm: 200,
      heightMm: 80,
      cut: true,
      format: "A4+",
      quantityMode: "pieces",
      quantity: 12,
      customerType: "retail",
    });
    if (!built.ok) throw new Error(built.code);
    expect(built.data.sheetsUsed).toBe(6);
    const order: RawOrder = {
      id: "o-12231",
      orderNumber: 12231,
      phone: "+37300000000",
      clientName: null,
      status: "SENT_TO_WORKSHOP",
      isPrio: false,
      unreadCommentCount: 0,
      commentCount: 0,
      createdAt: "2026-12-23T10:00:00.000Z",
      notes: null,
      orderLines: [
        {
          id: "st",
          productType: "sticker_sheet",
          sortOrder: 0,
          mugProductSnapshot: null,
          notebookProductSnapshot: null,
          penProductSnapshot: null,
          largeFormatLineData: null,
          businessCardLineData: built.data,
          files: [],
        },
      ],
      files: [],
      productType: "sticker_sheet",
      createdByName: null,
      sentToWorkshopByName: null,
    };
    const sticker = groupLines([order]).find((s) => s.key === "sticker_sheet")!;
    const facts = sticker.groups[0]!.lines[0]!.facts;
    expect(facts.kind === "sheet_product" ? facts.data.sticker?.printSheets : null).toBe(6);
    expect(summarizeSection(sticker).volume).toEqual({ unit: "sheets", value: 3 });
  });

  it("measures wide-format print in linear meters", () => {
    const summary = summarizeSection(section("large_format_print", [], { totalLinearMeters: 3.16 }));
    expect(summary.volume).toEqual({ unit: "linear_meters", value: 3.16 });
  });

  it("keys UV-DTF stickers apart from UV print and measures them in linear meters of film", () => {
    const summary = summarizeSection(section("uv_print", [], { totalQty: 40, totalLinearMeters: 1.2 }, "uv_dtf"));
    expect(summary.key).toBe("uv_dtf");
    expect(summary.volume).toEqual({ unit: "linear_meters", value: 1.2 });
    const direct = summarizeSection(section("uv_print", [], { totalQty: 6 }));
    expect(direct.key).toBe("uv_print");
    expect(direct.volume).toEqual({ unit: "pieces", value: 6 });
  });
});

describe("summarizeBoard", () => {
  it("adds up lines and statuses across types", () => {
    const totals = summarizeBoard([
      summarizeSection(section("paper_print", [line("paper_print", "SENT_TO_WORKSHOP", paperFacts)])),
      summarizeSection(
        section("flyer", [
          line("flyer", "SENT_TO_WORKSHOP", flyerFacts(1)),
          line("flyer", "WORKSHOP_READY", flyerFacts(1)),
        ]),
      ),
    ]);
    expect(totals).toEqual({ lineCount: 3, byStatus: { SENT_TO_WORKSHOP: 2, WORKSHOP_READY: 1 } });
  });
});
