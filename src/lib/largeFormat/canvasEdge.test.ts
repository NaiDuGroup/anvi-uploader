/**
 * «Край холста» through the order code: validated, stored on canvas lines only
 * (and only as «white»), kept / changed / dropped by an edit, free of charge,
 * visible to the board, the layout tiles and the order history.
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

import { applyStoredLinePricesToResolved, buildAdminOrderUpdateLineInputs } from "@/lib/adminOrderUpdateHelpers";
import { toDealerEditLine } from "@/lib/dealerOrderEditView";
import { getDictionary } from "@/lib/i18n";
import { dealerEditStructureLines } from "@/lib/orderCreate/dealerOrderModify";
import { resolveOrderLines } from "@/lib/orderCreate/orderLines";
import { diffOrderEdit, parseOrderEditChanges, type OrderHistorySnapshot } from "@/lib/orderEditDiff";
import { orderLineHistorySnapshot } from "@/lib/orderEditSnapshot";
import { describeOrderChanges } from "@/lib/orderHistoryChanges";
import { describeHistoryEntry } from "@/lib/orderHistoryFormat";
import { storedLinePriceStillApplies } from "@/lib/orderLines/lineSpecKey";
import { adminOrderLineSchema, cabinetOrderLineSchema, dealerOrderUpdateSchema, dealerWizardOrderSchema, type AdminOrderLineInput } from "@/lib/validations";
import { canvasEdgeTileMargins, lfLineCanvasEdge, withLfCanvasEdge } from "./canvasEdge";
import { prepareTiles } from "./layoutTiles";
import { lfLineSummaryPartsFromRaw } from "./lfLineSummaryLabel";
import { applyLfSheetPoolToLineData } from "./lfSheetPool";
import { LF_TEST_ROLL_ID } from "./lfTestFixtures";
import type { LargeFormatLineData } from "./types";
import { groupLines } from "@/lib/workshopBoard/groupLines";

const CANVAS = LF_TEST_ROLL_ID["Panza din bumbac 1.07*20m"]!;
const BANNER = LF_TEST_ROLL_ID["BANNER MATT 1.37*50m"]!;
const FILE = { fileName: "a.png", fileUrl: "uploads/a.png", copies: 1, color: "color" as const, paperType: "large_format" };

function line(over: Record<string, unknown> = {}): AdminOrderLineInput {
  return adminOrderLineSchema.parse({
    productType: "large_format_print",
    largeFormatMaterialId: CANVAS,
    printWidthCm: 60,
    printHeightCm: 40,
    quantity: 1,
    customerType: "dealer",
    files: [FILE],
    ...over,
  });
}
const dataOf = (r: { largeFormatExtras?: { largeFormatLineData: unknown } }) =>
  r.largeFormatExtras!.largeFormatLineData as unknown as LargeFormatLineData;
const resolve = async (...lines: AdminOrderLineInput[]) => (await resolveOrderLines(lines)).resolved.map(dataOf);

const orderWith = (data: LargeFormatLineData, materialId = CANVAS) =>
  ({
    id: "o-1",
    files: [],
    orderLines: [
      { id: "11111111-1111-4111-8111-111111111111", productType: "large_format_print", largeFormatMaterialId: materialId, largeFormatLineData: data, files: [] },
    ],
  }) as never;

async function edit(stored: LargeFormatLineData, over: Record<string, unknown>) {
  const inputs = buildAdminOrderUpdateLineInputs(orderWith(stored), {
    lines: [{ orderLineId: "11111111-1111-4111-8111-111111111111", productType: "large_format_print", files: [FILE], ...over }],
  } as never);
  return resolve(...inputs);
}

describe("create", () => {
  it("stores only «white», and only on canvas", async () => {
    const [white] = await resolve(line({ canvasEdge: "white" }));
    expect(white!.canvasEdge).toBe("white");
    expect(white!.galleryWrapCm).toBe(4);
    for (const l of [line(), line({ canvasEdge: "mirror" }), line({ largeFormatMaterialId: BANNER, canvasEdge: "white" })]) {
      expect((await resolve(l))[0]).not.toHaveProperty("canvasEdge");
    }
  });

  it("also on lines packed together, each with its own edge", async () => {
    const all = await resolve(line({ canvasEdge: "white" }), line({ printWidthCm: 30 }), line({ printWidthCm: 50, canvasEdge: "white" }));
    expect(all.map((d) => d.canvasEdge)).toEqual(["white", undefined, "white"]);
  });

  it("price, metres and layout are the same for both", async () => {
    const [mirror] = await resolve(line());
    const [white] = await resolve(line({ canvasEdge: "white" }));
    expect(withLfCanvasEdge(white!, "mirror")).toEqual(mirror);
  });

  it("refuses an unknown value", () => {
    expect(() => line({ canvasEdge: "black" })).toThrow();
    const l = { ...line({ canvasEdge: "white" }), customerType: undefined };
    expect(dealerWizardOrderSchema.parse({ lines: [l] }).lines[0]!.canvasEdge).toBe("white");
    expect(cabinetOrderLineSchema.parse(l).canvasEdge).toBe("white");
  });
});

describe("edit", () => {
  it("keeps the stored edge when the payload says nothing, takes the sent one", async () => {
    const [white] = await resolve(line({ canvasEdge: "white" }));
    expect((await edit(white!, {}))[0]!.canvasEdge).toBe("white");
    expect((await edit(white!, { canvasEdge: "mirror" }))[0]).not.toHaveProperty("canvasEdge");
    const [mirror] = await resolve(line());
    expect((await edit(mirror!, { canvasEdge: "white" }))[0]!.canvasEdge).toBe("white");
  });

  it("another material forgets it, even when the payload still carries it", async () => {
    const [white] = await resolve(line({ canvasEdge: "white" }));
    expect((await edit(white!, { largeFormatMaterialId: BANNER }))[0]).not.toHaveProperty("canvasEdge");
    expect((await edit(white!, { largeFormatMaterialId: BANNER, canvasEdge: "white" }))[0]).not.toHaveProperty("canvasEdge");
  });

  it("the dealer's edit form gets it back, without figures", async () => {
    const [white] = await resolve(line({ canvasEdge: "white" }));
    const view = toDealerEditLine({ id: "l", sortOrder: 0, productType: "large_format_print", files: [], largeFormatLineData: white } as never);
    expect(view.largeFormatLineData).toMatchObject({ canvasEdge: "white" });
  });

  it("dealer: a new edge alone keeps the price the studio set by hand", async () => {
    const [mirror] = await resolve(line());
    const stored = { ...mirror!, totalSellPrice: 777, manualTotalSellPriceMdl: 777 } as LargeFormatLineData;
    const order = orderWith(stored);
    const input = dealerOrderUpdateSchema.parse({
      lines: [{ orderLineId: "11111111-1111-4111-8111-111111111111", productType: "large_format_print", largeFormatMaterialId: CANVAS, printWidthCm: 60, printHeightCm: 40, quantity: 1, canvasEdge: "white", files: [FILE] }],
    });
    const run = async (lines: typeof input.lines) => {
      const structure = dealerEditStructureLines(order, lines);
      const { resolved } = await resolveOrderLines(buildAdminOrderUpdateLineInputs(order, { lines: structure }));
      applyStoredLinePricesToResolved(order, structure, resolved, { dealerEdit: true });
      return dataOf(resolved[0]!);
    };
    const edited = await run(input.lines);
    expect(edited.canvasEdge).toBe("white");
    expect(edited.totalSellPrice).toBe(777);
    // A new size is a new price.
    expect((await run([{ ...input.lines[0]!, printWidthCm: 70 }])).totalSellPrice).not.toBe(777);

    const src = (d: LargeFormatLineData) => ({ productType: "large_format_print", files: [], largeFormatLineData: d });
    expect(storedLinePriceStillApplies(src(withLfCanvasEdge(mirror!, "white")), src(mirror!), "lineTotal")).toBe(true);
  });

  it("a confirmed sheet pool keeps it", async () => {
    const [white] = await resolve(line({ canvasEdge: "white" }));
    const pooled = applyLfSheetPoolToLineData(white!, {
      poolId: "p", poolSheets: 1, naiveSheets: 2, orderNumbers: [1], lineCount: 2, ownSheets: 1, shareSheets: 0.5, stockSheets: 0.5, confirmedAt: "x", confirmedById: null,
    });
    expect(pooled.canvasEdge).toBe("white");
  });
});

describe("history", () => {
  const snapshot = (d: LargeFormatLineData): OrderHistorySnapshot => ({
    lines: [orderLineHistorySnapshot({ id: "l", productType: "large_format_print", largeFormatLineData: d, files: [] } as never)],
    price: 1, phone: "1", clientId: null, clientName: null, notes: null,
  });

  it("names the edge in a sentence, and only the edge", async () => {
    const [mirror] = await resolve(line());
    const white = withLfCanvasEdge(mirror!, "white");
    const changes = diffOrderEdit(snapshot(mirror!), snapshot(white));
    expect(changes).toMatchObject([{ kind: "line_canvas_edge", to: "white" }]);
    expect(parseOrderEditChanges({ changes })).toHaveLength(1);
    expect(describeOrderChanges(changes, getDictionary("ru"))).toMatchObject([
      { kind: "changed", rows: [{ note: expect.stringMatching(/Panza/), value: "край холста теперь белый" }] },
    ]);
    expect(describeOrderChanges(changes, getDictionary("ro"))[0]!.rows[0]!.value).toBe("marginea pânzei e acum albă");
    expect(diffOrderEdit(snapshot(white), snapshot(mirror!))).toMatchObject([{ kind: "line_canvas_edge", to: "mirror" }]);
    expect(diffOrderEdit(snapshot(white), snapshot(white))).toEqual([]);
    // Together with a new size both are told.
    expect(diffOrderEdit(snapshot(mirror!), snapshot({ ...white, printWidthCm: 70 }))).toMatchObject([
      { kind: "line_canvas_edge" },
      { kind: "line_options", params: [{ key: "size", from: "60×40", to: "70×40" }] },
    ]);
  });

  it("the workshop's switch reads as a sentence", () => {
    const entry = { id: "1", action: "line_canvas_edge", field: "canvasEdge", oldValue: "mirror", newValue: "white", metadata: { lineCode: "#12.1/2" }, createdAt: "", userName: "V", userRole: "workshop" };
    expect(describeHistoryEntry(entry, getDictionary("ru")).text).toBe("сменил(а) край холста в позиции #12.1/2: белый");
  });
});

describe("board, lists and layout tiles", () => {
  it("board facts and the list summary", async () => {
    const [white, mirror, banner] = [
      (await resolve(line({ canvasEdge: "white", quantity: 2 })))[0]!,
      (await resolve(line()))[0]!,
      (await resolve(line({ largeFormatMaterialId: BANNER })))[0]!,
    ];
    expect([white, mirror, banner].map(lfLineCanvasEdge)).toEqual(["white", "mirror", null]);
    expect(lfLineCanvasEdge({ ...banner, canvasEdge: "white" })).toBeNull();
    expect(lfLineSummaryPartsFromRaw(white)!.canvasEdge).toBe("white");
    expect(lfLineSummaryPartsFromRaw(mirror)).not.toHaveProperty("canvasEdge");

    const raw = (id: string, n: number, d: LargeFormatLineData) => ({
      id, orderNumber: n, phone: "", clientName: null, status: "SENT_TO_WORKSHOP", isPrio: false, unreadCommentCount: 0, commentCount: 0,
      createdAt: "2026-12-14T00:00:00Z", notes: null, files: [], productType: "large_format_print", createdByName: null, sentToWorkshopByName: null,
      orderLines: [{ id: `l-${id}`, sortOrder: 0, productType: "large_format_print", mugProductSnapshot: null, notebookProductSnapshot: null, penProductSnapshot: null, largeFormatLineData: d, files: [] }],
    });
    const sections = groupLines([raw("a", 1, white), raw("b", 2, mirror)]);
    const lines = sections[0]!.groups[0]!.lines;
    const tiles = prepareTiles(lines, new Map(), true);
    expect(tiles.map((t) => t.canvasEdge).sort()).toEqual(["mirror", "white", "white"]);
    // Same footprint whatever the edge.
    expect(new Set(tiles.map((t) => `${t.widthCm}x${t.heightCm} ${t.galleryWrapCm} ${t.borderCm}`))).toEqual(new Set(["68x48 4 0"]));
  });

  it("splits the PDF margins tile by tile; none without a wrap", () => {
    const m = canvasEdgeTileMargins(["a", "b", "c"], 4, (id) => (id === "b" ? "white" : id === "a" ? "mirror" : null));
    expect([...m.galleryWrapCmByTileId!]).toEqual([["a", 4], ["c", 4]]);
    expect([...m.whiteEdgeCmByTileId!]).toEqual([["b", 4]]);
    expect(canvasEdgeTileMargins(["a"], 0, () => "white")).toEqual({});
  });
});
