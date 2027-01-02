import { describe, it, expect } from "vitest";
import { boardSectionKey, boardSubcategoryKey, groupLines, lineHistorySummary } from "./groupLines";
import type { LineFacts } from "./types";
import { lineLayoutBorderCm } from "@/lib/largeFormat/layoutTiles";
import { computeLfFinishing, type LfFinishingInput } from "@/lib/largeFormat/lfFinishing";
import { buildPostcardLineData, POSTCARD_DEFAULTS } from "@/lib/postcard/postcard";
import { buildStickerSheetLineData } from "@/lib/stickerSheet/stickerSheet";
import type { RawOrder, RawOrderLine } from "./groupLines";
import * as uvModules from "@/lib/uv/buildUvLineData";
import { CATALOG, PEN } from "@/lib/uv/uvTestFixtures";
import { subcategorySection } from "./types";
import { flattenMugSectionTiles, freshMugTiles } from "./mugBatchFromSection";
import { flattenNotebookSectionTiles } from "./notebookBatchFromSection";
import { buildSublimationLineData } from "@/lib/sublimation/buildSublimationLineData";
import { COSTS as SUBL_COSTS, KEYCHAIN, PILLOW, SETTINGS as SUBL_SETTINGS } from "@/lib/sublimation/sublimationTestFixtures";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const lfLineData = (
  materialName: string,
  widthCm: number,
  heightCm: number,
  qty: number,
  lm: number,
  widths: { rollWidthMeters: string; printableWidthMeters: string } = {
    rollWidthMeters: "1.27",
    printableWidthMeters: "1.20",
  },
) => ({
  materialSnapshot: {
    name: materialName,
    rollWidthMeters: widths.rollWidthMeters,
    printableWidthMeters: widths.printableWidthMeters,
  },
  printWidthCm: widthCm,
  printHeightCm: heightCm,
  quantity: qty,
  calculatedLinearMeters: lm,
  customerType: "retail",
  materialCost: 100,
  materialSellPrice: 200,
  printSellPrice: 100,
  totalSellPrice: 300,
  estimatedProfit: 100,
});

const mugSnap = (sku: string) => ({
  id: "12345678-1234-4234-8234-123456789012",
  sku,
  nameRo: "Cană albă",
  nameRu: "Белая кружка",
  nameEn: "White mug",
  imageUrl: null,
  bodyColorHex: "#ffffff",
  handleColorHex: "#ffffff",
  innerColorHex: null,
});

const notebookSnap = (sku: string) => ({
  id: "12345678-1234-4234-8234-123456789013",
  sku,
  nameRo: "Caiet negru",
  nameRu: "Чёрный блокнот",
  nameEn: "Black notebook",
  imageUrl: null,
  coverColorHex: "#1f1f1f",
  strapColorHex: "#1f1f1f",
  bookmarkColorHex: "#c0392b",
  paperKind: "ruled",
});

const penSnap = (sku: string) => ({
  sku,
  nameRo: "Pix metalic",
  nameRu: "Металлическая ручка",
  nameEn: "Metal pen",
  bodyColorHex: "#1f1f1f",
  clipColorHex: "#c0c0c0",
  printWidthCm: 4,
  printHeightCm: 1.5,
  printDpi: 300,
  has3dPreview: false,
  sellPrice: 45,
  dealerPrice: 30,
});

const file = (
  id: string,
  orderLineId: string,
  copies: number,
  overrides: Partial<RawOrderLine["files"][number]> = {},
): RawOrderLine["files"][number] => ({
  id,
  fileName: `${id}.pdf`,
  fileUrl: `/${id}`,
  copies,
  color: "color",
  paperType: null,
  pageCount: null,
  orderLineId,
  ...overrides,
});

function makeLine(
  overrides: Partial<RawOrderLine> & Pick<RawOrderLine, "id" | "productType">,
): RawOrderLine {
  return {
    sortOrder: 0,
    mugProductSnapshot: null,
    notebookProductSnapshot: null,
    penProductSnapshot: null,
    largeFormatLineData: null,
    files: [],
    ...overrides,
  };
}

function makeOrder(overrides: Partial<RawOrder>): RawOrder {
  return {
    id: "order-1",
    orderNumber: 1,
    phone: "+37300000000",
    clientName: null,
    status: "SENT_TO_WORKSHOP",
    isPrio: false,
    unreadCommentCount: 0,
    commentCount: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    notes: null,
    orderLines: [],
    files: [],
    productType: "paper_print",
    createdByName: null,
    sentToWorkshopByName: null,
    ...overrides,
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("groupLines", () => {
  it("returns empty sections for empty input", () => {
    expect(groupLines([])).toEqual([]);
  });

  it("creates one LF section with one group for a single LF order line", () => {
    const banner = file("f1", "line-1", 2, {
      fileName: "banner.pdf",
      paperType: "large_format",
    });
    const order = makeOrder({
      id: "order-lf-1",
      orderNumber: 2806,
      productType: "large_format_print",
      orderLines: [
        makeLine({
          id: "line-1",
          productType: "large_format_print",
          largeFormatLineData: lfLineData("ORACAL MATT 1.27*50m", 100, 150, 2, 3.0),
          files: [banner],
        }),
      ],
      files: [banner],
    });

    const sections = groupLines([order]);
    expect(sections).toHaveLength(1);
    expect(sections[0].productType).toBe("large_format_print");
    expect(sections[0].groups).toHaveLength(1);

    const group = sections[0].groups[0];
    expect(group.label).toBe("ORACAL MATT 1.27*50m");
    expect(group.lines).toHaveLength(1);
    expect(group.aggregate.lineCount).toBe(1);
    expect(group.aggregate.orderCount).toBe(1);
    expect(group.aggregate.totalQty).toBe(2);
    expect(group.aggregate.totalLinearMeters).toBeCloseTo(3.0);
  });

  it("keeps «Резка по контуру» lines on the family card with the plain prints, with the cut facts", () => {
    const files = Array.from({ length: 1000 }, (_, i) => file(`c${i}`, "cut-1", 1, { fileName: `${i + 1}.png`, paperType: "large_format" }));
    const plainFile = file("p1", "plain-1", 1, { paperType: "large_format" });
    const order = makeOrder({
      id: "order-cut",
      orderNumber: 10898,
      productType: "large_format_print",
      orderLines: [
        makeLine({
          id: "cut-1",
          productType: "large_format_print",
          largeFormatLineData: {
            ...lfLineData("ORACAL MATT 1.27*50m", 10, 3.5, 1000, 5.18),
            contourCut: { enabled: true, shape: "rounded", radiusMm: 3, outline: false, frames: 14, contourMeters: 260, feeMdl: 1090 },
          },
          files,
        }),
        makeLine({
          id: "plain-1",
          productType: "large_format_print",
          largeFormatLineData: lfLineData("ORACAL MATT 1.62*50m", 100, 50, 1, 0.5),
          files: [plainFile],
        }),
      ],
      files: [...files, plainFile],
    });
    const groups = groupLines([order])[0]!.groups;
    expect(groups).toHaveLength(1);
    const cutGroup = groups[0]!;
    expect(cutGroup.meta.lfContourCut).toBe(true);
    expect(cutGroup.key).toBe("lf::ORACAL MATT");
    expect(cutGroup.label).toBe("ORACAL MATT");
    const cutLine = cutGroup.lines.find((l) => l.orderLineId === "cut-1")!;
    expect(cutLine.files).toHaveLength(1000);
    const f = cutLine.facts;
    expect(f.kind === "lf" && f.data.contourCut).toEqual({ shape: "rounded", radiusMm: 3, outline: false, frames: 14 });
    expect(f.kind === "lf" && f.data.extrasRu).toBe("резка по контуру (скругл. R3 мм, 14 рамок)");
  });

  it("a legacy snapshot «ORACAL GLOSS 1.05» joins the «ORACAL GLOSS 1.05*50m» card", () => {
    const f1 = file("g1", "old-1", 1, { paperType: "large_format" });
    const f2 = file("g2", "new-1", 1, { paperType: "large_format" });
    const order = makeOrder({
      id: "order-legacy",
      orderNumber: 9000,
      productType: "large_format_print",
      orderLines: [
        makeLine({ id: "old-1", productType: "large_format_print", largeFormatLineData: lfLineData("ORACAL GLOSS 1.05", 60, 90, 1, 1), files: [f1] }),
        makeLine({ id: "new-1", productType: "large_format_print", largeFormatLineData: lfLineData("ORACAL GLOSS 1.05*50m", 50, 50, 1, 0.5), files: [f2] }),
      ],
      files: [f1, f2],
    });
    const groups = groupLines([order])[0]!.groups;
    expect(groups.map((g) => g.key)).toEqual(["lf::ORACAL GLOSS"]);
  });

  it("puts a line priced as a roll on a material that is a sheet now on the sheet card (no roll widths)", () => {
    // Prod #10425: VATMAN 260G priced while it was a «roll» 61 m / printable 55 m.
    const f = file("f1", "line-1", 1, { paperType: "large_format" });
    const order = makeOrder({
      id: "order-vatman",
      orderNumber: 10425,
      productType: "large_format_print",
      orderLines: [
        makeLine({
          id: "line-1",
          productType: "large_format_print",
          largeFormatLineData: lfLineData("VATMAN 260G", 55, 70, 1, 0.56, {
            rollWidthMeters: "61",
            printableWidthMeters: "55",
          }),
          lfSheetSpec: { sheetWidthCm: 61, sheetHeightCm: 86, marginMm: 5 },
          files: [f],
        }),
      ],
      files: [f],
    });
    const group = groupLines([order])[0]!.groups[0]!;
    expect(group.meta.lfSheet).toBe(true);
    expect(group.meta.rollWidthMeters).toBeNull();
    expect(group.meta.printableWidthMeters).toBeNull();
    expect(group.aggregate.totalLinearMeters).toBeUndefined();
    expect(group.aggregate.totalSheetsLabel).toBe("1 лист A1");
    const facts = group.lines[0]!.facts;
    expect(facts.kind === "lf" && facts.data.sheets?.count).toBe(1);
    expect(facts.kind === "lf" && facts.data.printableWidthMeters).toBeNull();
  });

  it("sheet card counts lines pooled on shared sheets (55×70 + 3 × A3 → 2 листа, по строкам 3)", () => {
    const spec = { sheetWidthCm: 61, sheetHeightCm: 86, marginMm: 5 };
    const lfLine = (id: string, w: number, h: number, qty: number, extra: Record<string, unknown> = {}) => {
      const f = file(`f-${id}`, id, 1, { paperType: "large_format" });
      return { f, line: makeLine({ id, productType: "large_format_print", largeFormatLineData: { ...(lfLineData("VATMAN 260G", w, h, qty, 0) as object), ...extra }, lfSheetSpec: spec, files: [f] }) };
    };
    const a = lfLine("l-big", 55, 70, 1);
    const b = lfLine("l-a3x1", 29.7, 42, 1);
    const c = lfLine("l-a3x2", 29.7, 42, 2);
    const o1 = makeOrder({ id: "o1", orderNumber: 101, productType: "large_format_print", orderLines: [a.line, b.line], files: [a.f, b.f] });
    const o2 = makeOrder({ id: "o2", orderNumber: 102, productType: "large_format_print", orderLines: [c.line], files: [c.f] });
    expect(groupLines([o1, o2])[0]!.groups[0]!.aggregate.totalSheetsLabel).toBe("2 листа A1 (по строкам 3)");

    // After «Подтвердить печать» the confirmed lines count their pooled share.
    const pooled = (stockSheets: number) => ({ sheetPool: { stockSheets, poolSheets: 2, orderNumbers: [101, 102] } });
    const a2 = lfLine("l-big", 55, 70, 1, pooled(1));
    const b2 = lfLine("l-a3x1", 29.7, 42, 1, pooled(0));
    const c2 = lfLine("l-a3x2", 29.7, 42, 2, pooled(1));
    const p1 = makeOrder({ id: "o1", orderNumber: 101, productType: "large_format_print", orderLines: [a2.line, b2.line], files: [a2.f, b2.f] });
    const p2 = makeOrder({ id: "o2", orderNumber: 102, productType: "large_format_print", orderLines: [c2.line], files: [c2.f] });
    const group = groupLines([p1, p2])[0]!.groups[0]!;
    expect(group.aggregate.totalSheetsLabel).toBe("2 листа A1 (по строкам 3)");
    const facts = group.lines.find((l) => l.orderLineId === "l-a3x1")!.facts;
    expect(facts.kind === "lf" && facts.data.sheets?.pooled).toEqual({ stockSheets: 0, poolSheets: 2, orderNumbers: [101, 102] });
  });

  it("keeps a roll line on the roll card when its material is a roll", () => {
    const order = makeOrder({
      productType: "large_format_print",
      orderLines: [
        makeLine({
          id: "line-1",
          productType: "large_format_print",
          largeFormatLineData: lfLineData("ORACAL MATT 1.27*50m", 100, 150, 1, 1.5),
          lfSheetSpec: null,
        }),
      ],
    });
    const group = groupLines([order])[0]!.groups[0]!;
    expect(group.meta.lfSheet).toBeUndefined();
    expect(group.meta.printableWidthMeters).toBe("1.20");
  });

  it("groups two LF lines of the same material together and sums linear meters", () => {
    const mkOrder = (id: string, num: number, lm: number): RawOrder =>
      makeOrder({
        id,
        orderNumber: num,
        productType: "large_format_print",
        orderLines: [
          makeLine({
            id: `${id}-line`,
            productType: "large_format_print",
            largeFormatLineData: lfLineData("ORACAL MATT 1.27*50m", 100, 150, 1, lm),
          }),
        ],
      });

    const sections = groupLines([mkOrder("o1", 1, 1.5), mkOrder("o2", 2, 2.0)]);
    expect(sections).toHaveLength(1);

    const group = sections[0].groups[0];
    expect(group.lines).toHaveLength(2);
    expect(group.aggregate.orderCount).toBe(2);
    expect(group.aggregate.totalLinearMeters).toBeCloseTo(3.5);
  });

  it("keeps two LF lines of different materials in separate groups", () => {
    const mkOrder = (id: string, num: number, mat: string): RawOrder =>
      makeOrder({
        id,
        orderNumber: num,
        productType: "large_format_print",
        orderLines: [
          makeLine({
            id: `${id}-line`,
            productType: "large_format_print",
            largeFormatLineData: lfLineData(mat, 80, 100, 1, 1.0),
          }),
        ],
      });

    const sections = groupLines([
      mkOrder("o1", 1, "ORACAL MATT"),
      mkOrder("o2", 2, "BANNER MATT"),
    ]);
    expect(sections[0].groups).toHaveLength(2);
    const labels = sections[0].groups.map((g) => g.label);
    expect(labels).toContain("ORACAL MATT");
    expect(labels).toContain("BANNER MATT");
  });

  it("merges ORACAL MATT 1.27 and 1.62 lines into one family group", () => {
    const mkOrder = (
      id: string,
      num: number,
      mat: string,
      widths: { rollWidthMeters: string; printableWidthMeters: string },
    ): RawOrder =>
      makeOrder({
        id,
        orderNumber: num,
        productType: "large_format_print",
        orderLines: [
          makeLine({
            id: `${id}-line`,
            productType: "large_format_print",
            largeFormatLineData: lfLineData(mat, 60, 90, 1, 0.6, widths),
          }),
        ],
      });

    const sections = groupLines([
      mkOrder("o1", 1, "ORACAL MATT 1.27*50m", { rollWidthMeters: "1.27", printableWidthMeters: "1.22" }),
      mkOrder("o2", 2, "ORACAL MATT 1.27*50m", { rollWidthMeters: "1.27", printableWidthMeters: "1.22" }),
      mkOrder("o3", 3, "ORACAL MATT 1.62*50m", { rollWidthMeters: "1.62", printableWidthMeters: "1.57" }),
    ]);

    expect(sections[0].groups).toHaveLength(1);
    const group = sections[0].groups[0];
    expect(group.key).toBe("lf::ORACAL MATT");
    expect(group.label).toBe("ORACAL MATT");
    expect(group.meta.familyKey).toBe("ORACAL MATT");
    // Widths come from the widest ordered roll.
    expect(group.meta.rollWidthMeters).toBe("1.62");
    expect(group.meta.printableWidthMeters).toBe("1.57");
    expect(group.meta.materialBreakdown).toEqual([
      { name: "ORACAL MATT 1.27*50m", lineCount: 2 },
      { name: "ORACAL MATT 1.62*50m", lineCount: 1 },
    ]);
  });

  it("keeps the full material name as label when a family group has one material", () => {
    const order = makeOrder({
      id: "o-single",
      orderNumber: 5,
      productType: "large_format_print",
      orderLines: [
        makeLine({
          id: "o-single-line",
          productType: "large_format_print",
          largeFormatLineData: lfLineData("ORACAL MATT 1.27*50m", 60, 90, 1, 0.6),
        }),
      ],
    });

    const group = groupLines([order])[0].groups[0];
    expect(group.key).toBe("lf::ORACAL MATT");
    expect(group.label).toBe("ORACAL MATT 1.27*50m");
    expect(group.meta.materialBreakdown).toEqual([
      { name: "ORACAL MATT 1.27*50m", lineCount: 1 },
    ]);
  });

  it("places a mixed order (LF + mug) in both LF and mug sections", () => {
    const mugFile = file("mf1", "mug-line", 4, { fileName: "mug.jpg" });
    const order = makeOrder({
      id: "mixed-1",
      orderNumber: 100,
      productType: "mixed",
      orderLines: [
        makeLine({
          id: "lf-line",
          productType: "large_format_print",
          largeFormatLineData: lfLineData("BANNER MATT 1.37*30m", 80, 150, 1, 1.5),
        }),
        makeLine({
          id: "mug-line",
          sortOrder: 1,
          productType: "mug",
          mugProductSnapshot: mugSnap("MUG-YLW-330"),
          files: [mugFile],
        }),
      ],
      files: [mugFile],
    });

    const sections = groupLines([order]);
    expect(sections).toHaveLength(2);

    const ptSet = new Set(sections.map((s) => s.key));
    expect(ptSet).toContain("large_format_print");
    // Mugs are the «Кружки» subcategory of «Сублимация» (2026-12-17).
    expect(ptSet).toContain("sublimation_print");

    // LF section: 1 group, 1 line
    const lfSection = sections.find((s) => s.productType === "large_format_print")!;
    expect(lfSection.groups[0].lines).toHaveLength(1);

    // Mug section: 1 group, 1 line, qty = 4 (from file copies)
    const mugSection = sections.find((s) => s.key === "sublimation_print")!;
    expect(mugSection.groups[0].aggregate.totalQty).toBe(4);
  });

  it("groups two mug orders of the same SKU together", () => {
    const mkMugOrder = (id: string, num: number, copies: number): RawOrder => {
      const mugFile = file(`${id}-f`, `${id}-line`, copies, { fileName: "mug.jpg" });
      return makeOrder({
        id,
        orderNumber: num,
        productType: "mug",
        orderLines: [
          makeLine({
            id: `${id}-line`,
            productType: "mug",
            mugProductSnapshot: mugSnap("MUG-BLK-330"),
            files: [mugFile],
          }),
        ],
        files: [mugFile],
      });
    };

    const sections = groupLines([mkMugOrder("o1", 1, 3), mkMugOrder("o2", 2, 5)]);
    const mugSection = sections.find((s) => s.key === "sublimation_print")!;
    expect(mugSection.groups).toHaveLength(1);
    expect(mugSection.groups[0].aggregate.totalQty).toBe(8);
    expect(mugSection.groups[0].aggregate.orderCount).toBe(2);
  });

  it("groups two pen orders of the same SKU and exposes the body/clip colours", () => {
    const mkPenOrder = (id: string, num: number, copies: number): RawOrder => {
      const penFile = file(`${id}-f`, `${id}-line`, copies, { fileName: "pen.png" });
      return makeOrder({
        id,
        orderNumber: num,
        productType: "pen",
        orderLines: [
          makeLine({
            id: `${id}-line`,
            productType: "pen",
            penProductSnapshot: penSnap("PEN-BLK-01"),
            files: [penFile],
          }),
        ],
        files: [penFile],
      });
    };

    const sections = groupLines([mkPenOrder("p1", 1, 10), mkPenOrder("p2", 2, 15)]);
    const penSection = sections.find((s) => s.key === "uv_print")!;
    expect(penSection.groups).toHaveLength(1);

    const group = penSection.groups[0];
    expect(group.key).toBe("pen::PEN-BLK-01");
    expect(group.label).toBe("Металлическая ручка");
    expect(group.aggregate.totalQty).toBe(25);
    expect(group.aggregate.orderCount).toBe(2);
    expect(group.meta.bodyColorHex).toBe("#1f1f1f");
    expect(group.meta.clipColorHex).toBe("#c0c0c0");
  });

  it("pen line facts carry the snapshot photo key but never its prices", () => {
    const penFile = file("p9-f", "p9-line", 3, { fileName: "pen.png" });
    const order = makeOrder({
      id: "p9",
      orderNumber: 9,
      productType: "pen",
      orderLines: [
        makeLine({
          id: "p9-line",
          productType: "pen",
          penProductSnapshot: { ...penSnap("ARDENES_BLACK"), imageUrl: "catalog/stock/pen.jpg", purchaseCost: 12 },
          files: [penFile],
        }),
      ],
      files: [penFile],
    });
    const line = groupLines([order]).find((s) => s.key === "uv_print")!.groups[0].lines[0];
    expect(line.facts.kind).toBe("pen");
    if (line.facts.kind !== "pen") return;
    expect(line.facts.data.imageUrl).toBe("catalog/stock/pen.jpg");
    expect(line.facts.data.sku).toBe("ARDENES_BLACK");
    expect(JSON.stringify(line.facts)).not.toMatch(/sellPrice|dealerPrice|purchaseCost/);
  });

  it("sections are in canonical order: LF → mug → notebook → pen → paper", () => {
    const mkLf = (): RawOrder =>
      makeOrder({
        id: "lf-o",
        orderNumber: 1,
        productType: "large_format_print",
        orderLines: [
          makeLine({
            id: "lf-l",
            productType: "large_format_print",
            largeFormatLineData: lfLineData("MAT", 60, 80, 1, 0.8),
          }),
        ],
      });

    const mkNotebook = (): RawOrder => {
      const nbFile = file("nbf", "nb-l", 5, { fileName: "cover.pdf", color: "bw" });
      return makeOrder({
        id: "nb-o",
        orderNumber: 2,
        productType: "notebook",
        orderLines: [
          makeLine({
            id: "nb-l",
            productType: "notebook",
            notebookProductSnapshot: notebookSnap("NB-BLK-A5"),
            files: [nbFile],
          }),
        ],
        files: [nbFile],
      });
    };

    const mkPen = (): RawOrder => {
      const penFile = file("pf", "pen-l", 20, { fileName: "pen.png" });
      return makeOrder({
        id: "pen-o",
        orderNumber: 3,
        productType: "pen",
        orderLines: [
          makeLine({
            id: "pen-l",
            productType: "pen",
            penProductSnapshot: penSnap("PEN-BLK-01"),
            files: [penFile],
          }),
        ],
        files: [penFile],
      });
    };

    const sections = groupLines([mkPen(), mkNotebook(), mkLf()]);
    // Notebooks and pens are subcategories of «UV-печать» (2026-12-17).
    expect(sections.map((s) => s.key)).toEqual(["large_format_print", "uv_print"]);
    expect(sections[1]!.subcategories!.map((c) => c.key)).toEqual(["notebook", "pen"]);
  });

  it("prio lines appear first in a group", () => {
    const mkLfOrder = (id: string, num: number, isPrio: boolean): RawOrder =>
      makeOrder({
        id,
        orderNumber: num,
        isPrio,
        productType: "large_format_print",
        orderLines: [
          makeLine({
            id: `${id}-l`,
            productType: "large_format_print",
            largeFormatLineData: lfLineData("ORACAL", 60, 80, 1, 0.8),
          }),
        ],
      });

    const sections = groupLines([
      mkLfOrder("normal", 1, false),
      mkLfOrder("prio", 2, true),
    ]);
    const lines = sections[0].groups[0].lines;
    expect(lines[0].isPrio).toBe(true);
    expect(lines[1].isPrio).toBe(false);
  });

  it("each board line carries its own production status (order status kept apart)", () => {
    const mugFile = file("mf9", "mug-9452", 1, { fileName: "mug.jpg" });
    const order = makeOrder({
      id: "o-9452",
      orderNumber: 9452,
      status: "WORKSHOP_PRINTING",
      productType: "mixed",
      orderLines: [
        makeLine({ id: "mug-9452", productType: "mug", mugProductSnapshot: mugSnap("MUG-YLW-330"), productionStatus: "WAITING", files: [mugFile] }),
        makeLine({
          id: "lf-9452",
          sortOrder: 1,
          productType: "large_format_print",
          largeFormatLineData: lfLineData("BANNER MATT 1.37*30m", 80, 150, 1, 1.5),
          productionStatus: "PRINTING",
        }),
      ],
      files: [mugFile],
    });
    const sections = groupLines([order]);
    const mug = sections.find((s) => s.key === "sublimation_print")!.groups[0].lines[0];
    const lf = sections.find((s) => s.productType === "large_format_print")!.groups[0].lines[0];
    expect(mug).toMatchObject({ status: "WORKSHOP_PRINTING", lineStatus: "WAITING" });
    expect(lf).toMatchObject({ status: "WORKSHOP_PRINTING", lineStatus: "PRINTING" });
  });

  it("without a stored line status (legacy rows) the line follows the order status", () => {
    const sections = groupLines([
      makeOrder({
        status: "WORKSHOP_READY",
        productType: "large_format_print",
        orderLines: [
          makeLine({ id: "l", productType: "large_format_print", largeFormatLineData: lfLineData("ORACAL", 60, 80, 1, 0.8) }),
        ],
      }),
    ]);
    expect(sections[0].groups[0].lines[0].lineStatus).toBe("DONE");
  });

  it("sorts by the LINE's status: a waiting line of a printing order comes before printing / done lines", () => {
    const mk = (id: string, num: number, orderStatus: string, lineStatus: string): RawOrder =>
      makeOrder({
        id,
        orderNumber: num,
        status: orderStatus,
        productType: "large_format_print",
        createdAt: `2026-01-0${num}T00:00:00.000Z`,
        orderLines: [
          makeLine({
            id: `${id}-l`,
            productType: "large_format_print",
            largeFormatLineData: lfLineData("ORACAL", 60, 80, 1, 0.8),
            productionStatus: lineStatus,
          }),
        ],
      });
    const sections = groupLines([
      mk("done", 4, "WORKSHOP_PRINTING", "DONE"),
      mk("printing", 3, "WORKSHOP_PRINTING", "PRINTING"),
      mk("waiting-in-printing-order", 1, "WORKSHOP_PRINTING", "WAITING"),
      mk("waiting", 2, "SENT_TO_WORKSHOP", "WAITING"),
    ]);
    expect(sections[0].groups[0].lines.map((l) => l.orderId)).toEqual([
      "waiting",
      "waiting-in-printing-order",
      "printing",
      "done",
    ]);
  });
});

describe("groupLines: «Нужен макет» (step 3)", () => {
  const H = 3_600_000;
  const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
  const mk = (
    id: string,
    num: number,
    line: Partial<RawOrderLine>,
    order: Partial<RawOrder> = {},
  ): RawOrder =>
    makeOrder({
      id,
      orderNumber: num,
      status: "SENT_TO_WORKSHOP",
      productType: "large_format_print",
      createdAt: `2026-01-${String(num).padStart(2, "0")}T00:00:00.000Z`,
      orderLines: [
        makeLine({
          id: `${id}-l`,
          productType: "large_format_print",
          largeFormatLineData: lfLineData("ORACAL", 60, 80, 1, 0.8),
          productionStatus: "WAITING",
          ...line,
        }),
      ],
      ...order,
    });

  it("exposes the issue on flagged lines only, and layoutFixedAt", () => {
    const sections = groupLines([
      mk("held", 1, { productionStatus: "NEEDS_LAYOUT", layoutIssueReason: "wrongSize", layoutIssueNote: "90×50", layoutIssueAt: "2026-11-06T08:00:00.000Z" }),
      mk("fixed", 2, { layoutFixedAt: "2026-11-06T09:00:00.000Z", layoutIssueReason: "stale" }),
    ]);
    const lines = sections[0].groups[0].lines;
    const held = lines.find((l) => l.orderId === "held")!;
    const fixed = lines.find((l) => l.orderId === "fixed")!;
    expect(held.lineStatus).toBe("NEEDS_LAYOUT");
    expect(held.layoutIssue).toEqual({ reason: "wrongSize", note: "90×50", since: "2026-11-06T08:00:00.000Z" });
    expect(held.layoutFixedAt).toBeNull();
    expect(fixed.layoutIssue).toBeNull();
    expect(fixed.layoutFixedAt).toBe("2026-11-06T09:00:00.000Z");
  });

  it("sorts flagged lines first (oldest flag first), then freshly fixed (newest first), then the rest", () => {
    const sections = groupLines([
      mk("plain-prio", 1, {}, { isPrio: true }),
      mk("fixed-old", 2, { layoutFixedAt: iso(30 * H) }),
      mk("fixed-2h", 3, { layoutFixedAt: iso(2 * H) }),
      mk("held-new", 4, { productionStatus: "NEEDS_LAYOUT", layoutIssueAt: iso(1 * H) }),
      mk("fixed-10m", 5, { layoutFixedAt: iso(10 * 60_000) }),
      mk("held-old", 6, { productionStatus: "NEEDS_LAYOUT", layoutIssueAt: iso(5 * H) }),
      mk("printing", 7, { productionStatus: "PRINTING" }, { status: "WORKSHOP_PRINTING" }),
    ]);
    const order = sections[0].groups[0].lines.map((l) => l.orderId);
    expect(order.slice(0, 4)).toEqual(["held-old", "held-new", "fixed-10m", "fixed-2h"]);
    // Old fix (> 24 h) is no longer special: prio wins among the rest.
    expect(order[4]).toBe("plain-prio");
    expect(order).toContain("fixed-old");
    expect(order.indexOf("printing")).toBeGreaterThan(order.indexOf("fixed-old"));
  });

  it("a flagged line sorts before a prio waiting line", () => {
    const sections = groupLines([
      mk("prio", 1, {}, { isPrio: true }),
      mk("held", 2, { productionStatus: "NEEDS_LAYOUT", layoutIssueAt: iso(H) }),
    ]);
    expect(sections[0].groups[0].lines.map((l) => l.orderId)).toEqual(["held", "prio"]);
  });
});

describe("groupLines (UV print)", () => {
  const uvData = (source: "stock" | "client") => {
    const { buildUvLineData } = uvModules;
    return buildUvLineData(
      source === "stock"
        ? { source, variantId: PEN.id, quantity: 4, zones: [{ id: "z1", placement: "front", widthCm: 5, heightCm: 5, whiteLayers: 1, varnish: true, primer: false }] }
        : {
            source,
            clientItem: { description: "бутылка 0,5 л", notes: "стекло" },
            quantity: 2,
            zones: [{ id: "z1", placement: "other", placementLabel: "дно", widthCm: 6, heightCm: 6, whiteLayers: 0, varnish: false, primer: false }],
          },
      "retail",
      { item: PEN, settings: CATALOG.settings, inkCosts: CATALOG.inkCosts },
    );
  };

  it("shows the item or client description, quantity, zones with white / varnish and their artwork", () => {
    const sections = groupLines([
      makeOrder({
        orderLines: [
          makeLine({ id: "l1", productType: "uv_print", uvLineData: uvData("stock") }),
          makeLine({ id: "l2", sortOrder: 1, productType: "uv_print", uvLineData: uvData("client") }),
        ],
        files: [file("f1", "l1", 4, { paperType: "uv:z1" })],
      }),
    ]);
    expect(sections.map((s) => s.productType)).toEqual(["uv_print"]);
    const groups = sections[0]!.groups;
    expect(groups.map((g) => g.label).sort()).toEqual(["UV · Ручка белая", "UV · изделия клиента"]);
    const stock = groups.find((g) => g.key === `uv::${PEN.id}`)!.lines[0]!.facts;
    expect(stock).toMatchObject({
      kind: "uv",
      data: {
        source: "stock",
        itemName: "Ручка белая",
        sku: "ARDENES_WHITE",
        quantity: 4,
        zones: [{ zoneId: "z1", placement: "front", whiteLayers: 1, varnish: true, fileId: "f1" }],
      },
    });
    const client = groups.find((g) => g.key === "uv::client")!.lines[0]!.facts;
    expect(client).toMatchObject({
      kind: "uv",
      data: {
        clientItemDescription: "бутылка 0,5 л",
        clientItemNotes: "стекло",
        quantity: 2,
        zones: [{ placementLabel: "дно", customSize: true, widthCm: 6, heightCm: 6, fileId: null }],
      },
    });
    expect(sections[0]!.totals.totalQty).toBe(6);
  });

  it("puts UV-DTF lines (technique «transfer») in the one «UV» section, as the UV-DTF block before direct UV", () => {
    const { buildUvLineData } = uvModules;
    const stickers = buildUvLineData(
      {
        source: "stickers",
        technique: "transfer",
        quantity: 1,
        zones: [{ id: "z1", placement: "front", widthCm: 29, heightCm: 42, whiteLayers: 2, varnish: true, primer: false }],
      },
      "retail",
      { item: null, settings: CATALOG.settings, inkCosts: { ...CATALOG.inkCosts, uvDtfFilmPerMeterMdl: 19.8 } },
    );
    const sections = groupLines([
      makeOrder({
        orderLines: [
          makeLine({ id: "l1", productType: "uv_print", uvLineData: uvData("stock") }),
          makeLine({ id: "l2", sortOrder: 1, productType: "uv_print", uvLineData: stickers }),
        ],
      }),
    ]);
    expect(sections.map((s) => [s.key, s.productType])).toEqual([["uv_print", "uv_print"]]);
    const [uv] = sections;
    expect(uv!.subcategories!.map((c) => [c.key, c.groups.map((g) => [g.key, g.label])])).toEqual([
      ["uv_dtf_sticker", [["uvdtf::stickers", "UV-DTF · наклейки"]]],
      ["pen", [[`uv::${PEN.id}`, "UV · Ручка белая"]]],
    ]);
    expect(uv!.groups.map((g) => g.key)).toEqual(["uvdtf::stickers", `uv::${PEN.id}`]);
    expect(uv!.groups[0]!.lines[0]).toMatchObject({ orderLineId: "l2", lineIndex: 2, totalLines: 2 });
    // Section: every line once, no film metres (pieces); the UV-DTF block: the film.
    expect(uv!.totals).toMatchObject({ lineCount: 2, orderCount: 1 });
    expect(uv!.totals.totalLinearMeters).toBeUndefined();
    expect(uv!.uvDtf!.totals.lineCount).toBe(1);
    expect(uv!.uvDtf!.totals.totalLinearMeters).toBeCloseTo(stickers.consumption.filmMeters ?? 0, 5);
    expect(uv!.uvDtf!.totals.totalLinearMeters).toBeGreaterThan(0);
    expect(uv!.subcategories![0]!.totals.totalLinearMeters).toBeCloseTo(stickers.consumption.filmMeters ?? 0, 5);
    expect(uv!.subcategories![1]!.totals.totalLinearMeters).toBeUndefined();
  });

  it("a «UV» section without UV-DTF lines has no UV-DTF block", () => {
    const sections = groupLines([makeOrder({ orderLines: [makeLine({ id: "l1", productType: "uv_print", uvLineData: uvData("stock") })] })]);
    expect(sections[0]!.uvDtf).toBeUndefined();
  });

  it("puts UV-DTF items, notebooks, thermoses, pens and UV mugs as subcategories of the one «UV» section", () => {
    const { buildUvLineData } = uvModules;
    const stockUv = (item: typeof PEN, quantity: number) =>
      buildUvLineData(
        { source: "stock", variantId: item.id, quantity, zones: [{ id: "z1", placement: "front", widthCm: 5, heightCm: 2.5, whiteLayers: 1, varnish: false, primer: false }] },
        "retail",
        { item, settings: CATALOG.settings, inkCosts: CATALOG.inkCosts },
      );
    const THERMOS = { ...PEN, id: "12345678-1234-4234-8234-0000000000aa", categoryCode: "thermoses", sku: "LUNPRIM" };
    const BOTTLE = { ...PEN, id: "12345678-1234-4234-8234-0000000000bb", categoryCode: "bottles", sku: "BOTTLE" };
    const MUG = { ...PEN, id: "12345678-1234-4234-8234-0000000000cc", categoryCode: "mugs", sku: "MC001" };
    const uvDtfMug = buildUvLineData(
      { source: "stock", technique: "transfer", variantId: MUG.id, quantity: 1, zones: [{ id: "z1", placement: "front", widthCm: 8, heightCm: 8, whiteLayers: 2, varnish: true, primer: false }] },
      "retail",
      { item: MUG, settings: CATALOG.settings, inkCosts: { ...CATALOG.inkCosts, uvDtfFilmPerMeterMdl: 19.8 } },
    );
    const thermos = stockUv(THERMOS, 3);
    const penFile = file("pf", "penl", 7, { fileName: "pen.png" });
    const nbFile = file("nbf", "nb", 5, { fileName: "cover.pdf" });
    const spiralFile = file("spf", "nbdtf", 2, { fileName: "spiral.pdf" });
    const sections = groupLines([
      makeOrder({
        id: "o1",
        orderNumber: 1,
        orderLines: [
          makeLine({ id: "uvpen", productType: "uv_print", uvLineData: uvData("stock") }),
          makeLine({ id: "th", sortOrder: 1, productType: "uv_print", uvLineData: thermos }),
          makeLine({ id: "nb", sortOrder: 2, productType: "notebook", notebookProductSnapshot: notebookSnap("NB-BLK-A5"), files: [nbFile] }),
          makeLine({ id: "bottle", sortOrder: 3, productType: "uv_print", uvLineData: stockUv(BOTTLE, 2) }),
          makeLine({ id: "penl", sortOrder: 4, productType: "pen", penProductSnapshot: penSnap("PEN-BLK-01"), files: [penFile] }),
          makeLine({ id: "uvmug", sortOrder: 5, productType: "uv_print", uvLineData: stockUv(MUG, 6) }),
          makeLine({ id: "dtfmug", sortOrder: 6, productType: "uv_print", uvLineData: uvDtfMug }),
        ],
        files: [nbFile, penFile],
      }),
      makeOrder({
        id: "o2",
        orderNumber: 2,
        orderLines: [
          makeLine({
            id: "nbdtf",
            productType: "notebook",
            notebookProductSnapshot: { ...notebookSnap("LEYNAX"), uvDtf: true, printWidthCm: 12, printHeightCm: 18 },
            files: [spiralFile],
          }),
        ],
        files: [spiralFile],
      }),
    ]);
    // One «UV» section: UV and UV-DTF are printed on the same printer (owner, 2026-12-17).
    expect(sections.map((s) => [s.key, s.productType])).toEqual([["uv_print", "uv_print"]]);
    const [uv] = sections;
    expect(uv!.subcategories!.map((c) => [c.key, c.groups.map((g) => g.key)])).toEqual([
      // UV-DTF block first, by the item the film goes on: the spiral notebook, the UV-DTF mug.
      ["uv_dtf_notebook", ["nb::uvdtf::LEYNAX"]],
      ["uv_dtf_mug", [`uvdtf::${MUG.id}`]],
      ["notebook", ["nb::NB-BLK-A5"]],
      ["thermos", [`uv::${THERMOS.id}`]],
      // A pen product line and a UV line on a stock pen: both «Ручки».
      ["pen", ["pen::PEN-BLK-01", `uv::${PEN.id}`]],
      ["mug", [`uv::${MUG.id}`]],
      ["other", [`uv::${BOTTLE.id}`]],
    ]);
    // Flat groups follow the subcategories; no line twice; totals add up.
    expect(uv!.groups.map((g) => g.key)).toEqual(uv!.subcategories!.flatMap((c) => c.groups.map((g) => g.key)));
    expect(uv!.subcategories!.map((c) => [c.totals.lineCount, c.totals.totalQty])).toEqual([
      [1, 2],
      [1, 1],
      [1, 5],
      [1, 3],
      [2, 4 + 7],
      [1, 6],
      [1, 2],
    ]);
    expect(uv!.totals).toMatchObject({ lineCount: 8, orderCount: 2, totalQty: 30 });
    const ids = uv!.groups.flatMap((g) => g.lines.map((l) => l.orderLineId));
    expect(ids).toHaveLength(8);
    expect(new Set(ids).size).toBe(8);
    expect(uv!.subcategories!.reduce((n, c) => n + c.totals.lineCount, 0)).toBe(uv!.totals.lineCount);
    expect(uv!.subcategories!.reduce((n, c) => n + c.totals.totalQty, 0)).toBe(uv!.totals.totalQty);
    // The UV-DTF block: both UV-DTF lines once, with their film metres added up.
    const nbDtf = uv!.subcategories![0]!.totals.totalLinearMeters!;
    const mugDtf = uv!.subcategories![1]!.totals.totalLinearMeters!;
    expect(nbDtf).toBeGreaterThan(0);
    expect(mugDtf).toBeGreaterThan(0);
    expect(uv!.uvDtf!.totals).toMatchObject({ lineCount: 2, orderCount: 2, totalQty: 3 });
    expect(uv!.uvDtf!.totals.totalLinearMeters).toBeCloseTo(nbDtf + mugDtf, 6);
    // The notebook sheet batcher takes the direct-UV notebooks only, never the UV-DTF ones.
    const own = subcategorySection(uv!, "notebook", "notebook", "notebook");
    expect(own!.groups.flatMap((g) => g.lines.map((l) => l.orderLineId))).toEqual(["nb"]);
  });

  it("UV-DTF stickers, client items and other stock items go to their UV-DTF subcategories", () => {
    const { buildUvLineData } = uvModules;
    const zone = { id: "z1", placement: "front" as const, widthCm: 8, heightCm: 8, whiteLayers: 2, varnish: true, primer: false };
    const ink = { ...CATALOG.inkCosts, uvDtfFilmPerMeterMdl: 19.8 };
    const BOTTLE = { ...PEN, id: "12345678-1234-4234-8234-0000000000bb", categoryCode: "bottles", sku: "BOTTLE" };
    const stickers = buildUvLineData({ source: "stickers", technique: "transfer", quantity: 2, zones: [zone] }, "retail", {
      item: null,
      settings: CATALOG.settings,
      inkCosts: ink,
    });
    const client = buildUvLineData(
      { source: "client", technique: "transfer", quantity: 3, clientItem: { description: "стакан" }, zones: [zone] },
      "retail",
      { item: null, settings: CATALOG.settings, inkCosts: ink },
    );
    const bottle = buildUvLineData({ source: "stock", technique: "transfer", variantId: BOTTLE.id, quantity: 4, zones: [zone] }, "retail", {
      item: BOTTLE,
      settings: CATALOG.settings,
      inkCosts: ink,
    });
    const sections = groupLines([
      makeOrder({
        orderLines: [
          makeLine({ id: "st", productType: "uv_print", uvLineData: stickers }),
          makeLine({ id: "cl", sortOrder: 1, productType: "uv_print", uvLineData: client }),
          makeLine({ id: "bo", sortOrder: 2, productType: "uv_print", uvLineData: bottle }),
        ],
      }),
    ]);
    expect(sections.map((s) => s.key)).toEqual(["uv_print"]);
    const [uv] = sections;
    expect(uv!.subcategories!.map((c) => [c.key, c.groups.flatMap((g) => g.lines.map((l) => l.orderLineId)).sort()])).toEqual([
      ["uv_dtf_sticker", ["st"]],
      ["uv_dtf_other", ["bo", "cl"]],
    ]);
    expect(uv!.uvDtf!.totals).toMatchObject({ lineCount: 3, totalQty: 9 });
    // Every line is UV-DTF here: the section shows the film metres too.
    expect(uv!.totals.totalLinearMeters).toBeCloseTo(uv!.uvDtf!.totals.totalLinearMeters!, 6);
  });

  it("the same notebook SKU printed directly and as UV-DTF lands on two cards", () => {
    const nbFile = file("nbf", "nb", 1, { fileName: "cover.pdf" });
    const dtfFile = file("dtf", "nbdtf", 1, { fileName: "spiral.pdf" });
    const sections = groupLines([
      makeOrder({
        orderLines: [
          makeLine({ id: "nb", productType: "notebook", notebookProductSnapshot: notebookSnap("LEYNAX"), files: [nbFile] }),
          makeLine({
            id: "nbdtf",
            sortOrder: 1,
            productType: "notebook",
            notebookProductSnapshot: { ...notebookSnap("LEYNAX"), uvDtf: true, printWidthCm: 12, printHeightCm: 18 },
            files: [dtfFile],
          }),
        ],
        files: [nbFile, dtfFile],
      }),
    ]);
    expect(sections[0]!.subcategories!.map((c) => [c.key, c.groups.map((g) => g.key)])).toEqual([
      ["uv_dtf_notebook", ["nb::uvdtf::LEYNAX"]],
      ["notebook", ["nb::LEYNAX"]],
    ]);
  });

  it("a section of only plain UV items has no subcategories", () => {
    const sections = groupLines([makeOrder({ orderLines: [makeLine({ id: "l1", productType: "uv_print", uvLineData: uvData("client") })] })]);
    expect(sections[0]!.subcategories).toBeUndefined();
  });

  it("skips UV lines without a readable snapshot", () => {
    expect(groupLines([makeOrder({ orderLines: [makeLine({ id: "l1", productType: "uv_print", uvLineData: { x: 1 } })] })])).toEqual(
      [],
    );
  });
});

describe("groupLines (sublimation)", () => {
  const data = (item = PILLOW, quantity = 2) =>
    buildSublimationLineData({ variantId: item.id, quantity }, "retail", {
      item,
      settings: SUBL_SETTINGS,
      consumableCosts: SUBL_COSTS,
    });

  it("sublimation mugs are the «Кружки» subcategory of «Сублимация»; the mug batcher sees only them", () => {
    const mugFile = file("mf", "mugl", 3, { fileName: "mug.png" });
    const pillowFile = file("pf", "pil", 2, { fileName: "pillow.png" });
    const sections = groupLines([
      makeOrder({
        orderLines: [
          makeLine({ id: "pil", productType: "sublimation_print", sublimationLineData: data(), files: [pillowFile] }),
          makeLine({ id: "mugl", sortOrder: 1, productType: "mug", mugProductSnapshot: mugSnap("MUG-YLW-330"), files: [mugFile] }),
        ],
        files: [pillowFile, mugFile],
      }),
    ]);
    expect(sections.map((s) => [s.key, s.productType])).toEqual([["sublimation_print", "sublimation_print"]]);
    const [subl] = sections;
    expect(subl!.subcategories!.map((c) => [c.key, c.totals.lineCount, c.totals.totalQty])).toEqual([
      ["mug", 1, 3],
      ["other", 1, 2],
    ]);
    expect(subl!.totals).toMatchObject({ lineCount: 2, totalQty: 5 });
    const mugs = subcategorySection(subl!, "mug", "mug", "mug")!;
    expect(mugs.groups.flatMap((g) => g.lines.map((l) => l.orderLineId))).toEqual(["mugl"]);
    // The batcher also skips non-mug lines if handed the whole section.
    expect(flattenMugSectionTiles(subl!).map((t) => t.orderLineId)).toEqual(["mugl", "mugl", "mugl"]);
    expect(subcategorySection(subl!, "notebook", "notebook", "notebook")).toBeNull();
  });

  it("one card per blank variant with item, SKU, quantity and file count", () => {
    const sections = groupLines([
      makeOrder({
        orderLines: [
          makeLine({ id: "l1", productType: "sublimation_print", sublimationLineData: data() }),
          makeLine({ id: "l2", sortOrder: 1, productType: "sublimation_print", sublimationLineData: data(KEYCHAIN, 12) }),
        ],
        files: [file("f1", "l1", 2, { paperType: "sublimation" })],
      }),
    ]);
    expect(sections.map((s) => s.productType)).toEqual(["sublimation_print"]);
    const groups = sections[0]!.groups;
    expect(groups.map((g) => g.label).sort()).toEqual(["Сублимация · Брелок mb001", "Сублимация · Подушка · Сатин"]);
    expect(groups.find((g) => g.key === `subl::${PILLOW.id}`)!.lines[0]!.facts).toEqual({
      kind: "sublimation",
      data: {
        source: "stock",
        variantId: PILLOW.id,
        itemName: "Подушка · Сатин",
        itemNames: { ro: "Pernă · Сатин", ru: "Подушка · Сатин", en: "Pillow · Сатин" },
        sku: "PILLOW-SATIN",
        colorHex: null,
        categoryCode: "pillows",
        sizeLabel: null,
        clientItemNotes: null,
        quantity: 2,
        fileCount: 1,
      },
    });
    expect(sections[0]!.totals.totalQty).toBe(14);
  });

  it("a heart puzzle's facts carry its shape (from the SKU); a rectangular puzzle has none", () => {
    const puzzle = (sku: string, n: number) => ({
      ...KEYCHAIN,
      id: `00000000-0000-4000-8000-0000000004${n}0`,
      itemId: `00000000-0000-4000-8000-0000000004${n}1`,
      categoryCode: "puzzles",
      sku,
      printArea: { widthCm: 24.6, heightCm: 20.6 },
      puzzle: { blank: { widthCm: 24, heightCm: 20 }, bleedMm: 3, sheet: "a3" as const },
    });
    const sections = groupLines([
      makeOrder({
        orderLines: [
          makeLine({ id: "h", productType: "sublimation_print", sublimationLineData: data(puzzle("PUZZLE-HEART-24X20", 1), 1) }),
          makeLine({ id: "p", sortOrder: 1, productType: "sublimation_print", sublimationLineData: data(puzzle("PUZZLE-PROMO-A3-300", 2), 1) }),
        ],
      }),
    ]);
    const facts = sections[0]!.groups.flatMap((g) => g.lines).map((l) => [l.orderLineId, l.facts.kind === "sublimation" ? l.facts.data.shape : "?"]);
    expect(facts.sort()).toEqual([
      ["h", "heart"],
      ["p", undefined],
    ]);
  });

  it("a sublimation line on a stock mug: its print area rides on the facts and its mugs go on the mug sheets", () => {
    const MUG = {
      ...KEYCHAIN,
      id: "00000000-0000-4000-8000-000000000450",
      itemId: "00000000-0000-4000-8000-000000000451",
      categoryCode: "mugs",
      sku: "MC001",
      printArea: { widthCm: 21, heightCm: 9.6 },
    };
    const mugFile = file("smf", "smug", 1, { fileName: "logo.png", paperType: "sublimation" });
    const sections = groupLines([
      makeOrder({
        orderLines: [makeLine({ id: "smug", productType: "sublimation_print", sublimationLineData: data(MUG, 3), files: [mugFile] })],
        files: [mugFile],
      }),
    ]);
    const subl = sections.find((s) => s.key === "sublimation_print")!;
    const mugs = subcategorySection(subl, "mug", "mug", "mug")!;
    const line = mugs.groups[0]!.lines[0]!;
    expect(line.facts.kind === "sublimation" && line.facts.data.mugPrintSize).toEqual({ widthCm: 21, heightCm: 9.6 });
    expect(freshMugTiles(mugs).map((t) => [t.orderLineId, t.file.id, t.printSize])).toEqual([
      ["smug", "smf", { widthCm: 21, heightCm: 9.6 }],
      ["smug", "smf", { widthCm: 21, heightCm: 9.6 }],
      ["smug", "smf", { widthCm: 21, heightCm: 9.6 }],
    ]);
  });

  it("stock blank carries the stock card photo key; client items never do", () => {
    const client = buildSublimationLineData(
      { source: "client", clientItem: { description: "коврик", widthCm: 20, heightCm: 30 }, quantity: 1 },
      "retail",
      { item: null, settings: SUBL_SETTINGS, consumableCosts: SUBL_COSTS },
    );
    const sections = groupLines([
      makeOrder({
        orderLines: [
          makeLine({ id: "l1", productType: "sublimation_print", sublimationLineData: data(), stockItemPhotoKey: "catalog/stock/pillow.jpg" }),
          makeLine({ id: "l2", sortOrder: 1, productType: "sublimation_print", sublimationLineData: client, stockItemPhotoKey: "x.jpg" }),
        ],
      }),
    ]);
    const lines = sections[0]!.groups.flatMap((g) => g.lines);
    const byId = new Map(lines.map((l) => [l.orderLineId, l.facts]));
    expect(byId.get("l1")).toMatchObject({ kind: "sublimation", data: { imageUrl: "catalog/stock/pillow.jpg" } });
    expect((byId.get("l2")!.data as { imageUrl?: unknown }).imageUrl).toBeUndefined();
  });

  it("client items share one card labelled «изделие клиента: …» with the print size", () => {
    const client = buildSublimationLineData(
      { source: "client", clientItem: { description: "коврик", notes: "резина", widthCm: 20, heightCm: 30 }, quantity: 3 },
      "retail",
      { item: null, settings: SUBL_SETTINGS, consumableCosts: SUBL_COSTS },
    );
    const sections = groupLines([
      makeOrder({ orderLines: [makeLine({ id: "l1", productType: "sublimation_print", sublimationLineData: client })] }),
    ]);
    const group = sections[0]!.groups[0]!;
    expect(group.key).toBe("subl::client");
    expect(group.label).toBe("Сублимация · изделия клиента");
    expect(group.lines[0]!.facts).toMatchObject({
      kind: "sublimation",
      data: {
        source: "client",
        variantId: null,
        itemName: "изделие клиента: коврик",
        sku: null,
        sizeLabel: "20×30 см",
        clientItemNotes: "резина",
        quantity: 3,
      },
    });
  });

  it("skips sublimation lines without a readable snapshot", () => {
    expect(
      groupLines([makeOrder({ orderLines: [makeLine({ id: "l1", productType: "sublimation_print", sublimationLineData: { x: 1 } })] })]),
    ).toEqual([]);
  });
});

describe("groupLines (paper)", () => {
  it("names a storefront desk calendar by product and a human size, not «other:21x14.8»", () => {
    const sections = groupLines([
      makeOrder({
        orderLines: [
          makeLine({
            id: "l1",
            productType: "paper_print",
            shopLineData: { kind: "sheetShop", title: "Calendar", quote: { kind: "sheetShop", product: "calendarDesk" } },
          }),
        ],
        files: [file("f1", "l1", 10, { paperType: "other:21x14.8", pageCount: 13 })],
      }),
    ]);
    const group = sections[0]!.groups[0]!;
    expect(group.label).toBe("Календарь настольный на пружине · 21×14,8 см · color");
    expect(group.lines[0]!.facts).toMatchObject({
      kind: "paper",
      data: { paperType: "other:21x14.8", label: "Календарь настольный на пружине · 21×14,8 см", quantity: 10 },
    });
  });
});

describe("postcard workshop cut on the board", () => {
  const data = (() => {
    const r = buildPostcardLineData({
      paperSnapshot: { id: "p300", name: "A4+ 300gr", gsm: 300, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 0, retailPricePerSheet: 12, dealerPricePerSheet: 8 },
      avgPaperCostPerSheet: 0.6,
      presetId: "pc_a6",
      trimWidthCm: 10.5,
      trimHeightCm: 14.8,
      sides: "one",
      quantity: 100,
      options: { purpose: "postcard", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false },
      customerType: "retail",
      settings: POSTCARD_DEFAULTS,
    });
    if (!r.ok) throw new Error(r.code);
    return r.data;
  })();
  const facts = (over: Partial<RawOrderLine>) => {
    const sections = groupLines([
      makeOrder({ orderLines: [makeLine({ id: "pc-1", productType: "postcard", businessCardLineData: data, ...over })] }),
    ]);
    const line = sections.flatMap((s) => s.groups.flatMap((g) => g.lines))[0]!;
    if (line.facts.kind !== "sheet_product") throw new Error("not a sheet line");
    return line.facts.data.postcard!;
  };

  it("default guillotine: no Purcell block", () => {
    const pc = facts({});
    expect(pc.cut).toBe("guillotine");
    expect(pc.purcell).toBeUndefined();
    expect(pc.preview.cut).toBe(false);
  });

  it("workshopCut = purcell: Purcell sheets vs the ordered ones", () => {
    const pc = facts({ workshopCut: "purcell" });
    expect(pc.cut).toBe("purcell");
    expect(pc.purcell!.orderSheets).toBe(data.sheetsUsed);
    expect(pc.purcell!.sheets).toBeGreaterThan(data.sheetsUsed);
    expect(pc.preview.cut).toBe(true);
    expect(pc.stepsRu.some((s) => s.startsWith("Резка Purcell"))).toBe(true);
  });

  it("an old figuredCut line defaults to Purcell", () => {
    const old = { ...data, postcard: { ...data.postcard!, figuredCut: true } };
    expect(facts({ businessCardLineData: old }).cut).toBe("purcell");
    expect(facts({ businessCardLineData: old, workshopCut: "guillotine" }).cut).toBe("guillotine");
  });

  it("the cut is not an order option in the history diff", () => {
    const a = lineHistorySummary(makeLine({ id: "pc-1", productType: "postcard", businessCardLineData: data }))!;
    const b = lineHistorySummary(makeLine({ id: "pc-1", productType: "postcard", businessCardLineData: data, workshopCut: "purcell" }))!;
    expect(b.optionsKey).toBe(a.optionsKey);
  });

  it("«Раскладка»: bleed by default, butt when chosen, gone on the Purcell; never an order option", () => {
    const layoutOf = (over: Partial<RawOrderLine>) => {
      const sections = groupLines([
        makeOrder({ orderLines: [makeLine({ id: "pc-1", productType: "postcard", businessCardLineData: data, ...over })] }),
      ]);
      const line = sections.flatMap((s) => s.groups.flatMap((g) => g.lines))[0]!;
      if (line.facts.kind !== "sheet_product") throw new Error("not a sheet line");
      return line.facts.data.layoutMode;
    };
    expect(layoutOf({})).toBe("bleed");
    expect(layoutOf({ workshopLayout: "butt" })).toBe("butt");
    expect(layoutOf({ workshopLayout: "butt", workshopCut: "purcell" })).toBeUndefined();
    const a = lineHistorySummary(makeLine({ id: "pc-1", productType: "postcard", businessCardLineData: data }))!;
    const b = lineHistorySummary(makeLine({ id: "pc-1", productType: "postcard", businessCardLineData: data, workshopLayout: "butt" }))!;
    expect(b.optionsKey).toBe(a.optionsKey);
  });
});

// ─── One «UV» section (owner, 2026-12-17): full coverage of the split ─────────

describe("one «UV» section: where every kind of line goes", () => {
  const uvFacts = (data: Record<string, unknown>): LineFacts =>
    ({ kind: "uv", data: { source: "stock", quantity: 1, zones: [], ...data } }) as unknown as LineFacts;
  const nbFacts = (transfer: boolean): LineFacts =>
    ({ kind: "notebook", data: { sku: "NB", quantity: 1, ...(transfer ? { transfer: true } : {}) } }) as unknown as LineFacts;
  const sublFacts = (categoryCode: string | null): LineFacts =>
    ({ kind: "sublimation", data: { variantId: "v", itemName: "x", categoryCode, quantity: 1, fileCount: 0 } }) as unknown as LineFacts;

  it.each([
    // UV-DTF: by the item the film goes on.
    ["UV-DTF notebook", "notebook", nbFacts(true), "uv_print", "uv_dtf_notebook"],
    ["UV-DTF mug", "uv_print", uvFacts({ transfer: true, categoryCode: "mugs" }), "uv_print", "uv_dtf_mug"],
    ["UV-DTF stickers", "uv_print", uvFacts({ transfer: true, source: "stickers" }), "uv_print", "uv_dtf_sticker"],
    ["UV-DTF client item", "uv_print", uvFacts({ transfer: true, source: "client" }), "uv_print", "uv_dtf_other"],
    ["UV-DTF bottle", "uv_print", uvFacts({ transfer: true, categoryCode: "bottles" }), "uv_print", "uv_dtf_other"],
    ["UV-DTF pen (not «Ручки»)", "uv_print", uvFacts({ transfer: true, categoryCode: "pens" }), "uv_print", "uv_dtf_other"],
    ["UV-DTF thermos (not «Термосы»)", "uv_print", uvFacts({ transfer: true, thermos: true }), "uv_print", "uv_dtf_other"],
    // Direct UV.
    ["direct notebook", "notebook", nbFacts(false), "uv_print", "notebook"],
    ["thermos", "uv_print", uvFacts({ thermos: true, categoryCode: "thermoses" }), "uv_print", "thermos"],
    ["gift set thermos", "uv_print", uvFacts({ giftSetItem: true }), "uv_print", "thermos"],
    ["pen product", "pen", { kind: "pen", data: { sku: "P", quantity: 1 } } as unknown as LineFacts, "uv_print", "pen"],
    ["UV on a stock pen", "uv_print", uvFacts({ categoryCode: "pens" }), "uv_print", "pen"],
    ["UV mug", "uv_print", uvFacts({ categoryCode: "mugs" }), "uv_print", "mug"],
    ["UV bottle", "uv_print", uvFacts({ categoryCode: "bottles" }), "uv_print", "other"],
    ["UV client item", "uv_print", uvFacts({ source: "client" }), "uv_print", "other"],
    // Sublimation.
    ["sublimation mug line", "mug", { kind: "mug", data: { sku: "M", quantity: 1 } } as unknown as LineFacts, "sublimation_print", "mug"],
    ["sublimation on a stock mug", "sublimation_print", sublFacts("mugs"), "sublimation_print", "mug"],
    ["sublimation pillow", "sublimation_print", sublFacts("pillows"), "sublimation_print", "other"],
  ] as const)("%s → %s / %s", (_name, pt, facts, section, sub) => {
    expect(boardSectionKey(pt, facts)).toBe(section);
    expect(boardSubcategoryKey(facts)).toBe(sub);
  });

  const { buildUvLineData } = uvModules;
  const ink = { ...CATALOG.inkCosts, uvDtfFilmPerMeterMdl: 19.8 };
  const zone = { id: "z1", placement: "front" as const, widthCm: 8, heightCm: 8, whiteLayers: 2, varnish: true, primer: false };
  const MUG = { ...PEN, id: "12345678-1234-4234-8234-0000000000cc", categoryCode: "mugs", sku: "MC001" };
  const stickersLine = buildUvLineData({ source: "stickers", technique: "transfer", quantity: 2, zones: [zone] }, "retail", {
    item: null,
    settings: CATALOG.settings,
    inkCosts: ink,
  });
  const dtfMugLine = buildUvLineData({ source: "stock", technique: "transfer", variantId: MUG.id, quantity: 3, zones: [zone] }, "retail", {
    item: MUG,
    settings: CATALOG.settings,
    inkCosts: ink,
  });
  const nbFile = file("nbf", "nb", 4, { fileName: "cover.pdf" });
  const dtfNbFile = file("dtff", "nbdtf", 2, { fileName: "spiral.pdf" });
  const mugFile = file("mf", "sublmug", 5, { fileName: "mug.png" });
  // Three orders: what a search by number leaves on the board.
  const stickersOrder = makeOrder({
    id: "o-st",
    orderNumber: 10,
    orderLines: [makeLine({ id: "st", productType: "uv_print", uvLineData: stickersLine })],
  });
  const filmOrder = makeOrder({
    id: "o-film",
    orderNumber: 11,
    orderLines: [
      makeLine({
        id: "nbdtf",
        productType: "notebook",
        notebookProductSnapshot: { ...notebookSnap("LEYNAX"), uvDtf: true, printWidthCm: 12, printHeightCm: 18 },
        files: [dtfNbFile],
      }),
      makeLine({ id: "dtfmug", sortOrder: 1, productType: "uv_print", uvLineData: dtfMugLine }),
    ],
    files: [dtfNbFile],
  });
  const directOrder = makeOrder({
    id: "o-direct",
    orderNumber: 12,
    orderLines: [
      makeLine({ id: "nb", productType: "notebook", notebookProductSnapshot: notebookSnap("NB-BLK-A5"), files: [nbFile] }),
      makeLine({
        id: "uvpen",
        sortOrder: 1,
        productType: "uv_print",
        uvLineData: buildUvLineData({ source: "stock", variantId: PEN.id, quantity: 4, zones: [{ ...zone, whiteLayers: 1 }] }, "retail", {
          item: PEN,
          settings: CATALOG.settings,
          inkCosts: CATALOG.inkCosts,
        }),
      }),
      makeLine({ id: "sublmug", sortOrder: 2, productType: "mug", mugProductSnapshot: mugSnap("MUG-YLW-330"), files: [mugFile] }),
    ],
    files: [nbFile, mugFile],
  });

  it("block, subcategory and section totals add up; film metres only on UV-DTF", () => {
    const sections = groupLines([stickersOrder, filmOrder, directOrder]);
    expect(sections.map((s) => s.key)).toEqual(["uv_print", "sublimation_print"]);
    const uv = sections[0]!;
    const subs = uv.subcategories!;
    expect(subs.map((c) => c.key)).toEqual(["uv_dtf_notebook", "uv_dtf_mug", "uv_dtf_sticker", "notebook", "pen"]);
    // Section = sum of subcategories (lines, pieces); orders counted once.
    expect(uv.totals.lineCount).toBe(subs.reduce((n, c) => n + c.totals.lineCount, 0));
    expect(uv.totals.totalQty).toBe(subs.reduce((n, c) => n + c.totals.totalQty, 0));
    expect(uv.totals).toMatchObject({ lineCount: 5, orderCount: 3 });
    expect(uv.totals.totalLinearMeters).toBeUndefined();
    // UV-DTF block = its three subcategories; metres add up; direct ones have none.
    const dtfSubs = subs.slice(0, 3);
    expect(uv.uvDtf!.totals).toMatchObject({ lineCount: 3, orderCount: 2 });
    expect(uv.uvDtf!.totals.totalQty).toBe(dtfSubs.reduce((n, c) => n + c.totals.totalQty, 0));
    expect(uv.uvDtf!.totals.totalLinearMeters).toBeCloseTo(
      dtfSubs.reduce((m, c) => m + (c.totals.totalLinearMeters ?? 0), 0),
      6,
    );
    for (const c of dtfSubs) expect(c.totals.totalLinearMeters).toBeGreaterThan(0);
    for (const c of subs.slice(3)) expect(c.totals.totalLinearMeters).toBeUndefined();
    expect(subs[2]!.totals.totalLinearMeters).toBeCloseTo(stickersLine.consumption.filmMeters ?? 0, 6);
    // Every line exactly once on the whole board.
    const all = sections.flatMap((s) => s.groups.flatMap((g) => g.lines.map((l) => l.orderLineId)));
    expect(all.sort()).toEqual(["dtfmug", "nb", "nbdtf", "st", "sublmug", "uvpen"]);
  });

  it("a search that leaves fewer orders hides the empty subcategories and the block", () => {
    const onlyStickers = groupLines([stickersOrder]);
    expect(onlyStickers.map((s) => s.key)).toEqual(["uv_print"]);
    expect(onlyStickers[0]!.subcategories!.map((c) => c.key)).toEqual(["uv_dtf_sticker"]);
    expect(onlyStickers[0]!.uvDtf!.totals.lineCount).toBe(1);
    const onlyDirect = groupLines([directOrder]);
    expect(onlyDirect.find((s) => s.key === "uv_print")!.subcategories!.map((c) => c.key)).toEqual(["notebook", "pen"]);
    expect(onlyDirect.find((s) => s.key === "uv_print")!.uvDtf).toBeUndefined();
    expect(groupLines([])).toEqual([]);
  });

  it("«Собрать» batchers take only their own lines: no UV-DTF notebooks, no UV-DTF mugs", () => {
    const sections = groupLines([stickersOrder, filmOrder, directOrder]);
    const uv = sections.find((s) => s.key === "uv_print")!;
    const subl = sections.find((s) => s.key === "sublimation_print")!;
    // Notebook sheets: the direct notebook only (4 covers), never the spiral UV-DTF one.
    const notebooks = subcategorySection(uv, "notebook", "notebook", "notebook")!;
    const nbTiles = flattenNotebookSectionTiles(notebooks);
    expect(new Set(nbTiles.map((t) => t.orderLineId))).toEqual(new Set(["nb"]));
    expect(nbTiles).toHaveLength(4);
    expect(subcategorySection(uv, "mug", "mug", "mug")).toBeNull();
    // Mug sheets and their re-read before print (`runMugSectionBatch`): the sublimation mug only.
    const mugs = subcategorySection(subl, "mug", "mug", "mug")!;
    expect(new Set(freshMugTiles(mugs).map((t) => t.orderLineId))).toEqual(new Set(["sublmug"]));
    expect(freshMugTiles(mugs)).toHaveLength(5);
    // The UV-DTF mug sits in «UV» only.
    expect(uv.subcategories!.find((c) => c.key === "uv_dtf_mug")!.groups.flatMap((g) => g.lines.map((l) => l.orderLineId))).toEqual(["dtfmug"]);
  });
});

describe("sticker pack of mixed sizes on the board", () => {
  it("lays the pack out from its files: every page with each sticker's file, the sheets of the mixed layout", () => {
    const sizes = [
      { id: "a", w: 100, h: 90, copies: 42 },
      { id: "b", w: 70, h: 110, copies: 16 },
      { id: "c", w: 90, h: 130, copies: 16 },
    ];
    const built = buildStickerSheetLineData({
      paperSnapshot: { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never,
      avgPaperCostPerSheet: null,
      shape: "rect",
      widthMm: 100,
      heightMm: 90,
      cut: true,
      format: "A3+",
      quantityMode: "pieces",
      quantity: 74,
      customerType: "retail",
      pooled: true,
      designs: sizes.map((d) => ({ widthMm: d.w, heightMm: d.h, copies: d.copies })),
    });
    if (!built.ok) throw new Error(built.code);
    const files = sizes.map((d) =>
      file(d.id, "st", d.copies, { fileName: `${d.id}.png`, paperType: "business_card_front", stickerWidthMm: d.w, stickerHeightMm: d.h }),
    );
    const sections = groupLines([
      makeOrder({ orderLines: [makeLine({ id: "st", productType: "sticker_sheet", businessCardLineData: built.data })], files }),
    ]);
    const line = sections.flatMap((s) => s.groups.flatMap((g) => g.lines))[0]!;
    expect(line.facts.kind).toBe("sheet_product");
    const st = line.facts.kind === "sheet_product" ? line.facts.data.sticker : undefined;
    expect(st?.mixedSizes).toBe(true);
    expect(st?.printSheets).toBe(8);
    expect(st?.mixedPages).toHaveLength(8);
    expect(st?.mixedPages?.flat()).toHaveLength(74);
    expect(st?.perSheetChanged).toBe(false);
    expect(st?.summaryRu).toBe("A3+ · прямоугольник · разные размеры: 10×9 см ×42 · 7×11 ×16 · 9×13 ×16 · с резкой");
  });
});

describe("sticker pack «листов» on the board (prod #12112)", () => {
  it("one design per A4 half, 10 pages, sheets per file and «по листам» in the summary", () => {
    const sizes = [
      { id: "a", d: 30, copies: 230 },
      { id: "b", d: 40, copies: 120 },
      { id: "c", d: 40, copies: 120 },
      { id: "d", d: 30, copies: 230 },
    ];
    const built = buildStickerSheetLineData({
      paperSnapshot: { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never,
      avgPaperCostPerSheet: null,
      shape: "circle",
      widthMm: 30,
      heightMm: 30,
      cut: true,
      format: "A4+",
      quantityMode: "sheets",
      quantity: 700,
      customerType: "retail",
      pooled: true,
      designs: sizes.map((x) => ({ widthMm: x.d, heightMm: x.d, copies: x.copies })),
    });
    if (!built.ok) throw new Error(built.code);
    const files = sizes.map((x, i) =>
      file(x.id, "st", x.copies, { fileName: `${i + 1}.png`, paperType: "business_card_front", stickerWidthMm: x.d, stickerHeightMm: x.d }),
    );
    const sections = groupLines([
      makeOrder({ orderLines: [makeLine({ id: "st", productType: "sticker_sheet", businessCardLineData: built.data })], files }),
    ]);
    const line = sections.flatMap((s) => s.groups.flatMap((g) => g.lines))[0]!;
    const st = line.facts.kind === "sheet_product" ? line.facts.data.sticker : undefined;
    expect(st?.bySheets).toBe(true);
    expect(st?.printSheets).toBe(20);
    expect(st?.pages).toBe(10);
    expect(st?.mixedPages).toHaveLength(10);
    expect(st?.designSheets?.map((x) => x.sheets)).toEqual([5, 5, 5, 5]);
    expect(st?.summaryRu).toContain("по листам");
    for (const page of st!.mixedPages!) {
      const top = new Set(page.filter((p) => p.yMm < 210).map((p) => p.fileId));
      const bottom = new Set(page.filter((p) => p.yMm >= 210).map((p) => p.fileId));
      expect(top.size).toBe(1);
      expect(bottom.size).toBe(1);
    }
  });
});

describe("banner eyelets for the layout marks", () => {
  const lfBase = lfLineData("BANNER MATT 1.37*30m", 200, 100, 1, 2) as Record<string, unknown>;
  const finishing = computeLfFinishing({ eyelets: { mode: "spacing", spacingCm: 50 } }, 200, 100, 1)!;
  const factsOf = (data: unknown) => {
    const line = makeLine({ id: "lf", productType: "large_format_print", largeFormatLineData: data as never });
    const [section] = groupLines([makeOrder({ id: "o", orderNumber: 1, productType: "large_format_print", orderLines: [line] })]);
    return section!.groups[0]!.lines[0]!.facts.data as unknown as Record<string, unknown>;
  };

  it("on the line facts as ordered; absent without eyelets", () => {
    expect(factsOf({ ...lfBase, finishing }).eyelets).toEqual({ eyelets: { mode: "spacing", spacingCm: 50 }, countPerPiece: 12 });
    expect(factsOf(lfBase)).not.toHaveProperty("eyelets");
  });

  it("no white field only when the finishing says neither hem nor pocket", () => {
    const of = (input: LfFinishingInput) => factsOf({ ...lfBase, finishing: computeLfFinishing(input, 200, 100, 1)! });
    const tile = (facts: Record<string, unknown>) => lineLayoutBorderCm(facts as never);
    expect(tile(of({ eyelets: { mode: "corners" } }))).toBe(0);
    expect(tile(of({ hem: true, eyelets: { mode: "corners" } }))).toBe(4);
    expect(tile(of({ hem: true }))).toBe(4);
    expect(tile(of({ pockets: ["top"] }))).toBe(4);
    expect(tile(of({ pockets: ["top"], eyelets: { mode: "corners" } }))).toBe(4);
    expect(tile(factsOf(lfBase))).toBe(4);
    // Asked, nothing ordered: no field, and nothing to do on the board.
    const nothing = factsOf({ ...lfBase, noFinishing: true });
    expect(tile(nothing)).toBe(0);
    expect(nothing).not.toHaveProperty("extrasRu");
    expect(nothing).not.toHaveProperty("eyelets");
  });
});
