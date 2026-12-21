/**
 * A dealer edits an order that holds a card «Пакет файлов» the studio made: his
 * wizard knows one front and one back at most, so the line must come back from
 * the server exactly as stored, with every file.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { buildAdminOrderUpdateLineInputs, type OrderWithLinesAndFiles } from "@/lib/adminOrderUpdateHelpers";
import { toDealerEditLine } from "@/lib/dealerOrderEditView";
import { dealerEditStructureLines } from "@/lib/orderCreate/dealerOrderModify";
import { quotePostcardPack } from "@/lib/postcard/postcard";
import type { PostcardPackData } from "@/lib/postcard/postcardPack";
import { postcardPackIssue } from "@/lib/postcard/postcardPackFiles";
import type { DealerOrderUpdateInput } from "@/lib/validations";

const LINE = "11111111-1111-4111-8111-111111111111";
const PAPER = "22222222-2222-4222-8222-222222222222";
const pack: PostcardPackData = {
  separateSets: true,
  cards: ["a", "b"].flatMap((g) => [1, 2, 3].map((n) => ({ front: `u/${g}${n}`, back: `u/${g}-back`, copies: 2, group: g }))),
};
const quoted = quotePostcardPack({
  paperSnapshot: { id: PAPER, name: "A4+ 300gr", gsm: 300, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 12, dealerPricePerSheet: 8 },
  avgPaperCostPerSheet: null, presetId: "custom", trimWidthCm: 5.5, trimHeightCm: 8, customerType: "dealer", pack,
  options: { purpose: "card", format: "A4+", wholeSheet: false, lamination: "matte", creaseLines: 0, roundedCorners: true, figuredCut: false },
});
if (!quoted.ok) throw new Error(quoted.code);

const file = (id: string, fileUrl: string, copies: number, paperType: string) => ({
  id, orderId: "o1", orderLineId: LINE, fileName: `${fileUrl}.jpg`, fileUrl, copies, color: "color", paperType, pageCount: null,
});
const files = [
  ...pack.cards.map((c, i) => file(`f${i}`, c.front, 2, "business_card_front")),
  file("ba", "u/a-back", 6, "business_card_back"),
  file("bb", "u/b-back", 6, "business_card_back"),
];
const order = {
  id: "o1",
  files,
  orderLines: [{ id: LINE, sortOrder: 0, productType: "postcard", sheetPaperId: PAPER, businessCardLineData: quoted.data, files }],
} as unknown as OrderWithLinesAndFiles;

const edit = (lines: unknown[]) => dealerEditStructureLines(order, lines as DealerOrderUpdateInput["lines"]);
/** What his wizard sends for the line: one front, one back. */
const asOneDesign = {
  orderLineId: LINE, productType: "postcard", quantity: 12, cardSides: "two", sheetPaperId: PAPER, cardPresetId: "pc_a6",
  postcard: { purpose: "card", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false },
  files: [{ fileId: "f0", copies: 1 }, { fileId: "ba", copies: 1 }],
};
const paperLine = { productType: "paper_print", files: [{ fileName: "x.pdf", fileUrl: "uploads/x.pdf", copies: 1, color: "color" }] };

describe("dealer edit keeps the studio's pack", () => {
  it("the line is saved as stored: files, copies, sides, options, pack", () => {
    const lines = edit([asOneDesign, paperLine]);
    expect(lines).toHaveLength(2);
    const [input] = buildAdminOrderUpdateLineInputs(order, { lines });
    expect(input).toMatchObject({
      quantity: 12, cardSides: "two", sheetPaperId: PAPER, cardPresetId: "custom", cardTrimWidthCm: 5.5, cardTrimHeightCm: 8, customerType: "dealer",
      postcard: { lamination: "matte", roundedCorners: true, pack },
    });
    expect(input!.files).toHaveLength(8);
    expect(postcardPackIssue(input!.postcard!.pack!, { quantity: input!.quantity, cardSides: input!.cardSides, files: input!.files })).toBeNull();
  });

  it("split into new lines: the pack comes back whole, once; its files never leave it", () => {
    const { orderLineId: _id, ...asNew } = asOneDesign;
    void _id;
    const lines = edit([asNew, { ...asNew, files: [{ fileId: "f1", copies: 1 }, { fileId: "bb", copies: 1 }] }, paperLine]);
    expect(lines.map((l) => [l.orderLineId ?? null, l.files.length])).toEqual([[LINE, 8], [null, 1]]);
    const kept = edit([asOneDesign, { ...paperLine, files: [{ fileId: "f3", copies: 1 }, ...paperLine.files] }]);
    expect(kept.map((l) => [l.orderLineId ?? null, l.files.length])).toEqual([[LINE, 8], [null, 1]]);
  });

  it("taking the position out of the order still removes it", () => {
    expect(edit([paperLine]).map((l) => l.productType)).toEqual(["paper_print"]);
  });

  it("his edit view says it is a pack, without the storage keys", () => {
    const view = toDealerEditLine({ ...order.orderLines[0]!, manualUnitPriceMdl: null } as never);
    const pc = (view.businessCardLineData as { postcard: { pack: PostcardPackData } }).postcard;
    expect(pc.pack.cards).toHaveLength(6);
    expect(pc.pack.cards[0]).toEqual({ front: "", back: "", copies: 2, group: "a" });
    expect(JSON.stringify(view.businessCardLineData)).not.toContain("u/");
  });
});
