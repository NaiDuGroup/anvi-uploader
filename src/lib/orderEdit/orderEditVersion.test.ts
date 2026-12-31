import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { applyLfSheetPoolToLineData } from "@/lib/largeFormat/lfSheetPool";
import type { LargeFormatLineData } from "@/lib/largeFormat/types";
import {
  orderEditVersion,
  orderEditVersionMatches,
  parseOrderEditVersion,
  type OrderEditVersionRow,
} from "./orderEditVersion";

type Line = OrderEditVersionRow["orderLines"][number];
type File = Line["files"][number];

const file = (id: string, over: Partial<File> = {}): File => ({
  id,
  fileUrl: `uploads/${id}.png`,
  copies: 1,
  color: "color",
  paperType: null,
  stickerWidthMm: null,
  stickerHeightMm: null,
  ...over,
});

const line = (id: string, over: Partial<Line> = {}): Line => ({
  id,
  sortOrder: 0,
  productType: "mug",
  stockVariantId: "variant-1",
  mugProductId: null,
  mugLayoutData: { templateId: "text_photo", text: "Ana" },
  notebookProductId: null,
  notebookLayoutData: null,
  penProductId: null,
  penLayoutData: null,
  largeFormatLineData: null,
  businessCardLineData: null,
  dtfLineData: null,
  uvLineData: null,
  sublimationLineData: null,
  customItemData: null,
  shopLineData: null,
  manualUnitPriceMdl: null,
  setGroupId: null,
  setData: null,
  files: [file("f1")],
  ...over,
});

const order = (over: Partial<OrderEditVersionRow> = {}): OrderEditVersionRow => ({
  status: "SENT_TO_WORKSHOP",
  phone: "+37369000001",
  clientId: null,
  clientName: "Ana",
  notes: null,
  price: new Prisma.Decimal("150.00"),
  isPrio: false,
  urgencyByDealerAt: null,
  urgencyFee: null,
  orderLines: [line("a"), line("b", { sortOrder: 1, files: [file("f2")] })],
  ...over,
});

const SHEET_LINE = {
  materialSnapshot: { id: "m1", name: "VATMAN A1", materialForm: "sheet", costPerSheetMdl: 10 },
  printWidthCm: 20,
  printHeightCm: 30,
  quantity: 4,
  customerType: "retail",
  calculatedLinearMeters: 0,
  materialCost: 20,
  materialSellPrice: 60,
  printSellPrice: 0,
  totalSellPrice: 60,
  estimatedProfit: 40,
  materialPurchaseCostMdl: 20,
  totalDirectCostMdl: 20,
  marginPercent: 66.67,
  usefulAreaSqm: 0.24,
  writtenOffAreaSqm: 1.04,
  materialEfficiencyPct: 23,
} as unknown as LargeFormatLineData;
const lfOrder = (data: unknown, over: Partial<Line> = {}): OrderEditVersionRow =>
  order({ orderLines: [line("a", { productType: "large_format_print", stockVariantId: null, mugLayoutData: null, largeFormatLineData: data as Prisma.JsonObject, ...over })] });

/** Does a form opened on `before` still know the order `after`? */
function same(before: OrderEditVersionRow, after: OrderEditVersionRow): boolean {
  return orderEditVersionMatches(after, parseOrderEditVersion(orderEditVersion(before, "log-1"))!);
}
const withLine = (over: Partial<Line>): OrderEditVersionRow => {
  const o = order();
  return { ...o, orderLines: [{ ...o.orderLines[0]!, ...over }, o.orderLines[1]!] };
};

describe("orderEditVersion: what is somebody's edit", () => {
  it.each<[string, OrderEditVersionRow]>([
    ["phone", order({ phone: "+37369000002" })],
    ["client", order({ clientId: "c1" })],
    ["client name", order({ clientName: "Maria" })],
    ["notes", order({ notes: "call first" })],
    ["price", order({ price: new Prisma.Decimal("150.50") })],
    ["price removed", order({ price: null })],
    ["staff urgency on", order({ isPrio: true })],
    ["dealer urgency on", order({ isPrio: true, urgencyByDealerAt: new Date(), urgencyFee: new Prisma.Decimal(50) })],
    ["line added", order({ orderLines: [...order().orderLines, line("c", { sortOrder: 2 })] })],
    ["line removed", order({ orderLines: [line("a")] })],
    ["lines swapped", order({ orderLines: [line("a", { sortOrder: 1 }), line("b", { sortOrder: 0, files: [file("f2")] })] })],
    ["another mug", withLine({ stockVariantId: "variant-2" })],
    ["text of the mug", withLine({ mugLayoutData: { templateId: "text_photo", text: "Maria" } })],
    ["manual line price", withLine({ manualUnitPriceMdl: 90 })],
    ["put into a set", withLine({ setGroupId: "s1" })],
    ["file replaced (new row, same copies)", withLine({ files: [file("f9")] })],
    ["file added", withLine({ files: [file("f1"), file("f3")] })],
    ["copies", withLine({ files: [file("f1", { copies: 2 })] })],
    ["paper of a file", withLine({ files: [file("f1", { paperType: "A3" })] })],
    ["colour of a file", withLine({ files: [file("f1", { color: "bw" })] })],
  ])("%s counts", (_name, after) => {
    expect(same(order(), after)).toBe(false);
  });

  it("line JSON: size, quantity, sell price, «Край холста» and a key nobody thought of count", () => {
    for (const over of [
      { printWidthCm: 21 },
      { quantity: 5 },
      { totalSellPrice: 70 },
      { canvasEdge: "white" },
      { somethingAddedLater: true },
    ]) {
      expect(same(lfOrder(SHEET_LINE), lfOrder({ ...SHEET_LINE, ...over })), JSON.stringify(over)).toBe(false);
    }
  });
});

describe("orderEditVersion: what is not", () => {
  it("«Подтвердить печать» of a sheet pool rewrites costs, not the line", () => {
    const after = applyLfSheetPoolToLineData(SHEET_LINE, {
      ownSheets: 2,
      shareSheets: 0.5,
      stockSheets: 1,
      poolId: "p1",
    } as unknown as Parameters<typeof applyLfSheetPoolToLineData>[1]);
    expect(after.materialCost).not.toBe(SHEET_LINE.materialCost);
    expect(same(lfOrder(SHEET_LINE), lfOrder(after))).toBe(true);
  });

  it("the stock write-off names the roll of a large-format line", () => {
    expect(same(lfOrder(SHEET_LINE), lfOrder(SHEET_LINE, { stockVariantId: "roll-1" }))).toBe(true);
  });

  it("status, and «Выдан» that takes 🔥 off by itself", () => {
    expect(same(order(), order({ status: "WORKSHOP_PRINTING" }))).toBe(true);
    const urgent = order({ isPrio: true });
    expect(same(urgent, order({ status: "DELIVERED", isPrio: false }))).toBe(true);
    // The same 🔥 taken off by hand on an open order is an edit; so is one put on a delivered order.
    expect(same(urgent, order({ isPrio: false }))).toBe(false);
    expect(same(order(), order({ status: "DELIVERED", isPrio: true }))).toBe(false);
    expect(same(urgent, order({ status: "DELIVERED", isPrio: false, notes: "x" }))).toBe(false);
  });

  it("key order of the JSON, empty values, row order, spaces around the notes, 150 and 150.00", () => {
    const o = order({ notes: "a", price: new Prisma.Decimal("150") });
    expect(same(o, order({ notes: " a " }))).toBe(true);
    expect(same(order(), order({ notes: "", orderLines: [...order().orderLines].reverse() }))).toBe(true);
    expect(same(order(), withLine({ mugLayoutData: { text: "Ana", templateId: "text_photo", photo: null } }))).toBe(true);
  });
});

describe("the version string", () => {
  it("does not compare the history entry", () => {
    const sent = parseOrderEditVersion(orderEditVersion(order(), null))!;
    expect(sent.lastEditLogId).toBeNull();
    expect(orderEditVersionMatches(order(), sent)).toBe(true);
    expect(parseOrderEditVersion(orderEditVersion(order(), "log-7"))!.lastEditLogId).toBe("log-7");
  });

  it("an absent, foreign or older version is no version", () => {
    for (const sent of [undefined, null, "", "v0.abc.log", "junk", "v1"]) expect(parseOrderEditVersion(sent)).toBeNull();
  });
});
