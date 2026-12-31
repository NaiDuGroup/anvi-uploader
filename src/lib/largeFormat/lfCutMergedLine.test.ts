/**
 * «Резка по контуру» with several artworks on ONE line (owner decision 2026-12):
 * A × 60 + B × 40 of a 10×3.5 cm sticker is one 100-piece line — the cut fee /
 * minimum once, the files keep their copies, the board plans 60 A + 40 B.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", async () => {
  const { lfTestDb } = await import("./lfTestFixtures");
  return { prisma: lfTestDb(), HEAVY_TX_OPTIONS: {} };
});
vi.mock("@/lib/accounting/accountingSettings", async () => {
  const { LF_TEST_PRODUCTION_COSTS } = await import("./lfTestFixtures");
  return { getOrCreateAccountingSettings: vi.fn(async () => ({ productionCosts: LF_TEST_PRODUCTION_COSTS })) };
});
vi.mock("@/lib/stock/unified/printers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/stock/unified/printers")>()),
  printerInkCostPerMl: vi.fn(async () => 0.617),
}));

import { expandToOneFilePerLine } from "@/lib/adminOrderCreateHelpers";
import { assertCutLinesNotStarted, buildAdminOrderUpdateLineInputs, resolveLinesForAdminOrderUpdate } from "@/lib/adminOrderUpdateHelpers";
import { dealerEditStructureLines } from "@/lib/orderCreate/dealerOrderModify";
import { resolveOrderLines } from "@/lib/orderCreate/orderLines";
import { parseProductionCostsJson } from "@/lib/accounting/types";
import {
  createAdminOrderSchema,
  dealerOrderUpdateSchema,
  updateAdminOrderSchema,
  type AdminOrderLineInput,
  type UpdateAdminOrderInput,
} from "@/lib/validations";
import { lfContourCutPiecePerimeterMm, quoteLfContourCut } from "./lfContourCut";
import { cutFrameTilesFromLines, cutFramesForLine, planCutFrames } from "./lfCutFrames";
import type { LargeFormatLineData } from "./types";

const cut = { enabled: true as const, shape: "rounded" as const, radiusMm: 3, outline: false };
const fileA = { fileName: "A.png", fileUrl: "x/A.png", copies: 60, color: "color" as const, paperType: "large_format" };
const fileB = { fileName: "B.png", fileUrl: "x/B.png", copies: 40, color: "color" as const, paperType: "large_format" };

function line(over: Record<string, unknown>): AdminOrderLineInput {
  return {
    productType: "large_format_print",
    materialFamilyKey: "ORACAL MATT",
    printWidthCm: 10,
    printHeightCm: 3.5,
    quantity: 100,
    customerType: "retail",
    lfSizePresetId: null,
    contourCut: cut,
    files: [fileA, fileB],
    ...over,
  } as AdminOrderLineInput;
}

const dataOf = (r: { largeFormatExtras?: { largeFormatLineData: unknown } }) =>
  r.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;

describe("expandToOneFilePerLine: a cut line keeps all its files", () => {
  it("A60 + B40 with a cut → one line, quantity 100, files keep their copies", () => {
    const out = expandToOneFilePerLine([line({})]);
    expect(out).toHaveLength(1);
    expect(out[0]!.quantity).toBe(100);
    expect(out[0]!.files.map((f) => f.copies)).toEqual([60, 40]);
  });

  it("without a cut (or cut cleared with null) the row still splits per file (quantity = copies)", () => {
    for (const over of [{ contourCut: undefined }, { contourCut: null }]) {
      const out = expandToOneFilePerLine([line({ ...over, quantity: 60 })]);
      expect(out.map((l) => l.quantity)).toEqual([60, 40]);
      expect(out.map((l) => l.files.length)).toEqual([1, 1]);
    }
  });

  it("keepWhole (dealer edit of a stored cut line) keeps a line without a cut field whole", () => {
    const l = line({ contourCut: undefined });
    expect(expandToOneFilePerLine([l], () => true)).toHaveLength(1);
  });
});

describe("validation of a multi-file cut line", () => {
  const base = { phone: "+37369123456", customerName: "Test" };
  it("quantity must be the sum of the files' copies", () => {
    const ok = createAdminOrderSchema.safeParse({ ...base, lines: [line({})] });
    expect(ok.success, JSON.stringify(ok.error?.issues)).toBe(true);
    const bad = createAdminOrderSchema.safeParse({ ...base, lines: [line({ quantity: 60 })] });
    expect(bad.success).toBe(false);
    expect(bad.error!.issues.map((i) => i.message)).toContain("lf_cut_files_quantity");
  });

  it("update: every file states its copies", () => {
    const res = updateAdminOrderSchema.safeParse({
      ...base,
      lines: [
        {
          orderLineId: "00000000-0000-4000-8000-000000000001",
          ...line({ files: [{ fileId: "00000000-0000-4000-8000-0000000000aa", copies: 60 }, { fileId: "00000000-0000-4000-8000-0000000000bb" }] }),
        },
      ],
    });
    expect(res.success).toBe(false);
    expect(res.error!.issues.map((i) => i.message)).toContain("lf_cut_files_copies");
  });
});

describe("validation: the same stored file twice on a multi-file LF line", () => {
  const base = { phone: "+37369123456", customerName: "Test" };
  const fid = "00000000-0000-4000-8000-0000000000aa";
  it("staff update rejects [{A,60},{A,40}] (would drop B)", () => {
    const res = updateAdminOrderSchema.safeParse({
      ...base,
      lines: [
        {
          orderLineId: "00000000-0000-4000-8000-000000000001",
          ...line({ files: [{ fileId: fid, copies: 60 }, { fileId: fid, copies: 40 }] }),
        },
      ],
    });
    expect(res.success).toBe(false);
    expect(res.error!.issues.map((i) => i.message)).toContain("lf_files_duplicate");
  });

  it("dealer update rejects it too; distinct ids pass", () => {
    const mk = (ids: string[]) =>
      dealerOrderUpdateSchema.safeParse({
        lines: [
          {
            orderLineId: "00000000-0000-4000-8000-000000000001",
            productType: "large_format_print",
            materialFamilyKey: "ORACAL MATT",
            printWidthCm: 10,
            printHeightCm: 3.5,
            quantity: 100,
            files: ids.map((fileId, k) => ({ fileId, copies: k === 0 ? 60 : 40 })),
          },
        ],
      });
    const bad = mk([fid, fid]);
    expect(bad.success).toBe(false);
    expect(bad.error!.issues.map((i) => i.message)).toContain("lf_files_duplicate");
    const ok = mk([fid, "00000000-0000-4000-8000-0000000000bb"]);
    expect(ok.success, JSON.stringify(ok.error?.issues)).toBe(true);
  });
});

describe("price: the cut fee / minimum is charged once", () => {
  const prod = parseProductionCostsJson({});
  const perPieceM = lfContourCutPiecePerimeterMm(100, 35, cut) / 1000;

  it("retail: one line of 100 = 2 frames, fee max(50, 2×20 + 100×perimeter×1.5); two lines (60 + 40) paid 50 + 50", async () => {
    expect(cutFramesForLine(100, 35, 100)).toBe(2);
    const expectedFee = Math.max(50, Math.round(2 * 20 + 100 * perPieceM * 1.5));
    expect(expectedFee).toBe(79); // 2 × 20 + 26.0 m × 1.5
    const q = quoteLfContourCut({ printWidthCm: 10, printHeightCm: 3.5, quantity: 100, customerType: "retail", input: cut, prod })!;
    expect(q.feeMdl).toBe(expectedFee);

    const merged = await resolveOrderLines(expandToOneFilePerLine([line({})]));
    expect(merged.resolved).toHaveLength(1);
    const m = dataOf(merged.resolved[0]!);
    expect(m.quantity).toBe(100);
    expect(m.contourCut).toMatchObject({ frames: 2, feeMdl: 79 });

    const split = await resolveOrderLines([line({ quantity: 60, files: [fileA] }), line({ quantity: 40, files: [fileB] })]);
    const fees = split.resolved.map((r) => dataOf(r).contourCut!.feeMdl);
    expect(fees).toEqual([50, 50]);
    const splitTotal = split.resolved.reduce((s, r) => s + dataOf(r).totalSellPrice, 0);
    expect(m.totalSellPrice).toBeLessThan(splitTotal);
    console.info(`[cut merge] retail merged ${m.totalSellPrice} (fee ${m.contourCut!.feeMdl}) vs split ${splitTotal} (fees ${fees.join("+")})`);
  });

  it("dealer: fee max(35, 2×13 + 100×perimeter×1) once", async () => {
    const expectedFee = Math.max(35, Math.round(2 * 13 + 100 * perPieceM * 1));
    const merged = await resolveOrderLines(expandToOneFilePerLine([line({ customerType: "dealer" })]));
    const m = dataOf(merged.resolved[0]!);
    expect(m.contourCut?.feeMdl).toBe(expectedFee);
    const split = await resolveOrderLines([
      line({ customerType: "dealer", quantity: 60, files: [fileA] }),
      line({ customerType: "dealer", quantity: 40, files: [fileB] }),
    ]);
    expect(split.resolved.map((r) => dataOf(r).contourCut!.feeMdl)).toEqual([35, 35]);
    console.info(`[cut merge] dealer merged fee ${m.contourCut!.feeMdl} total ${m.totalSellPrice}`);
  });

  it("unchanged edit (files by id with their copies, quantity 100) keeps the total", async () => {
    const { resolved } = await resolveOrderLines(expandToOneFilePerLine([line({})]));
    const data = dataOf(resolved[0]!);
    const dbFile = (id: string, f: typeof fileA) => ({
      id,
      orderId: "o-1",
      orderLineId: "l-1",
      fileName: f.fileName,
      fileUrl: f.fileUrl,
      copies: f.copies,
      color: "color",
      paperType: "large_format",
      pageCount: null,
    });
    const order = {
      id: "o-1",
      files: [dbFile("a", fileA), dbFile("b", fileB)],
      orderLines: [
        {
          id: "l-1",
          productType: "large_format_print",
          largeFormatMaterialId: resolved[0]!.largeFormatExtras!.largeFormatMaterialId,
          largeFormatLineData: data,
          files: [],
        },
      ],
    } as never;
    const patch = {
      phone: "+37369123456",
      lines: [
        {
          orderLineId: "l-1",
          productType: "large_format_print",
          materialFamilyKey: "ORACAL MATT",
          printWidthCm: 10,
          printHeightCm: 3.5,
          quantity: 100,
          customerType: "retail",
          contourCut: cut,
          files: [
            { fileId: "a", copies: 60 },
            { fileId: "b", copies: 40 },
          ],
        },
      ],
    } as unknown as UpdateAdminOrderInput;
    const kept = await resolveLinesForAdminOrderUpdate(order, { ...patch, lines: expandToOneFilePerLine(patch.lines) });
    expect(kept).toHaveLength(1);
    expect(dataOf(kept[0]!).totalSellPrice).toBe(data.totalSellPrice);
    expect(dataOf(kept[0]!).contourCut?.feeMdl).toBe(79);
  });
});

describe("edit: the files of several stored lines on one cut line (#12559)", () => {
  /** An order of `count` plain 30×30 lines, one file each, on the workshop's list as `status`. */
  const orderOf = (count: number, status: (n: number) => string = () => "WAITING") =>
    ({
      id: "o-1",
      files: [],
      orderLines: Array.from({ length: count }, (_, i) => ({
        id: `l-${i + 1}`,
        productType: "large_format_print",
        productionStatus: status(i + 1),
        largeFormatLineData: { quantity: 1 },
        files: [
          {
            id: `f-${i + 1}`,
            orderId: "o-1",
            orderLineId: `l-${i + 1}`,
            fileName: `${i + 1}.png`,
            fileUrl: `x/${i + 1}.png`,
            copies: 1,
            color: "color",
            paperType: "large_format",
            pageCount: null,
          },
        ],
      })),
    }) as never;
  /** The wizard's payload: `files` on line `id`. */
  const cutLine = (id: string, files: number[]) => ({
    orderLineId: id,
    ...line({ printWidthCm: 30, printHeightCm: 30, quantity: files.length, files: files.map((n) => ({ fileId: `f-${n}`, copies: 1 })) }),
  });
  const save = async (count: number, lines: unknown[]) => {
    const patch = { phone: "+37369123456", lines } as unknown as UpdateAdminOrderInput;
    return resolveLinesForAdminOrderUpdate(orderOf(count), { ...patch, lines: expandToOneFilePerLine(patch.lines) });
  };

  it("one line keeps every file; 6 pieces cost 200, 7 cost 284 — as six lines of their own 900", async () => {
    const six = await save(6, [cutLine("l-1", [1, 2, 3, 4, 5, 6])]);
    expect(six).toHaveLength(1);
    expect(six[0]!.input.files.map((f) => f.fileUrl)).toEqual(["x/1.png", "x/2.png", "x/3.png", "x/4.png", "x/5.png", "x/6.png"]);
    expect(dataOf(six[0]!).totalSellPrice).toBe(200);
    expect(dataOf((await save(7, [cutLine("l-1", [1, 2, 3, 4, 5, 6, 7])]))[0]!).totalSellPrice).toBe(284);

    const apart = await save(6, [1, 2, 3, 4, 5, 6].map((n) => cutLine(`l-${n}`, [n])));
    expect(apart.map((r) => dataOf(r).totalSellPrice)).toEqual([150, 150, 150, 150, 150, 150]);
  });

  it("refused when either line has started meanwhile; lines that keep their own files always pass", () => {
    const merged = [cutLine("l-1", [1, 2])] as unknown as UpdateAdminOrderInput["lines"];
    expect(() => assertCutLinesNotStarted(orderOf(2), merged)).not.toThrow();
    for (const status of ["PRINTING", "DONE", "NEEDS_LAYOUT"]) {
      for (const started of [1, 2]) {
        const order = orderOf(2, (n) => (n === started ? status : "WAITING"));
        expect(() => assertCutLinesNotStarted(order, merged), `${status} ${started}`).toThrow("lf_cut_lines_started");
      }
    }
    const own = [cutLine("l-1", [1]), cutLine("l-2", [2])] as unknown as UpdateAdminOrderInput["lines"];
    expect(() => assertCutLinesNotStarted(orderOf(2, () => "PRINTING"), own)).not.toThrow();
    // Files put on a plain line, or on a new one, are not a merged cut line.
    const plain = [{ ...merged[0]!, contourCut: null }, { ...merged[0]!, orderLineId: undefined }];
    expect(() => assertCutLinesNotStarted(orderOf(2, () => "PRINTING"), plain)).not.toThrow();
  });

  it("a new file on a cut line whose work started meanwhile is refused too", () => {
    const withNew = (own: number[], added: number, over: Record<string, unknown> = {}) =>
      [
        {
          ...cutLine("l-1", own),
          files: [
            ...own.map((n) => ({ fileId: `f-${n}`, copies: 1 })),
            ...Array.from({ length: added }, (_, k) => ({ fileName: `n${k}.png`, fileUrl: `x/n${k}.png`, copies: 1 })),
          ],
          ...over,
        },
      ] as unknown as UpdateAdminOrderInput["lines"];
    const at = (status: string) => orderOf(1, () => status);
    expect(() => assertCutLinesNotStarted(at("WAITING"), withNew([1], 1))).not.toThrow();
    for (const status of ["PRINTING", "DONE"]) {
      expect(() => assertCutLinesNotStarted(at(status), withNew([1], 1)), status).toThrow("lf_cut_lines_started");
      // The old file may be printed already: a new one in its place is a new piece.
      expect(() => assertCutLinesNotStarted(at(status), withNew([], 1)), status).toThrow("lf_cut_lines_started");
      // Not a cut line any more, or a line of its own: nothing is hidden from the workshop.
      expect(() => assertCutLinesNotStarted(at(status), withNew([1], 1, { contourCut: null }))).not.toThrow();
      expect(() => assertCutLinesNotStarted(at(status), withNew([], 1, { orderLineId: undefined }))).not.toThrow();
    }
    // «Нужен макет»: a new file in place of the wrong one is the fix it waits for, one more is not.
    expect(() => assertCutLinesNotStarted(at("NEEDS_LAYOUT"), withNew([], 1))).not.toThrow();
    expect(() => assertCutLinesNotStarted(at("NEEDS_LAYOUT"), withNew([1], 1))).toThrow("lf_cut_lines_started");
    expect(() => assertCutLinesNotStarted(at("NEEDS_LAYOUT"), withNew([], 2))).toThrow("lf_cut_lines_started");
  });
});

describe("dealer edit: the cut the form sends is the cut that is saved", () => {
  const stored = { printWidthCm: 30, printHeightCm: 30, materialSnapshot: {} };
  /** A stored cut line l-1 of A × 2, B × 1, C × 1 and a stored uncut pack l-2 of 3 files. */
  const order = {
    id: "o-1",
    files: [],
    orderLines: [
      {
        id: "l-1",
        productType: "large_format_print",
        largeFormatLineData: { ...stored, quantity: 4, contourCut: { enabled: true, shape: "rounded", radiusMm: 3, outline: false } },
        files: [
          { id: "a", copies: 2 },
          { id: "b", copies: 1 },
          { id: "c", copies: 1 },
        ],
      },
      {
        id: "l-2",
        productType: "large_format_print",
        largeFormatLineData: { ...stored, quantity: 3 },
        files: ["p", "q", "r"].map((id) => ({ id, copies: 1 })),
      },
    ],
  } as never;
  const sent = (over: Record<string, unknown>, files: [string, number?][]) => ({
    productType: "large_format_print",
    materialFamilyKey: "ORACAL MATT",
    printWidthCm: 30,
    printHeightCm: 30,
    quantity: files.reduce((n, [, c]) => n + (c ?? 1), 0),
    files: files.map(([fileId, copies]) => ({ fileId, ...(copies != null ? { copies } : {}) })),
    ...over,
  });
  /** Every saved line: its id, the shape of its cut, its files and copies; the pieces always add up. */
  const saved = (lines: unknown[]) =>
    dealerEditStructureLines(order, lines as never).map((l) => {
      const files = l.files as { fileId: string; copies?: number }[];
      expect(l.quantity, JSON.stringify(l)).toBe(files.reduce((n, f) => n + (f.copies ?? 0), 0));
      return [l.orderLineId ?? "new", l.contourCut ? l.contourCut.shape : null, files.map((f) => `${f.fileId}${f.copies}`).join(" ")];
    });
  const circle = { enabled: true, shape: "circle", outline: false };

  it("null: the cut is off, every file a line of its own with its pieces", () => {
    expect(saved([sent({ orderLineId: "l-1", contourCut: null }, [["a", 2], ["b", 1], ["c", 1]])])).toEqual([
      ["l-1", null, "a2"],
      ["new", null, "b1"],
      ["new", null, "c1"],
    ]);
    // The wizard: a row, a line. Files that name no copies are the stored ones.
    expect(saved([sent({ orderLineId: "l-1", contourCut: null, quantity: 4 }, [["a"], ["b"], ["c"]])]).map((l) => l[2])).toEqual(["a2", "b1", "c1"]);
  });

  it("a row split off the line has the cut its own fields say: none, another shape, the same", () => {
    expect(
      saved([
        sent({ orderLineId: "l-1", contourCut: { ...circle, shape: "rounded" } }, [["a", 2]]),
        sent({ contourCut: null }, [["b", 1]]),
        sent({ contourCut: circle }, [["c", 1]]),
      ]),
    ).toEqual([
      ["l-1", "rounded", "a2"],
      ["new", null, "b1"],
      ["new", "circle", "c1"],
    ]);
  });

  it("another shape for the whole line stays one line", () => {
    expect(saved([sent({ orderLineId: "l-1", contourCut: circle }, [["a", 2], ["b", 1], ["c", 1]])])).toEqual([["l-1", "circle", "a2 b1 c1"]]);
  });

  it("no cut field (a client that does not know it): the stored cut stays, also on a row split off", () => {
    expect(saved([sent({ orderLineId: "l-1" }, [["a", 2], ["b", 1]]), sent({}, [["c", 1]])])).toEqual([
      ["l-1", "rounded", "a2 b1"],
      ["new", "rounded", "c1"],
    ]);
    expect(saved([sent({ orderLineId: "l-1", quantity: 1 }, [["a"], ["b"], ["c"]])])).toEqual([["l-1", "rounded", "a2 b1 c1"]]);
  });

  it("a studio «Пакет файлов» saved as it is stays one line; with other copies it is a line per file", () => {
    expect(saved([sent({ orderLineId: "l-2", contourCut: null }, [["p", 1], ["q", 1], ["r", 1]])])).toEqual([["l-2", null, "p1 q1 r1"]]);
    expect(saved([sent({ orderLineId: "l-2", contourCut: null }, [["p", 2], ["q", 1]])])).toEqual([
      ["l-2", null, "p2"],
      ["new", null, "q1"],
    ]);
  });
});

describe("dealer edit: resizing one artwork of a merged cut line", () => {
  it("→ 2 lines, both with the stored cut, dealer rates, files with their copies", async () => {
    const { resolved } = await resolveOrderLines(expandToOneFilePerLine([line({ customerType: "dealer" })]));
    const data = dataOf(resolved[0]!);
    const dbFile = (id: string, f: typeof fileA) => ({
      id,
      orderId: "o-1",
      orderLineId: "l-1",
      fileName: f.fileName,
      fileUrl: f.fileUrl,
      copies: f.copies,
      color: "color",
      paperType: "large_format",
      pageCount: null,
    });
    const files = [dbFile("a", fileA), dbFile("b", fileB)];
    const order = {
      id: "o-1",
      files: [],
      orderLines: [
        {
          id: "l-1",
          productType: "large_format_print",
          largeFormatMaterialId: resolved[0]!.largeFormatExtras!.largeFormatMaterialId,
          largeFormatLineData: data,
          files,
        },
      ],
    } as never;
    // Dealer payload (no cut, no tier): A stays on the stored line, B resized → a new line.
    const dealerLines = [
      {
        orderLineId: "l-1",
        productType: "large_format_print",
        materialFamilyKey: "ORACAL MATT",
        printWidthCm: 10,
        printHeightCm: 3.5,
        quantity: 60,
        files: [{ fileId: "a", copies: 60 }],
      },
      {
        productType: "large_format_print",
        materialFamilyKey: "ORACAL MATT",
        printWidthCm: 12,
        printHeightCm: 3.5,
        quantity: 40,
        files: [{ fileId: "b", copies: 40 }],
      },
    ] as never;
    const structure = dealerEditStructureLines(order, dealerLines);
    expect(structure).toHaveLength(2);
    expect(structure.every((l) => l.customerType === "dealer")).toBe(true);
    expect(structure[1]!.contourCut).toEqual(cut);
    const inputs = buildAdminOrderUpdateLineInputs(order, { lines: structure });
    const out = await resolveOrderLines(inputs);
    expect(out.resolved).toHaveLength(2);
    const d = out.resolved.map(dataOf);
    expect(d.map((x) => x.customerType)).toEqual(["dealer", "dealer"]);
    expect(d.map((x) => x.quantity)).toEqual([60, 40]);
    expect(d.map((x) => x.printWidthCm)).toEqual([10, 12]);
    expect(d.every((x) => x.contourCut != null && x.contourCut.shape === "rounded")).toBe(true);
    // Dealer cut rates: minimum 35 per line.
    expect(d.map((x) => x.contourCut!.feeMdl)).toEqual([35, 35]);
    expect(inputs.map((l) => l.files.map((f) => [f.fileName, f.copies]))).toEqual([
      [["A.png", 60]],
      [["B.png", 40]],
    ]);
  });

  it("a NEW line from files of a non-cut line never gets a cut", () => {
    const order = {
      id: "o-1",
      files: [],
      orderLines: [
        {
          id: "l-2",
          productType: "large_format_print",
          largeFormatLineData: { quantity: 1 },
          files: [{ id: "z", orderLineId: "l-2" }],
        },
      ],
    } as never;
    const out = dealerEditStructureLines(order, [
      { productType: "large_format_print", quantity: 1, files: [{ fileId: "z", copies: 1 }] },
    ] as never);
    expect(out[0]!.contourCut).toBeUndefined();
    expect(out[0]!.customerType).toBe("dealer");
  });
});

describe("board planner: the line's files by their copies", () => {
  it("A60 + B40 (quantity 100) → 60 A tiles + 40 B tiles on 2 frames", () => {
    const tiles = cutFrameTilesFromLines([
      {
        orderLineId: "l-1",
        orderNumber: 1,
        lineIndex: 0,
        widthMm: 100,
        heightMm: 35,
        quantity: 100,
        files: [
          { id: "fa", fileName: "A.png", copies: 60 },
          { id: "fb", fileName: "B.png", copies: 40 },
        ],
      },
    ]);
    expect(tiles.filter((t) => t.fileId === "fa")).toHaveLength(60);
    expect(tiles.filter((t) => t.fileId === "fb")).toHaveLength(40);
    const plan = planCutFrames(tiles);
    expect(plan.frames).toHaveLength(2);
    const placed = plan.frames.flatMap((f) => f.placements);
    expect(placed).toHaveLength(100);
    expect(placed.filter((p) => p.fileId === "fa")).toHaveLength(60);
    expect(placed.filter((p) => p.fileId === "fb")).toHaveLength(40);
    expect(plan.unplacedTileIds).toEqual([]);
  });
});
