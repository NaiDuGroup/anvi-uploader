import { describe, expect, it } from "vitest";
import {
  DEFAULT_GIFT_SET_TEMPLATES,
  boxSizeFromSku,
  giftSetBoxLineStatuses,
  giftSetBoxWriteOffs,
  giftSetPackNote,
  giftSetStockLineName,
  giftSetBoxName,
  isGiftSetSku,
  giftSetUnitPrice,
  isLegacyReadySetLine,
  parseGiftSetTemplates,
  isReadyColourSoldOut,
  readySoldOutProblem,
  storedReadySets,
  parseOrderLineSetData,
  planGiftSets,
  readySetPricedTemplate,
  readySetVariantPrice,
  skuMatches,
  splitSetUnitPrice,
  templatesWithoutDealerPrice,
  validateGiftSetTemplates,
  type GiftSetPlanLine,
} from "./giftSet";

const templates = DEFAULT_GIFT_SET_TEMPLATES.map((t) => structuredClone(t));
const sum = (xs: number[]): number => Math.round(xs.reduce((s, x) => s + x, 0) * 100) / 100;

describe("splitSetUnitPrice", () => {
  it("splits 449 by the retail prices exactly (mug 160, notebook 189, pen 100)", () => {
    expect(splitSetUnitPrice(449, [160, 189, 100])).toEqual([160, 189, 100]);
  });
  it("keeps whole lei and the exact sum for any whole price", () => {
    for (const p of [299, 300, 301, 1, 2, 999]) {
      const s = splitSetUnitPrice(p, [160, 189, 100]);
      expect(sum(s)).toBe(p);
      s.forEach((x) => expect(Number.isInteger(x)).toBe(true));
    }
  });
  it("splits a price with bani in bani", () => {
    const s = splitSetUnitPrice(299.99, [189, 100]);
    expect(sum(s)).toBe(299.99);
    expect(s[0]! > s[1]!).toBe(true);
  });
  it("gives the remainder to the heaviest line and splits evenly without weights", () => {
    expect(splitSetUnitPrice(10, [1, 2])).toEqual([3, 7]);
    expect(splitSetUnitPrice(10, [0, 0, 0])).toEqual([4, 3, 3]);
  });
});

describe("giftSetUnitPrice", () => {
  const t = { retailPriceMdl: 449, dealerPriceMdl: 350 };
  it("retail / dealer / manual", () => {
    expect(giftSetUnitPrice(t, "retail")).toEqual({ unitPriceMdl: 449, source: "retail" });
    expect(giftSetUnitPrice(t, "dealer")).toEqual({ unitPriceMdl: 350, source: "dealer" });
    expect(giftSetUnitPrice(t, "dealer", 400)).toEqual({ unitPriceMdl: 400, source: "manual" });
  });
  it("dealer falls back to retail when no dealer price", () => {
    expect(giftSetUnitPrice({ retailPriceMdl: 600, dealerPriceMdl: null }, "dealer")).toEqual({
      unitPriceMdl: 600,
      source: "retail",
    });
  });
});

describe("validateGiftSetTemplates", () => {
  it("accepts the defaults", () => {
    const r = validateGiftSetTemplates(templates);
    expect(r.ok).toBe(true);
  });
  it("rejects bad entries with their index", () => {
    const r = validateGiftSetTemplates([
      templates[0],
      { ...templates[1], id: templates[0]!.id },
      { ...templates[2], zones: [] },
      { ...templates[0], id: "x", retailPriceMdl: 0 },
      { ...templates[0], id: "y", components: [templates[0]!.components[0], templates[0]!.components[0]] },
    ]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toEqual([
      { index: 1, issue: "id_duplicate" },
      { index: 2, issue: "zones_required" },
      { index: 3, issue: "retail_price_invalid" },
      { index: 4, issue: "component_role_duplicate" },
    ]);
  });
  it("normalises an empty dealer price to null and strings to numbers", () => {
    const r = validateGiftSetTemplates([{ ...templates[1], dealerPriceMdl: "", retailPriceMdl: "299,5" }]);
    expect(r.ok && r.templates[0]!.dealerPriceMdl).toBe(null);
    expect(r.ok && r.templates[0]!.retailPriceMdl).toBe(299.5);
  });
  it("parse: null → defaults, broken entries dropped", () => {
    expect(parseGiftSetTemplates(null).map((t) => t.id)).toEqual(["pen_notebook_mug", "pen_notebook", "pen_notebook_thermos"]);
    expect(parseGiftSetTemplates([templates[1], { id: "" }]).map((t) => t.id)).toEqual(["pen_notebook"]);
  });
  it("sold-out colours survive a save, only on a ready set; missing or broken = none", () => {
    const save = (t: unknown) => {
      const r = validateGiftSetTemplates([t]);
      return r.ok ? r.templates[0]! : null;
    };
    const marked = save({ ...templates[2], soldOutSkus: [" GIFT-SET-THERMOS-BLACK ", "gift-set-thermos-black", "", 5, "GIFT-SET-THERMOS-GOLD"] })!;
    expect(marked.soldOutSkus).toEqual(["GIFT-SET-THERMOS-BLACK", "GIFT-SET-THERMOS-GOLD"]);
    expect(parseGiftSetTemplates(JSON.parse(JSON.stringify([marked])))).toEqual([marked]);
    expect(isReadyColourSoldOut(marked, "gift-set-thermos-gold")).toBe(true);
    expect(isReadyColourSoldOut(marked, "GIFT-SET-THERMOS-BLUE")).toBe(false);
    for (const soldOutSkus of [undefined, null, [], "GIFT-SET-THERMOS-BLACK"]) {
      expect(save({ ...templates[2], soldOutSkus })).not.toHaveProperty("soldOutSkus");
    }
    expect(save({ ...templates[0], soldOutSkus: ["X"] })).not.toHaveProperty("soldOutSkus");
  });
  it("warns about templates without a dealer price", () => {
    // The ready set (C) is priced by its stock card: never warned here.
    expect(templatesWithoutDealerPrice(templates).map((t) => t.id)).toEqual(["pen_notebook_mug", "pen_notebook"]);
    expect(templatesWithoutDealerPrice([{ ...templates[0]!, dealerPriceMdl: 300 }])).toHaveLength(0);
  });
});

describe("sold-out colour of a saved set", () => {
  const t = { kind: "ready" as const, soldOutSkus: ["S-BLACK", "S-GOLD"] };
  const black = { variantId: "b", sku: "S-BLACK" };
  it("refused when new or switched; the saved colour stays for the same number of sets or fewer", () => {
    expect(readySoldOutProblem(t, black, 1, null)).toBe("gift_set_colour_sold_out");
    expect(readySoldOutProblem(t, black, 1, { variantId: "gold", quantity: 5 })).toBe("gift_set_colour_sold_out");
    expect(readySoldOutProblem(t, black, 5, { variantId: "b", quantity: 5 })).toBe(null);
    expect(readySoldOutProblem(t, black, 2, { variantId: "b", quantity: 5 })).toBe(null);
    expect(readySoldOutProblem(t, black, 6, { variantId: "b", quantity: 5 })).toBe("gift_set_sold_out_quantity");
    expect(readySoldOutProblem(t, { variantId: "x", sku: "S-BLUE" }, 9, null)).toBe(null);
    expect(readySoldOutProblem({ kind: "ready" }, black, 9, null)).toBe(null);
  });
  it("reads the saved colour from the set data, or the UV item of a one-line set", () => {
    const d = { version: 1, templateId: "t", name: "n", kind: "ready", role: "ready", quantity: 4 };
    const map = storedReadySets([
      { setGroupId: "g1", setData: { ...d, zoneId: "pen", readyVariantId: "b" } },
      { setGroupId: "g1", setData: { ...d, role: "box", readyVariantId: "b" } },
      { setGroupId: "g2", setData: d, uvLineData: { item: { variantId: "gold" } } },
      { setGroupId: "g3", setData: { ...d, kind: "assembled", role: "pen" } },
      { setGroupId: null, setData: null },
    ]);
    expect([...map]).toEqual([
      ["g1", { variantId: "b", quantity: 4 }],
      ["g2", { variantId: "gold", quantity: 4 }],
    ]);
  });
});

describe("skuMatches", () => {
  it("globs", () => {
    expect(skuMatches("ARDENES_*", "ARDENES_BLUE")).toBe(true);
    expect(skuMatches("S3-*-A5", "S3-KBL-A5")).toBe(true);
    expect(skuMatches("S3-*-A5", "S3-KBL-A4")).toBe(false);
    expect(skuMatches("S3-K*-3*", "S3-KKRK-330")).toBe(true);
    expect(skuMatches("S3-K*-3*", "S3-KB-450")).toBe(false);
    expect(skuMatches("", "anything")).toBe(true);
  });
});

function setLine(
  productType: string,
  role: GiftSetPlanLine["set"] extends infer S ? (S extends { role: infer R } ? R : never) : never,
  quantity: number,
  extra: Partial<GiftSetPlanLine> = {},
  templateId = "pen_notebook_mug",
): GiftSetPlanLine {
  return {
    productType,
    quantity,
    customerType: "retail",
    set: { groupId: "g1", templateId, quantity, role },
    ...extra,
  };
}

const box = (quantity: number, templateId = "pen_notebook_mug", extra: Partial<GiftSetPlanLine> = {}): GiftSetPlanLine =>
  setLine("set_box", "box", quantity, extra, templateId);

describe("planGiftSets", () => {
  it("prices an assembled set: print lines add up to price × N, the box line is 0 and carries the box", () => {
    const lines = [
      { productType: "paper_print", set: null, quantity: 5, customerType: "retail" as const },
      setLine("mug", "mug", 3),
      setLine("notebook", "notebook", 3),
      setLine("pen", "pen", 3),
      box(3),
    ];
    const plan = planGiftSets(lines, templates, { allowManualPrice: true });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.byLine.has(0)).toBe(false);
    const d = [1, 2, 3, 4].map((i) => plan.byLine.get(i)!.data);
    expect(sum(d.map((x) => x.lineTotalMdl))).toBe(449 * 3);
    expect(d.map((x) => x.lineUnitPriceMdl)).toEqual([160, 189, 100, 0]);
    expect(d.map((x) => x.role)).toEqual(["mug", "notebook", "pen", "box"]);
    // The box is written off through its own line, once per set — never on the first line too.
    expect(d.map((x) => x.boxSku)).toEqual([null, null, null, "EW-BOX-300X230X85"]);
    expect(d[3]).toMatchObject({ roleLabel: "Коробка набора", lineTotalMdl: 0, quantity: 3 });
    expect(giftSetBoxWriteOffs(d)).toEqual([{ sku: "EW-BOX-300X230X85", quantity: 3 }]);
  });

  it("set B: 299 split over notebook + pen, box line 21,5×20×3 at 0 (any line order)", () => {
    const plan = planGiftSets(
      [box(2, "pen_notebook"), setLine("pen", "pen", 2, {}, "pen_notebook"), setLine("notebook", "notebook", 2, {}, "pen_notebook")],
      templates,
      { allowManualPrice: false },
    );
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const d = [0, 1, 2].map((i) => plan.byLine.get(i)!.data);
    expect(d.map((x) => x.lineTotalMdl)).toEqual([0, 206, 392]);
    expect(sum(d.map((x) => x.lineTotalMdl))).toBe(299 * 2);
    expect(giftSetBoxWriteOffs(d)).toEqual([{ sku: "EW-BOX-215X200X30", quantity: 2 }]);
  });

  it("a set must include exactly one box line when its template has a box (none when it has none)", () => {
    const noBox = planGiftSets([setLine("mug", "mug", 1), setLine("notebook", "notebook", 1), setLine("pen", "pen", 1)], templates, {
      allowManualPrice: false,
    });
    expect(noBox).toMatchObject({ ok: false, code: "gift_set_box_mismatch" });
    const two = planGiftSets(
      [setLine("mug", "mug", 1), setLine("notebook", "notebook", 1), setLine("pen", "pen", 1), box(1), box(1)],
      templates,
      { allowManualPrice: false },
    );
    expect(two).toMatchObject({ ok: false, code: "gift_set_box_mismatch" });
    const wrongType = planGiftSets(
      [setLine("mug", "mug", 1), setLine("notebook", "notebook", 1), setLine("pen", "pen", 1), setLine("paper_print", "box", 1)],
      templates,
      { allowManualPrice: false },
    );
    expect(wrongType).toMatchObject({ ok: false, code: "gift_set_box_mismatch" });
    const boxQty = planGiftSets(
      [setLine("mug", "mug", 2), setLine("notebook", "notebook", 2), setLine("pen", "pen", 2), { ...box(2), quantity: 1 }],
      templates,
      { allowManualPrice: false },
    );
    expect(boxQty).toMatchObject({ ok: false, code: "gift_set_quantity_mismatch" });
    const unboxed = templates.map((x) => (x.id === "pen_notebook" ? { ...x, boxSku: null } : x));
    const extra = planGiftSets(
      [setLine("notebook", "notebook", 1, {}, "pen_notebook"), setLine("pen", "pen", 1, {}, "pen_notebook"), box(1, "pen_notebook")],
      unboxed,
      { allowManualPrice: false },
    );
    expect(extra).toMatchObject({ ok: false, code: "gift_set_box_mismatch" });
    const fine = planGiftSets(
      [setLine("notebook", "notebook", 1, {}, "pen_notebook"), setLine("pen", "pen", 1, {}, "pen_notebook")],
      unboxed,
      { allowManualPrice: false },
    );
    expect(fine.ok).toBe(true);
  });

  it("dealer price, manual only for staff", () => {
    const t = templates.map((x) => (x.id === "pen_notebook" ? { ...x, dealerPriceMdl: 200 } : x));
    const lines = [
      setLine("notebook", "notebook", 2, { customerType: "dealer" }, "pen_notebook"),
      setLine("pen", "pen", 2, { customerType: "dealer" }, "pen_notebook"),
      box(2, "pen_notebook", { customerType: "dealer" }),
    ];
    lines[0]!.set!.manualUnitPriceMdl = 150;
    const dealer = planGiftSets(lines, t, { allowManualPrice: false });
    expect(dealer.ok && sum([...dealer.byLine.values()].map((v) => v.data.lineTotalMdl))).toBe(400);
    const staff = planGiftSets(lines, t, { allowManualPrice: true });
    expect(staff.ok && sum([...staff.byLine.values()].map((v) => v.data.lineTotalMdl))).toBe(300);
    expect(staff.ok && staff.byLine.get(0)!.data.priceSource).toBe("manual");
  });

  it("refuses a group missing a component, wrong quantity, wrong type or «other» item", () => {
    const missing = planGiftSets([setLine("mug", "mug", 1), setLine("pen", "pen", 1), box(1)], templates, { allowManualPrice: false });
    expect(missing).toMatchObject({ ok: false, code: "gift_set_components_mismatch" });
    const qty = planGiftSets(
      [setLine("mug", "mug", 2), setLine("notebook", "notebook", 2), { ...setLine("pen", "pen", 2), quantity: 1 }, box(2)],
      templates,
      { allowManualPrice: false },
    );
    expect(qty).toMatchObject({ ok: false, code: "gift_set_quantity_mismatch" });
    const type = planGiftSets(
      [setLine("mug", "mug", 1), setLine("notebook", "notebook", 1), setLine("paper_print", "pen", 1), box(1)],
      templates,
      { allowManualPrice: false },
    );
    expect(type).toMatchObject({ ok: false, code: "gift_set_line_type_mismatch" });
    const other = planGiftSets(
      [setLine("mug", "mug", 1, { otherItem: true }), setLine("notebook", "notebook", 1), setLine("pen", "pen", 1), box(1)],
      templates,
      { allowManualPrice: false },
    );
    expect(other).toMatchObject({ ok: false, code: "gift_set_other_item" });
    const unknown = planGiftSets([setLine("pen", "pen", 1, {}, "nope")], templates, { allowManualPrice: false });
    expect(unknown).toMatchObject({ ok: false, code: "gift_set_template_unknown" });
  });

  it("splits a ready set (C) into thermos / notebook / pen lines; the set item once, through its stock line", () => {
    const VAR = "11111111-1111-4111-8111-111111111111";
    const c = (productType: string, zoneId: string, extra: Partial<GiftSetPlanLine> = {}): GiftSetPlanLine => ({
      productType,
      quantity: 4,
      customerType: "retail",
      set: { groupId: "g1", templateId: "pen_notebook_thermos", quantity: 4, role: "ready", zoneId, readyVariantId: VAR },
      readyItemSku: "GIFT-SET-THERMOS",
      readyVariantSku: "GIFT-SET-THERMOS-BLACK",
      readyColourLabel: "чёрный",
      otherItem: true,
      ...extra,
    });
    const unit = (extra: Partial<GiftSetPlanLine> = {}, variantId: string = VAR): GiftSetPlanLine => ({
      productType: "set_box",
      quantity: 4,
      customerType: "retail",
      set: { groupId: "g1", templateId: "pen_notebook_thermos", quantity: 4, role: "box", readyVariantId: variantId },
      readyItemSku: "GIFT-SET-THERMOS",
      readyVariantSku: "GIFT-SET-THERMOS-BLACK",
      readyColourLabel: "чёрный",
      ...extra,
    });
    const ok = planGiftSets([c("uv_print", "thermos"), c("notebook", "notebook"), c("pen", "pen"), unit()], templates, {
      allowManualPrice: false,
    });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    const d = [0, 1, 2].map((i) => ok.byLine.get(i)!.data);
    expect(d.map((x) => x.lineUnitPriceMdl)).toEqual([311, 189, 100]);
    expect(d.reduce((sum, x) => sum + x.lineTotalMdl, 0)).toBe(2400);
    // No hidden write-off on a print line any more.
    expect(d.map((x) => x.setItemSku ?? null)).toEqual([null, null, null]);
    expect(d.map((x) => x.boxSku)).toEqual([null, null, null]);
    expect(d.map((x) => x.zoneId)).toEqual(["thermos", "notebook", "pen"]);
    expect(d.map((x) => x.roleLabel)).toEqual(["Термос", "Блокнот", "Ручка"]);
    // The stock line: the set item's colour variant, 0 lei, N units.
    const u = ok.byLine.get(3)!.data;
    expect(u).toMatchObject({
      role: "box",
      kind: "ready",
      boxSku: "GIFT-SET-THERMOS-BLACK",
      lineUnitPriceMdl: 0,
      lineTotalMdl: 0,
      quantity: 4,
      readyVariantId: VAR,
      readyColourLabel: "чёрный",
    });
    expect(giftSetStockLineName(u)).toBe("Набор с термосом · чёрный");
    expect(giftSetBoxWriteOffs([...d, u])).toEqual([{ sku: "GIFT-SET-THERMOS-BLACK", quantity: 4 }]);
    expect(parseOrderLineSetData(JSON.parse(JSON.stringify(u)))).toEqual(u);
    // Odd manual price: still exact across the print lines.
    const manual = planGiftSets(
      [c("uv_print", "thermos", { set: { ...c("uv_print", "thermos").set!, manualUnitPriceMdl: 555 } }), c("notebook", "notebook"), c("pen", "pen"), unit()],
      templates,
      { allowManualPrice: true },
    );
    expect(manual.ok && [0, 1, 2].reduce((sum, i) => sum + manual.byLine.get(i)!.data.lineUnitPriceMdl, 0)).toBe(555);
    expect(manual.ok && manual.byLine.get(3)!.data.lineTotalMdl).toBe(0);

    expect(planGiftSets([c("uv_print", "thermos"), c("notebook", "notebook"), unit()], templates, { allowManualPrice: false })).toMatchObject({
      ok: false,
      code: "gift_set_components_mismatch",
    });
    expect(
      planGiftSets([c("uv_print", "thermos"), c("uv_print", "notebook"), c("pen", "pen"), unit()], templates, { allowManualPrice: false }),
    ).toMatchObject({ ok: false, code: "gift_set_line_type_mismatch" });
    // A stock UV item as the thermos line: written off on top of the set item, billed at the set price.
    expect(
      planGiftSets([c("uv_print", "thermos", { otherItem: false }), c("notebook", "notebook"), c("pen", "pen"), unit()], templates, {
        allowManualPrice: false,
      }),
    ).toMatchObject({ ok: false, code: "gift_set_item_mismatch" });
    // Our stock notebook in a ready set would be written off twice.
    expect(
      planGiftSets([c("uv_print", "thermos"), c("notebook", "notebook", { otherItem: false }), c("pen", "pen"), unit()], templates, {
        allowManualPrice: false,
      }),
    ).toMatchObject({ ok: false, code: "gift_set_item_mismatch" });
    expect(
      planGiftSets(
        [c("uv_print", "thermos", { readyItemSku: "ARDENES" }), c("notebook", "notebook"), c("pen", "pen"), unit()],
        templates,
        { allowManualPrice: false },
      ),
    ).toMatchObject({ ok: false, code: "gift_set_item_mismatch" });
    // The stock line must be the template's set item, in the set's colour.
    expect(
      planGiftSets([c("uv_print", "thermos"), c("notebook", "notebook"), c("pen", "pen"), unit({ readyItemSku: "EW-BOX-300X230X85" })], templates, {
        allowManualPrice: false,
      }),
    ).toMatchObject({ ok: false, code: "gift_set_item_mismatch" });
    expect(
      planGiftSets(
        [c("uv_print", "thermos"), c("notebook", "notebook"), c("pen", "pen"), unit({}, "22222222-2222-4222-8222-222222222222")],
        templates,
        { allowManualPrice: false },
      ),
    ).toMatchObject({ ok: false, code: "gift_set_item_mismatch" });
    expect(
      planGiftSets([c("uv_print", "thermos"), c("notebook", "notebook"), c("pen", "pen"), unit({ readyVariantSku: null })], templates, {
        allowManualPrice: false,
      }),
    ).toMatchObject({ ok: false, code: "gift_set_item_mismatch" });
    // Exactly one stock line: none (the v2 3-line shape) or two are refused.
    expect(planGiftSets([c("uv_print", "thermos"), c("notebook", "notebook"), c("pen", "pen")], templates, { allowManualPrice: false })).toMatchObject({
      ok: false,
      code: "gift_set_box_mismatch",
    });
    expect(
      planGiftSets([c("uv_print", "thermos"), c("notebook", "notebook"), c("pen", "pen"), unit(), unit()], templates, { allowManualPrice: false }),
    ).toMatchObject({ ok: false, code: "gift_set_box_mismatch" });
    // A box role on a print line type is not a stock line.
    expect(
      planGiftSets(
        [c("uv_print", "thermos"), c("notebook", "notebook"), c("pen", "pen"), unit({ productType: "uv_print" })],
        templates,
        { allowManualPrice: false },
      ),
    ).toMatchObject({ ok: false, code: "gift_set_box_mismatch" });
    // The old one-line format is no longer accepted.
    expect(
      planGiftSets([setLine("uv_print", "ready", 4, { readyItemSku: "GIFT-SET-THERMOS" }, "pen_notebook_thermos")], templates, {
        allowManualPrice: false,
      }),
    ).toMatchObject({ ok: false });
    expect(isLegacyReadySetLine({ role: "ready" })).toBe(true);
    expect(isLegacyReadySetLine(d[0])).toBe(false);
  });

  it("dealer price of a ready set: split over the print lines, the stock line 0", () => {
    const t = templates.map((x) => (x.id === "pen_notebook_thermos" ? { ...x, dealerPriceMdl: 450 } : x));
    const VAR = "11111111-1111-4111-8111-111111111111";
    const line = (productType: string, role: "ready" | "box", zoneId?: string): GiftSetPlanLine => ({
      productType,
      quantity: 2,
      customerType: "dealer",
      set: { groupId: "g", templateId: "pen_notebook_thermos", quantity: 2, role, ...(zoneId ? { zoneId } : {}), readyVariantId: VAR, manualUnitPriceMdl: 999 },
      readyItemSku: "GIFT-SET-THERMOS",
      readyVariantSku: "GIFT-SET-THERMOS-RED",
      readyColourLabel: "красный",
      otherItem: role === "ready",
    });
    const plan = planGiftSets([line("uv_print", "ready", "thermos"), line("notebook", "ready", "notebook"), line("pen", "ready", "pen"), line("set_box", "box")], t, {
      allowManualPrice: false,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const d = [0, 1, 2, 3].map((i) => plan.byLine.get(i)!.data);
    expect(d.map((x) => x.priceSource)).toEqual(["dealer", "dealer", "dealer", "dealer"]);
    expect(sum(d.map((x) => x.lineTotalMdl))).toBe(900);
    expect(d[3]!.lineTotalMdl).toBe(0);
    expect(d[3]!.boxSku).toBe("GIFT-SET-THERMOS-RED");
  });

  it("zone weights default by id; pack notes and box sizes", () => {
    const res = validateGiftSetTemplates([
      { id: "c", name: "C", kind: "ready", retailPriceMdl: 600, readyItemSku: "X", zones: [{ id: "thermos", label: "Т", widthCm: 1, heightCm: 1 }] },
    ]);
    expect(res.ok && res.templates[0]!.zones[0]!.weight).toBe(311);
    expect(boxSizeFromSku("EW-BOX-300X230X85")).toBe("30×23×8,5");
    expect(boxSizeFromSku("EW-BOX-215X200X30")).toBe("21,5×20×3");
    expect(giftSetPackNote("assembled", "EW-BOX-300X230X85")).toBe("+ коробка 30×23×8,5");
    expect(giftSetPackNote("assembled", "BOX")).toBe("+ коробка BOX");
    expect(giftSetPackNote("assembled", null)).toBe(null);
    expect(giftSetPackNote("ready", null)).toBe("в коробке набора");
  });

  it("round-trips set data", () => {
    const plan = planGiftSets([setLine("mug", "mug", 1), setLine("notebook", "notebook", 1), setLine("pen", "pen", 1), box(1)], templates, {
      allowManualPrice: false,
    });
    for (const i of [0, 3]) {
      const d = plan.ok ? plan.byLine.get(i)!.data : null;
      expect(parseOrderLineSetData(JSON.parse(JSON.stringify(d)))).toEqual(d);
    }
    expect(parseOrderLineSetData({})).toBe(null);
  });
});

describe("ready set priced by its stock card (#12193)", () => {
  const VAR = "11111111-1111-4111-8111-111111111111";
  const card = { sellPriceMdl: 600, dealerPriceMdl: 310 };
  const readyLines = (
    customerType: "retail" | "dealer",
    price: GiftSetPlanLine["readyVariantPrice"],
    manualUnitPriceMdl: number | null = null,
  ): GiftSetPlanLine[] => {
    const line = (productType: string, role: "ready" | "box", zoneId?: string): GiftSetPlanLine => ({
      productType,
      quantity: 2,
      customerType,
      set: {
        groupId: "g",
        templateId: "pen_notebook_thermos",
        quantity: 2,
        role,
        ...(zoneId ? { zoneId } : {}),
        readyVariantId: VAR,
        manualUnitPriceMdl,
      },
      readyItemSku: "GIFT-SET-THERMOS",
      readyVariantSku: "GIFT-SET-THERMOS-BLACK",
      readyColourLabel: "чёрный",
      readyVariantPrice: price,
      otherItem: role === "ready",
    });
    return [line("uv_print", "ready", "thermos"), line("notebook", "ready", "notebook"), line("pen", "ready", "pen"), line("set_box", "box")];
  };
  const unitOf = (plan: ReturnType<typeof planGiftSets>) => {
    expect(plan.ok).toBe(true);
    if (!plan.ok) return null;
    const d = [0, 1, 2, 3].map((i) => plan.byLine.get(i)!.data);
    return { unit: d[0]!.unitPriceMdl, source: d[0]!.priceSource, total: sum(d.map((x) => x.lineTotalMdl)), box: d[3]!.lineTotalMdl };
  };

  it("dealer pays the colour variant's dealer price, not the template's retail", () => {
    expect(unitOf(planGiftSets(readyLines("dealer", card), templates, { allowManualPrice: false }))).toEqual({
      unit: 310,
      source: "dealer",
      total: 620,
      box: 0,
    });
  });

  it("retail customer pays the colour variant's sell price", () => {
    const res = unitOf(planGiftSets(readyLines("retail", { sellPriceMdl: 650, dealerPriceMdl: 310 }), templates, { allowManualPrice: false }));
    expect(res).toMatchObject({ unit: 650, source: "retail", total: 1300 });
  });

  it("empty card prices fall back to the template", () => {
    const t = templates.map((x) => (x.id === "pen_notebook_thermos" ? { ...x, dealerPriceMdl: 450 } : x));
    const empty = { sellPriceMdl: null, dealerPriceMdl: null };
    expect(unitOf(planGiftSets(readyLines("dealer", empty), t, { allowManualPrice: false }))).toMatchObject({ unit: 450, source: "dealer" });
    expect(unitOf(planGiftSets(readyLines("retail", empty), t, { allowManualPrice: false }))).toMatchObject({ unit: 600, source: "retail" });
    expect(unitOf(planGiftSets(readyLines("dealer", null), templates, { allowManualPrice: false }))).toMatchObject({ unit: 600, source: "retail" });
    // Only the dealer price empty: dealers pay the card's sell price (template has no dealer price).
    expect(
      unitOf(planGiftSets(readyLines("dealer", { sellPriceMdl: 580, dealerPriceMdl: null }), templates, { allowManualPrice: false })),
    ).toMatchObject({ unit: 580, source: "retail" });
  });

  it("staff manual price still wins; dealers never get one", () => {
    expect(unitOf(planGiftSets(readyLines("retail", card, 500), templates, { allowManualPrice: true }))).toMatchObject({
      unit: 500,
      source: "manual",
    });
    expect(unitOf(planGiftSets(readyLines("dealer", card, 500), templates, { allowManualPrice: false }))).toMatchObject({
      unit: 310,
      source: "dealer",
    });
  });

  it("a saved set keeps its stored price on edit", () => {
    const storedPrices = new Map([
      ["g", { templateId: "pen_notebook_thermos", customerType: "dealer" as const, unitPriceMdl: 600, priceSource: "retail" as const }],
    ]);
    expect(unitOf(planGiftSets(readyLines("dealer", card), templates, { allowManualPrice: false, storedPrices }))).toMatchObject({
      unit: 600,
    });
  });

  it("assembled sets keep the template price (a card price is ignored)", () => {
    const lines = [setLine("mug", "mug", 1), setLine("notebook", "notebook", 1), setLine("pen", "pen", 1), box(1)].map((l) => ({
      ...l,
      readyVariantPrice: card,
    }));
    const plan = planGiftSets(lines, templates, { allowManualPrice: false });
    expect(plan.ok && plan.byLine.get(0)!.data.unitPriceMdl).toBe(449);
    const a = templates.find((x) => x.id === "pen_notebook_mug")!;
    expect(readySetPricedTemplate(a, card)).toBe(a);
  });

  it("reads the card: sell price from 1 piece, dealer price as is", () => {
    expect(readySetVariantPrice({ priceTiers: [{ minQty: 10, priceMdl: 550 }, { minQty: 1, priceMdl: 600 }], dealerPriceMdl: 310 })).toEqual(card);
    expect(readySetVariantPrice({ priceTiers: [], dealerPriceMdl: null })).toEqual({ sellPriceMdl: null, dealerPriceMdl: null });
  });
});

describe("box line production status (follows its set)", () => {
  const l = (id: string, productType: string, productionStatus: string, setGroupId: string | null = "g") => ({ id, productType, productionStatus, setGroupId });
  it("DONE when every item is done, PRINTING when started, WAITING otherwise; only changes", () => {
    expect(giftSetBoxLineStatuses([l("m", "mug", "DONE"), l("p", "pen", "DONE"), l("b", "set_box", "WAITING")])).toEqual(new Map([["b", "DONE"]]));
    expect(giftSetBoxLineStatuses([l("m", "mug", "DONE"), l("p", "pen", "WAITING"), l("b", "set_box", "WAITING")])).toEqual(new Map([["b", "PRINTING"]]));
    expect(giftSetBoxLineStatuses([l("m", "mug", "NEEDS_LAYOUT"), l("p", "pen", "WAITING"), l("b", "set_box", "DONE")])).toEqual(new Map([["b", "WAITING"]]));
    expect(giftSetBoxLineStatuses([l("m", "mug", "DONE"), l("b", "set_box", "DONE"), l("x", "paper_print", "WAITING", null)]).size).toBe(0);
    // Another set's lines do not count.
    expect(giftSetBoxLineStatuses([l("m", "mug", "DONE"), l("p2", "pen", "WAITING", "h"), l("b", "set_box", "WAITING")])).toEqual(new Map([["b", "DONE"]]));
  });

  it("a ready set's stock line follows its thermos / notebook / pen lines the same way", () => {
    const set = [l("th", "uv_print", "DONE"), l("nb", "notebook", "PRINTING"), l("pen", "pen", "WAITING")];
    expect(giftSetBoxLineStatuses([...set, l("u", "set_box", "WAITING")])).toEqual(new Map([["u", "PRINTING"]]));
    expect(giftSetBoxLineStatuses([l("th", "uv_print", "DONE"), l("nb", "notebook", "DONE"), l("pen", "pen", "DONE"), l("u", "set_box", "PRINTING")])).toEqual(
      new Map([["u", "DONE"]]),
    );
    // «Нужен макет» on the thermos: back to waiting.
    expect(giftSetBoxLineStatuses([l("th", "uv_print", "NEEDS_LAYOUT"), l("nb", "notebook", "WAITING"), l("pen", "pen", "WAITING"), l("u", "set_box", "PRINTING")])).toEqual(
      new Map([["u", "WAITING"]]),
    );
  });
});

describe("set stock line names / set SKUs", () => {
  it("names an A/B box «Коробка набора · size», a C set item by its colour", () => {
    expect(giftSetBoxName("EW-BOX-300X230X85")).toBe("Коробка набора · 30×23×8,5");
    expect(giftSetBoxName("BOX-PLAIN")).toBe("Коробка набора · BOX-PLAIN");
    expect(giftSetStockLineName({ kind: "assembled", boxSku: "EW-BOX-215X200X30", roleLabel: "Коробка", readyColourLabel: undefined })).toBe(
      "Коробка набора · 21,5×20×3",
    );
    expect(giftSetStockLineName({ kind: "ready", boxSku: "GIFT-SET-THERMOS-RED", roleLabel: "Набор с термосом", readyColourLabel: "красный" })).toBe(
      "Набор с термосом · красный",
    );
  });

  it("recognises the ready set's variant SKUs (hidden on its print lines)", () => {
    expect(isGiftSetSku("GIFT-SET-THERMOS-BLACK")).toBe(true);
    expect(isGiftSetSku("gift-set-thermos-blue")).toBe(true);
    expect(isGiftSetSku("ARDENES_BLUE")).toBe(false);
    expect(isGiftSetSku(null)).toBe(false);
  });
});
