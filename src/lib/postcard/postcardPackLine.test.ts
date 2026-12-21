import { describe, expect, it } from "vitest";
import { keepStoredSheetLinePricing, sheetLineRunUnchanged } from "@/lib/businessCard/keepStoredSheetLinePricing";
import { toSheetLinePublicSummary } from "@/lib/businessCard/sheetLinePublicSummary";
import type { SheetPaperSnapshot } from "@/lib/businessCard/types";
import { sheetWorkshopLayoutApplies } from "@/lib/sheetProduct/buttCut";
import { postcardPackBoardEn } from "@/lib/i18n/postcardPackBoard/en";
import { postcardPackBoardRo } from "@/lib/i18n/postcardPackBoard/ro";
import { postcardPackBoardRu } from "@/lib/i18n/postcardPackBoard/ru";
import { sheetLinePaperSheets } from "@/lib/stickerSheet/stickerSheet";
import { adminOrderLineSchema, createAdminOrderSchema, dealerWizardOrderSchema, dealerOrderUpdateSchema, updateAdminOrderSchema } from "@/lib/validations";
import { postcardCutPrintLayout, postcardStepsRu, postcardWorkshopCut, quotePostcardPack, buildPostcardLineData } from "./postcard";
import type { PostcardPackCard, PostcardPackData } from "./postcardPack";
import { postcardPackIssue, repointPostcardPack, sortOrderPackFiles, sortPostcardPackFiles } from "./postcardPackFiles";

const paper: SheetPaperSnapshot = {
  id: "3b0f3d5e-3f0e-4a57-9d2a-5f3f0f2f8a11", name: "A4+ 300gr", gsm: 300, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 12, dealerPricePerSheet: 8,
};
const options = { purpose: "card", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false } as const;

/** Prod #11956: 4 sets × 8 cards × 4, one back per set. */
const cards: PostcardPackCard[] = ["001", "002", "003", "004"].flatMap((g) =>
  Array.from({ length: 8 }, (_, i) => ({ front: `u/${g}-${i + 1}`, back: `u/${g}-back`, copies: 4, group: g })),
);
const pack = (separateSets = true, list = cards): PostcardPackData => ({ separateSets, cards: list });
const quote = (p: PostcardPackData, more: Partial<Parameters<typeof quotePostcardPack>[0]> = {}) => {
  const q = quotePostcardPack({ paperSnapshot: paper, avgPaperCostPerSheet: null, presetId: "custom", trimWidthCm: 5.5, trimHeightCm: 8, options, customerType: "retail", pack: p, ...more });
  if (!q.ok) throw new Error(q.code);
  return q;
};

describe("price of a pack = its sheet plan", () => {
  it("#11956: 128 pcs two-sided, 4 sets on 16 A4+ = 255 lei; pooled on 6 A3+ = 200", () => {
    const own = quote(pack());
    expect(own).toMatchObject({ pieces: 128, sheetsUsed: 16, totalMdl: 255 });
    expect(own.data).toMatchObject({ quantity: 128, sides: "two", cardsPerSheet: 10, sheetsUsed: 16 });
    // 16 × 12 × 1.25 + 12 cuts.
    expect(own.data.sheetPricing).toMatchObject({ format: "A4+", printMdl: 240, cutMdl: 12 });
    expect(sheetLinePaperSheets(own.data)).toBe(16);
    expect(own.data.postcard!.pack).toEqual(pack());
    expect(own.sheets.map((s) => [s.count, s.group])).toEqual([[4, "001"], [4, "002"], [4, "003"], [4, "004"]]);
    // 13 A4+ would take 13 × 15 + 12 = 207; 6 A3+ (25 a sheet) take 180 + 18.
    const pooled = quote(pack(false));
    expect(pooled).toMatchObject({ sheetsUsed: 6, totalMdl: 200 });
    expect(pooled.data.postcard).toMatchObject({ format: "A3+", paperSheetsUsed: 12 });
    expect(pooled.sheets.reduce((n, s) => n + s.count, 0)).toBe(6);
  });

  it("A4 and A3 stacks: one piece per sheet, one side without backs", () => {
    const stack = Array.from({ length: 6 }, (_, i) => ({ front: `f${i}`, back: null, copies: 10, group: "" }));
    const a4 = quote(pack(true, stack), { presetId: "pc_a4", trimWidthCm: 21, trimHeightCm: 29.7 });
    expect(a4.data).toMatchObject({ sides: "one", cardsPerSheet: 1, sheetsUsed: 60, quantity: 60 });
    const a3 = quote(pack(true, stack), { presetId: "pc_a3", trimWidthCm: 29.7, trimHeightCm: 42 });
    expect(a3.data.postcard).toMatchObject({ format: "A3+", paperSheetsUsed: 120 });
  });

  it("refuses a whole sheet and an empty pack; a line without a pack carries no pack key", () => {
    const base = { paperSnapshot: paper, avgPaperCostPerSheet: null, presetId: "custom" as const, trimWidthCm: 5.5, trimHeightCm: 8, customerType: "retail" as const };
    expect(quotePostcardPack({ ...base, options: { ...options, wholeSheet: true }, pack: pack() })).toEqual({ ok: false, code: "postcard_pack_whole_sheet" });
    expect(quotePostcardPack({ ...base, options, pack: pack(true, []) })).toEqual({ ok: false, code: "postcard_pack_cards" });
    // The request's options object may hold the pack: only `pack` stores it.
    const leaked = buildPostcardLineData({ ...base, options: { ...options, pack: pack() } as never, sides: "one", quantity: 10 });
    expect(leaked.ok && "pack" in leaked.data.postcard!).toBe(false);
  });

  it("an edit keeps the sold price while the sheets are the same, not when the plan needs more", () => {
    const sold = { ...quote(pack()).data, totalSellPriceMdl: 350 };
    const renamed = quote(pack(true, cards.map((c) => ({ ...c, front: `${c.front}-new`, group: `${c.group} new` })))).data;
    expect(keepStoredSheetLinePricing(renamed, sold).totalSellPriceMdl).toBe(350);
    const pooled = quote(pack(false)).data;
    expect(sheetLineRunUnchanged(pooled, sold)).toBe(false);
    expect(keepStoredSheetLinePricing(pooled, sold).totalSellPriceMdl).toBe(200);
  });

  it("a pack sold before the rule (two sides = two passes) keeps its price and sheets on an unrelated save", () => {
    // Pooled on 13 A4+ sheets then; today the plan would go on 6 A3+.
    const now = quote(pack(false)).data;
    const { sheetPricing: _new, ...rest } = now;
    void _new;
    const old = {
      ...rest,
      totalSellPriceMdl: 312, cardsPerSheet: 10, sheetsUsed: 13,
      layout: { ...now.layout, ...quote(pack()).data.layout },
      postcard: { ...now.postcard!, format: "A4+" as const, sheetWidthCm: 22.5, sheetHeightCm: 32, paperSheetsUsed: 13, passes: 26 },
    };
    expect(keepStoredSheetLinePricing(now, old)).toEqual(old);
    const more = quote(pack(false, cards.map((c, i) => (i === 0 ? { ...c, copies: 7 } : { ...c, copies: i === 1 ? 1 : 4 })))).data;
    // Other copies, the same 128 pieces on the same 13 sheets: the price stays, the new copies are kept.
    const kept = keepStoredSheetLinePricing(more, old);
    expect(kept).toMatchObject({ totalSellPriceMdl: 312, sheetsUsed: 13 });
    expect(kept.postcard!.pack!.cards[0]!.copies).toBe(7);
  });
});

describe("workshop", () => {
  it("guillotine only: no Purcell, no butt cut, whatever the line stored before", () => {
    const { data } = quote(pack());
    expect(postcardWorkshopCut(data, "purcell")).toBe("guillotine");
    expect(postcardCutPrintLayout(data, postcardWorkshopCut(data, "purcell"))).toBeNull();
    expect(sheetWorkshopLayoutApplies("postcard", data, null)).toBe(false);
    expect(postcardStepsRu(data, "guillotine")).toEqual(["Печать Ricoh: 16 л. A4+, 2 стор.", "Гильотина: 10 на листе → 128 шт, наборы не смешивать"]);
    expect(postcardStepsRu(quote(pack(false)).data, "guillotine")[1]).toBe("Гильотина: 25 на листе → 128 шт, потом разложить по наборам");
    expect(postcardStepsRu(quote(pack(false, cards.slice(0, 8))).data, "guillotine")[1]).toBe("Гильотина: 10 на листе → 32 шт");
  });

  it("lists say what is in the pack, without file keys", () => {
    const { data } = quote(pack());
    const staff = toSheetLinePublicSummary(data, { production: true })!;
    expect(staff.pack).toEqual({ designs: 32, sets: 4 });
    expect(JSON.stringify(toSheetLinePublicSummary(data, { production: false }))).not.toContain("u/001");
    expect(postcardPackBoardRu.summary(32, 4, 128, 16)).toBe("Пакет: 32 макета · 4 набора · 128 шт · 16 листов");
    expect(postcardPackBoardRu.summary(1, 1, 5, null)).toBe("Пакет: 1 макет · 5 шт");
    expect(postcardPackBoardRo.summary(32, 4, 128, 16)).toBe("Pachet: 32 de machete · 4 seturi · 128 buc. · 16 foi");
    expect(postcardPackBoardEn.summary(32, 4, 128, 16)).toBe("Batch: 32 designs · 4 sets · 128 pcs · 16 sheets");
  });
});

describe("request", () => {
  const files = [
    ...cards.map((c) => ({ fileName: `${c.front}.jpg`, fileUrl: c.front, copies: 4, color: "color" as const, paperType: "business_card_front" })),
    ...["001", "002", "003", "004"].map((g) => ({ fileName: `${g}-back.jpg`, fileUrl: `u/${g}-back`, copies: 32, color: "color" as const, paperType: "business_card_back" })),
  ];
  const line = {
    productType: "postcard" as const, sheetPaperId: paper.id, quantity: 128, cardSides: "two" as const, cardPresetId: "custom" as const, cardTrimWidthCm: 5.5, cardTrimHeightCm: 8,
    customerType: "retail" as const, postcard: { ...options, pack: pack() }, files,
  };
  const issues = (over: object): string[] => {
    const r = createAdminOrderSchema.safeParse({ phone: "+37360000000", lines: [{ ...line, ...over }] });
    return r.success ? [] : r.error.issues.map((i) => i.message);
  };

  it("takes #11956 and tells what does not match", () => {
    expect(issues({})).toEqual([]);
    expect(issues({ quantity: 127 })).toEqual(["postcard_pack_quantity"]);
    expect(issues({ cardSides: "one" })).toEqual(["postcard_pack_sides"]);
    expect(issues({ files: files.slice(1) })).toEqual(["postcard_pack_files"]);
    expect(issues({ files: [...files, { ...files[0]!, fileUrl: "u/extra" }] })).toEqual(["postcard_pack_files"]);
    expect(issues({ files: files.map((f, i) => (i === 0 ? { ...f, copies: 5 } : f)) })).toEqual(["postcard_pack_copies"]);
    expect(issues({ files: files.map((f, i) => (i === 0 ? { ...f, paperType: "business_card_back" } : f)) })).toEqual(["postcard_pack_files"]);
    expect(issues({ postcard: { ...line.postcard, wholeSheet: true } })).toEqual(["postcard_pack_whole_sheet"]);
    expect(issues({ postcard: { ...line.postcard, pack: pack(true, []) } })).toContain("postcard_pack_cards");
    expect(issues({ postcard: { ...line.postcard, pack: pack(true, cards.map((c) => ({ ...c, copies: 0 }))) } })).toContain("postcard_pack_card_copies");
    expect(issues({ postcard: { ...line.postcard, pack: pack(true, cards.map((c) => ({ ...c, group: "g".repeat(121) }))) } }).length).toBeGreaterThan(0);
  });

  it("without a pack today's file rules stay", () => {
    expect(issues({ postcard: options })).toEqual(["bc_two_files_required"]);
  });

  it("an edit names stored files by id: the numbers are checked here, the files by the resolver", () => {
    const byId = files.map((f, i) => ({ fileId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, copies: f.copies, paperType: f.paperType }));
    const body = (over: object) => ({ phone: "+37360000000", lines: [{ ...line, files: byId, ...over }] });
    expect(updateAdminOrderSchema.safeParse(body({})).success).toBe(true);
    expect(updateAdminOrderSchema.safeParse(body({ quantity: 1 })).success).toBe(false);
    expect(postcardPackIssue(pack(), { quantity: 128, cardSides: "two", files })).toBeNull();
    expect(postcardPackIssue(pack(), { quantity: 128, cardSides: "two", files: files.slice(0, -1) })).toBe("postcard_pack_files");
  });

  it("dealers cannot create or send packs", () => {
    const { customerType: _tier, ...dealerLine } = line;
    void _tier;
    for (const schema of [dealerWizardOrderSchema, dealerOrderUpdateSchema]) {
      const r = schema.safeParse({ lines: [dealerLine] });
      expect(r.success ? [] : r.error.issues.map((i) => i.message)).toEqual(["postcard_pack_staff_only"]);
    }
    expect(adminOrderLineSchema.safeParse(line).success).toBe(true);
  });
});

describe("files in the order of the pack", () => {
  it("set by set: fronts as they print, then the set's backs; other lines keep their places", () => {
    const { data } = quote(pack());
    const f = (id: string, url: string, back = false) => ({ id, orderLineId: "l1", fileUrl: url, fileName: `${url}.jpg`, paperType: back ? "business_card_back" : "business_card_front" });
    const files = [f("1", "u/002-back", true), f("2", "u/001-10x", false), f("3", "u/002-1"), f("4", "u/001-back", true), f("5", "u/001-2"), f("6", "u/001-1")];
    expect(sortPostcardPackFiles(files, data).map((x) => x.id)).toEqual(["6", "5", "4", "3", "1", "2"]);
    expect(sortPostcardPackFiles(files, { ...data, postcard: undefined }).map((x) => x.id)).toEqual(files.map((x) => x.id));
    const other = { ...f("o", "z"), orderLineId: "l2" };
    const lines = [{ id: "l1", businessCardLineData: data }, { id: "l2", businessCardLineData: null }];
    expect(sortOrderPackFiles([files[0]!, other, files[5]!], lines).map((x) => x.id)).toEqual(["6", "o", "1"]);
  });
});

describe("a replaced file", () => {
  it("every card that used it follows; the same key on the other side does not", () => {
    const next = repointPostcardPack(pack(), { from: "u/001-back", to: "u/new", paperType: "business_card_back" })!;
    expect(next.cards.filter((c) => c.back === "u/new")).toHaveLength(8);
    expect(next.cards.filter((c) => c.back === "u/001-back")).toHaveLength(0);
    expect(repointPostcardPack(pack(), { from: "u/001-back", to: "u/new", paperType: "business_card_front" })).toBeNull();
    expect(repointPostcardPack(pack(), { from: "u/002-3", to: "u/new", paperType: "business_card_front" })!.cards.filter((c) => c.front === "u/new")).toHaveLength(1);
  });
});
