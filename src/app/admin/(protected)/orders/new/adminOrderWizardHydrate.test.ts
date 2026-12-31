import { describe, expect, it } from "vitest";
import {
  isLfFileBatchLine,
  LF_CUT_ROWS_MAX_FILES,
  lfPackLineIds,
  wizardLineZoneIds,
  wizardRowFilesForLine,
  type LfPackLine,
} from "./adminOrderWizardHydrate";
import { UV_LINE_DATA_VERSION } from "@/lib/uv/types";
import { buildStickerSheetLineData, stickerFileSizeColumns, stickerPerSheetOf } from "@/lib/stickerSheet/stickerSheet";
import { stickerDraftFromLineData, stickerDraftLineInput, stickerDraftSizeMm } from "@/lib/stickerSheet/stickerSheetDraft";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import { pooledCopiesFromSheets, pooledSheetsFromStored, pooledSizesFromStored } from "./stickerPooledRow";

const front = { id: "bbbb", paperType: "business_card_front" } as const;
const back = { id: "aaaa", paperType: "business_card_back" } as const;

describe("wizardRowFilesForLine", () => {
  it("restores a double-sided business-card run as one row", () => {
    const { rowFiles, businessCardBack } = wizardRowFilesForLine(
      "business_card",
      [front, back],
    );
    expect(rowFiles).toEqual([front]);
    expect(businessCardBack).toEqual(back);
  });

  it("restores a single-sided run as one row with no reverse", () => {
    expect(wizardRowFilesForLine("business_card", [front])).toEqual({
      rowFiles: [front],
      businessCardBack: null,
    });
  });

  it("restores a double-sided flyer run as one row", () => {
    expect(wizardRowFilesForLine("flyer", [back, front])).toEqual({
      rowFiles: [front],
      businessCardBack: back,
    });
  });

  it("keeps a row per file for every other product", () => {
    const a = { id: "a", paperType: "A4" };
    const b = { id: "b", paperType: "A4" };
    expect(wizardRowFilesForLine("paper_print", [a, b])).toEqual({
      rowFiles: [a, b],
      businessCardBack: null,
    });
  });

  it("still yields one row for cards saved before the side tags existed", () => {
    const first = { id: "aaaa", paperType: null };
    const second = { id: "bbbb", paperType: null };
    expect(wizardRowFilesForLine("business_card", [first, second])).toEqual({
      rowFiles: [first],
      businessCardBack: second,
    });
  });

  describe("DTF on apparel", () => {
    const zones = ["z1", "z2"];

    it("restores a two-zone line as one row with the second zone's file alongside", () => {
      const front = { id: "f", paperType: "dtf:z1" };
      const back = { id: "b", paperType: "dtf:z2" };
      expect(wizardRowFilesForLine("dtf_apparel", [back, front], { zoneIds: zones })).toEqual({
        rowFiles: [front],
        businessCardBack: null,
        zoneFiles: [{ zoneId: "z2", file: back }],
        rowZoneId: "z1",
      });
    });

    it("keeps the row file's own zone when no file is on the first zone", () => {
      const back = { id: "b", paperType: "dtf:z2" };
      const untagged = { id: "u", paperType: null };
      expect(wizardRowFilesForLine("dtf_apparel", [back, untagged], { zoneIds: zones })).toEqual({
        rowFiles: [back],
        businessCardBack: null,
        zoneFiles: [{ zoneId: "z1", file: untagged }],
        rowZoneId: "z2",
      });
    });

    it("fills a zone without a file with an untagged extra file", () => {
      const front = { id: "f", paperType: "dtf:z1" };
      const legacy = { id: "l", paperType: null };
      const r = wizardRowFilesForLine("dtf_apparel", [front, legacy], { zoneIds: zones });
      expect(r.rowFiles).toEqual([front]);
      expect(r.zoneFiles).toEqual([{ zoneId: "z2", file: legacy }]);
    });

    it("keeps extra files as their own rows once every zone has a file", () => {
      const front = { id: "f", paperType: "dtf:z1" };
      const extra = { id: "x", paperType: "dtf:z1" };
      const legacy = { id: "l", paperType: null };
      const r = wizardRowFilesForLine("dtf_apparel", [front, extra, legacy], { zoneIds: ["z1"] });
      expect(r.rowFiles).toEqual([front, extra, legacy]);
      expect(r.zoneFiles).toEqual([]);
    });

    it("keeps one row per file when the zones are unknown", () => {
      const a = { id: "a", paperType: "dtf:z1" };
      const b = { id: "b", paperType: "dtf:z2" };
      expect(wizardRowFilesForLine("dtf_apparel", [a, b])).toEqual({ rowFiles: [a, b], businessCardBack: null });
    });
  });

  describe("UV", () => {
    const zones = ["z1", "z2"];

    it("restores a two-side mug line as one row with the second side's file alongside", () => {
      const side1 = { id: "a", paperType: "uv:z1" };
      const side2 = { id: "b", paperType: "uv:z2" };
      expect(wizardRowFilesForLine("uv_print", [side2, side1], { zoneIds: zones })).toEqual({
        rowFiles: [side1],
        businessCardBack: null,
        zoneFiles: [{ zoneId: "z2", file: side2 }],
        rowZoneId: "z1",
      });
    });

    it("does not read DTF tags on a UV line", () => {
      const a = { id: "a", paperType: "uv:z1" };
      const b = { id: "b", paperType: "dtf:z1" };
      const r = wizardRowFilesForLine("uv_print", [a, b], { zoneIds: ["z1"] });
      expect(r.rowFiles).toEqual([a, b]);
      expect(r.zoneFiles).toEqual([]);
    });
  });
});

describe("wizardLineZoneIds", () => {
  const uvLineData = (zoneIds: string[]) => ({
    version: UV_LINE_DATA_VERSION,
    source: "stock",
    quantity: 1,
    zones: zoneIds.map((id) => ({ id, whiteLayers: 1 })),
    consumption: {},
    pricing: {},
    costs: {},
  });

  it("gives a UV line's zones", () => {
    expect(wizardLineZoneIds({ productType: "uv_print", uvLineData: uvLineData(["z1", "z2"]) })).toEqual(["z1", "z2"]);
  });

  it("keeps a ready gift set one row per print place", () => {
    // A ready set's UV line holds the set's places (thermos, notebook…) as zones, a file each.
    const line = { productType: "uv_print", setGroupId: "set-1", uvLineData: uvLineData(["thermos", "notebook"]) };
    const zoneIds = wizardLineZoneIds(line);
    expect(zoneIds).toEqual([]);
    const thermos = { id: "t", paperType: "uv:thermos" };
    const notebook = { id: "n", paperType: "uv:notebook" };
    expect(wizardRowFilesForLine(line.productType, [thermos, notebook], { zoneIds })).toEqual({
      rowFiles: [thermos, notebook],
      businessCardBack: null,
    });
  });

  it("is empty for other products and unreadable data", () => {
    expect(wizardLineZoneIds({ productType: "paper_print" })).toEqual([]);
    expect(wizardLineZoneIds({ productType: "uv_print", uvLineData: null })).toEqual([]);
  });

  it("a two-sided pillow comes back as one row with its back file; one-sided lines have no sides", () => {
    const pillow = (sides?: 2) => ({
      productType: "sublimation_print",
      sublimationLineData: {
        version: 1,
        item: { variantId: "v" },
        quantity: 2,
        ...(sides ? { sides } : {}),
        consumption: {},
        pricing: {},
        costs: {},
      },
    });
    expect(wizardLineZoneIds(pillow())).toEqual([]);
    const zoneIds = wizardLineZoneIds(pillow(2));
    expect(zoneIds).toEqual(["front", "back"]);
    const back = { id: "b", paperType: "sublimation:back" };
    const front = { id: "a", paperType: "sublimation:front" };
    expect(wizardRowFilesForLine("sublimation_print", [back, front], { zoneIds })).toMatchObject({
      rowFiles: [front],
      rowZoneId: "front",
      zoneFiles: [{ zoneId: "back", file: back }],
    });
    // As before: a one-sided line with several files is one row per file.
    const plain = [{ id: "1", paperType: "sublimation" }, { id: "2", paperType: "sublimation" }];
    expect(wizardRowFilesForLine("sublimation_print", plain).rowFiles).toEqual(plain);
  });
});

describe("large-format «Пакет файлов» lines", () => {
  const lf = (name: string, copies = 1) => ({ id: name, fileName: name, paperType: "large_format", copies });

  it("detects a file batch: several files, one print each, quantity = files", () => {
    expect(isLfFileBatchLine("large_format_print", 3, [lf("a"), lf("b"), lf("c")])).toBe(true);
    expect(isLfFileBatchLine("large_format_print", 4, [lf("a"), lf("b"), lf("c")])).toBe(false);
    expect(isLfFileBatchLine("large_format_print", 3, [lf("a"), lf("b", 2)])).toBe(false);
    expect(isLfFileBatchLine("large_format_print", 1, [lf("a")])).toBe(false);
    expect(isLfFileBatchLine("paper_print", 2, [lf("a"), lf("b")])).toBe(false);
  });

  it("keeps every file on one row in natural order", () => {
    const files = [lf("s10.png"), lf("s2.png"), lf("s1.png")];
    const out = wizardRowFilesForLine("large_format_print", files, { lfFileBatch: true });
    expect(out.rowFiles.map((f) => f.id)).toEqual(["s1.png"]);
    expect(out.lfBatchFiles?.map((f) => f.id)).toEqual(["s1.png", "s2.png", "s10.png"]);
    // Without the flag: one row per file, as before.
    expect(wizardRowFilesForLine("large_format_print", files).rowFiles).toHaveLength(3);
  });
});

describe("lfPackLineIds: which large-format lines open as one «Пакет файлов» row", () => {
  const lf = (id: string, copies: number[], over: Partial<LfPackLine> = {}): LfPackLine => ({
    id,
    productType: "large_format_print",
    quantity: copies.reduce((a, b) => a + b, 0),
    files: copies.map((c) => ({ copies: c })),
    cut: true,
    keepWhole: false,
    rows: copies.length,
    ...over,
  });
  const ones = (n: number): number[] => Array.from({ length: n }, () => 1);
  const packs = (lines: LfPackLine[], maxRows = 50): string[] => [...lfPackLineIds(lines, maxRows)];

  it("a cut line of up to 10 files opens as one row per file, also with 1 copy each; a larger one stays a pack", () => {
    expect(LF_CUT_ROWS_MAX_FILES).toBe(10);
    expect(packs([lf("L", ones(3))])).toEqual([]);
    expect(packs([lf("L", ones(10))])).toEqual([]);
    expect(packs([lf("L", ones(11))])).toEqual(["L"]);
    // Files with their own copies have always been rows of their own.
    expect(packs([lf("L", [60, 40])])).toEqual([]);
    expect(packs([lf("L", [2, ...ones(11)])])).toEqual([]);
    expect(packs([lf("L", [7])])).toEqual([]);
  });

  it("without the cut: a stored pack stays a pack, whatever its size", () => {
    expect(packs([lf("L", ones(3), { cut: false })])).toEqual(["L"]);
    expect(packs([lf("L", ones(30), { cut: false })])).toEqual(["L"]);
    // An old line with other copies keeps a row per file.
    expect(packs([lf("L", [2, 3], { cut: false })])).toEqual([]);
    expect(packs([lf("P", ones(3), { productType: "paper_print", cut: false })])).toEqual([]);
  });

  it("a cut line whose rows would not be one line again (its own price) stays a pack", () => {
    expect(packs([lf("L", ones(3), { keepWhole: true }), lf("M", ones(3))])).toEqual(["L"]);
    expect(packs([lf("L", [2, 3], { keepWhole: true })])).toEqual(["L"]);
  });

  it("rows never take the order over the limit: the lines there is no room for stay packs", () => {
    const paper = (n: number): LfPackLine => lf("P", ones(n), { productType: "paper_print", cut: false });
    expect(packs([paper(40), lf("A", ones(10))])).toEqual([]);
    expect(packs([paper(41), lf("A", ones(10))])).toEqual(["A"]);
    // The packs count too; a smaller line after a large one may still fit.
    expect(packs([paper(40), lf("U", ones(3), { cut: false }), lf("A", ones(9)), lf("B", ones(2))])).toEqual(["U", "A"]);
    expect(packs([paper(45), lf("A", [2, 3, 4, 5, 6, 7])])).toEqual(["A"]);
    expect(packs([paper(60), lf("A", ones(3))])).toEqual(["A"]);
  });
});

describe("wizardRowFilesForLine · pooled stickers", () => {
  const f = (id: string, fileName: string) => ({ id, fileName, paperType: "business_card_front" });
  it("a pooled sticker line is one row holding every file in print order (even one file)", () => {
    const files = [f("1", "m10.jpg"), f("2", "m2.jpg"), f("3", "a.png")];
    const r = wizardRowFilesForLine("sticker_sheet", files, { stickerPooled: true });
    expect(r.lfBatchFiles?.map((x) => x.fileName)).toEqual(["a.png", "m2.jpg", "m10.jpg"]);
    expect(r.rowFiles.map((x) => x.id)).toEqual(["3"]);
    expect(r.businessCardBack).toBeNull();
    expect(wizardRowFilesForLine("sticker_sheet", [files[0]!], { stickerPooled: true }).lfBatchFiles).toHaveLength(1);
  });
  it("a non-pooled sticker line keeps today's single front row", () => {
    const r = wizardRowFilesForLine("sticker_sheet", [f("1", "a.png")]);
    expect(r.lfBatchFiles).toBeUndefined();
    expect(r.rowFiles.map((x) => x.id)).toEqual(["1"]);
  });
});

describe("pooled stickers of mixed sizes: edit round trip", () => {
  it("reopens every design with its own size and saves the same line again (sizes, sheets, file columns)", () => {
    const paper = { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never;
    const designs = [
      { name: "m1.png", w: 100, h: 90, copies: 21 },
      { name: "m2.png", w: 100, h: 90, copies: 21 },
      { name: "s1.png", w: 70, h: 110, copies: 16 },
      { name: "t1.png", w: 90, h: 130, copies: 16 },
    ];
    const built = buildStickerSheetLineData({
      paperSnapshot: paper,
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
      designs: designs.map((d) => ({ widthMm: d.w, heightMm: d.h, copies: d.copies })),
    });
    if (!built.ok) throw new Error(built.code);
    // As stored: the files carry their own size (`stickerFileSizeColumns`).
    const stored = designs.map((d, i) => ({
      id: `f${i}`,
      fileName: d.name,
      paperType: "business_card_front",
      copies: d.copies,
      ...stickerFileSizeColumns(built.data, { widthMm: d.w, heightMm: d.h }),
    }));
    const data = parseBusinessCardLineData(JSON.parse(JSON.stringify(built.data)))!;
    const rows = wizardRowFilesForLine("sticker_sheet", [...stored].reverse(), { stickerPooled: data.stickerSheet?.pooled === true });
    const draft = stickerDraftFromLineData(data)!;
    const rowSize = stickerDraftSizeMm(draft);
    const own = pooledSizesFromStored(rows.lfBatchFiles!, rowSize);
    // The row size is the main one; the others keep theirs.
    expect(own).toEqual([null, null, { widthMm: 70, heightMm: 110 }, { widthMm: 90, heightMm: 130 }]);
    // Re-save as the wizard sends it: each file's own size (null = the row's).
    const again = buildStickerSheetLineData({
      paperSnapshot: paper,
      avgPaperCostPerSheet: null,
      shape: draft.shape,
      widthMm: rowSize!.widthMm,
      heightMm: rowSize!.heightMm,
      cut: draft.cut,
      format: draft.format,
      quantityMode: "pieces",
      quantity: 74,
      customerType: "retail",
      pooled: draft.pooled,
      designs: rows.lfBatchFiles!.map((f, i) => ({ widthMm: own[i]?.widthMm, heightMm: own[i]?.heightMm, copies: f.copies })),
    });
    if (!again.ok) throw new Error(again.code);
    expect(again.data.sheetsUsed).toBe(built.data.sheetsUsed);
    expect(again.data.stickerSheet?.sizes).toEqual(built.data.stickerSheet?.sizes);
    expect(rows.lfBatchFiles!.map((f, i) => stickerFileSizeColumns(again.data, own[i]))).toEqual(
      rows.lfBatchFiles!.map((f) => ({ stickerWidthMm: f.stickerWidthMm, stickerHeightMm: f.stickerHeightMm })),
    );
  });
});

describe("sticker pack «листов» (prod #12112): edit round trip", () => {
  it("reopens «листов» with 5 / 5 / 5 / 5 sheets and saves the same line again (pieces, sheets, 400 lei)", () => {
    const paper = { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never;
    const designs = [
      { name: "stickere_3x3_cm_taiere_contur_5_foi_A4.png", d: 30, copies: 230 },
      { name: "stickere_3x3_cm_taiere_conttur_5_foi_A4.png", d: 30, copies: 230 },
      { name: "stickere_4x4_cm_taiere_contur_5_foi_A4.png", d: 40, copies: 120 },
      { name: "stickere_4x4_cm_taiere_conttur_5_foi_A4.png", d: 40, copies: 120 },
    ];
    const buildFrom = (copies: number[]) =>
      buildStickerSheetLineData({
        paperSnapshot: paper,
        avgPaperCostPerSheet: null,
        shape: "circle",
        widthMm: 30,
        heightMm: 30,
        cut: true,
        format: "A4+",
        quantityMode: "sheets",
        quantity: copies.reduce((s2, c) => s2 + c, 0),
        customerType: "retail",
        pooled: true,
        designs: designs.map((x, i) => ({ widthMm: x.d, heightMm: x.d, copies: copies[i]! })),
      });
    const built = buildFrom(designs.map((x) => x.copies));
    if (!built.ok) throw new Error(built.code);
    expect(built.data.totalSellPriceMdl).toBe(400);
    const stored = designs.map((x, i) => ({
      id: `f${i}`,
      fileName: x.name,
      paperType: "business_card_front",
      copies: built.designCopies![i]!,
      ...stickerFileSizeColumns(built.data, { widthMm: x.d, heightMm: x.d }),
    }));
    const data = parseBusinessCardLineData(JSON.parse(JSON.stringify(built.data)))!;
    const rows = wizardRowFilesForLine("sticker_sheet", [...stored].reverse(), { stickerPooled: data.stickerSheet?.pooled === true });
    const files = rows.lfBatchFiles!;
    expect(files.map((f) => f.id)).toEqual(["f1", "f0", "f3", "f2"]);
    const draft = stickerDraftFromLineData(data)!;
    expect([draft.pooled, draft.packBySheets, draft.format]).toEqual([true, true, "A4+"]);
    const rowSize = stickerDraftSizeMm(draft);
    const own = pooledSizesFromStored(files, rowSize);
    const perSheet = (i: number) => {
      const size = own[i] ?? rowSize!;
      return stickerPerSheetOf({ format: draft.format, shape: draft.shape, cut: draft.cut, marginMm: 5, gapMm: 3, widthMm: size.widthMm, heightMm: size.heightMm });
    };
    const sheets = pooledSheetsFromStored(files, perSheet);
    expect(sheets).toEqual([5, 5, 5, 5]);
    // Saved again: the same pieces per file, the same line.
    const copies = pooledCopiesFromSheets(sheets, perSheet);
    expect(copies).toEqual(files.map((f) => f.copies));
    expect(stickerDraftLineInput(draft, { trimWidthCm: 3, trimHeightCm: 3 }).quantityMode).toBe("sheets");
    const again = buildFrom([230, 230, 120, 120]);
    if (!again.ok) throw new Error(again.code);
    expect([again.data.sheetsUsed, again.data.quantity, again.data.totalSellPriceMdl]).toEqual([20, 700, 400]);
  });
});

