import { describe, expect, it } from "vitest";
import type { UvStockItemJson } from "@/lib/uv/dto";
import { DEFAULT_GIFT_SET_TEMPLATES } from "./giftSet";
import {
  defaultGiftSetChoice,
  giftSetChoiceProblem,
  isReadyGiftSetSoldOut,
  giftSetComponentOptions,
  giftSetGroupSlotIds,
  giftSetLineInput,
  giftSetReservedStock,
  giftSetSavedHeldMap,
  giftSetItemAlt,
  placeGiftSetRows,
  giftSetRowPlans,
  giftSetShortNames,
  giftSetSwatchHex,
  colourFromName,
  giftSetRowTotals,
  giftSetPricedTemplate,
  readyGiftSetVariants,
  giftSetBoxRows,
  giftSetComponentTitle,
  withGiftSetBoxLines,
} from "./giftSetWizard";

const [A, B, C] = DEFAULT_GIFT_SET_TEMPLATES.map((t) => structuredClone(t)) as [
  (typeof DEFAULT_GIFT_SET_TEMPLATES)[number],
  (typeof DEFAULT_GIFT_SET_TEMPLATES)[number],
  (typeof DEFAULT_GIFT_SET_TEMPLATES)[number],
];

function item(id: string, sku: string, categoryCode: string, stockQuantity = 5): UvStockItemJson {
  return { id, sku, categoryCode, stockQuantity } as unknown as UvStockItemJson;
}

const catalogs = {
  uv: [
    item("p0", "ARDENES_BLACK", "pens", 0),
    item("p1", "ARDENES_BLUE", "pens"),
    item("px", "KIOTO_SET", "pens"),
    item("n1", "S3-KBL-A5", "notebooks"),
    item("c1", "GIFT-SET-THERMOS-BLACK", "gift_sets", 0),
    item("c2", "GIFT-SET-THERMOS-RED", "gift_sets"),
  ],
  sublimation: [item("m1", "S3-KKRK-330", "mugs"), item("m2", "S3-KB-450", "mugs")],
};

describe("gift set wizard", () => {
  it("offers the role's variants matching the template SKU glob", () => {
    expect(giftSetComponentOptions(A, "pen", catalogs).map((i) => i.id)).toEqual(["p0", "p1"]);
    expect(giftSetComponentOptions(A, "mug", catalogs).map((i) => i.id)).toEqual(["m1"]);
    expect(readyGiftSetVariants(C, catalogs.uv).map((i) => i.id)).toEqual(["c1", "c2"]);
  });

  it("defaults to in-stock variants and builds the rows", () => {
    const choice = defaultGiftSetChoice(A, catalogs);
    expect(choice.variants).toEqual({ mug: "m1", notebook: "n1", pen: "p1" });
    expect(giftSetChoiceProblem(A, choice)).toBe(null);
    expect(giftSetRowPlans(A, choice).map((r) => [r.productType, r.method, r.variantId])).toEqual([
      ["mug", "sublimation_print", "m1"],
      ["notebook", "uv_print", "n1"],
      ["pen", "uv_print", "p1"],
    ]);
    const ready = defaultGiftSetChoice(C, catalogs);
    expect(ready.readyVariantId).toBe("c2");
    expect(giftSetRowPlans(C, ready).map((r) => r.zoneId)).toEqual(["thermos", "notebook", "pen"]);
    expect(giftSetChoiceProblem(C, { ...ready, readyVariantId: null })).toBe("ready_item_missing");
  });

  it("sold-out colours: not the default, a problem in the dialog — except the colour the set was saved in", () => {
    const [black, red] = readyGiftSetVariants(C, catalogs.uv);
    const gone = { ...C, soldOutSkus: [red!.sku] };
    const choice = defaultGiftSetChoice(gone, catalogs);
    expect(choice.readyVariantId).toBe(black!.id);
    const uvItems = catalogs.uv;
    expect(giftSetChoiceProblem(gone, choice, { uvItems })).toBe(null);
    const picked = { ...choice, readyVariantId: red!.id, quantity: 3 };
    expect(giftSetChoiceProblem(gone, picked, { uvItems })).toBe("sold_out");
    expect(giftSetChoiceProblem(gone, picked, { uvItems, savedReady: { variantId: black!.id, quantity: 9 } })).toBe("sold_out");
    expect(giftSetChoiceProblem(gone, picked, { uvItems, savedReady: { variantId: red!.id, quantity: 3 } })).toBe(null);
    expect(giftSetChoiceProblem(gone, picked, { uvItems, savedReady: { variantId: red!.id, quantity: 2 } })).toBe("sold_out_quantity");
    const all = { ...C, soldOutSkus: [red!.sku, black!.sku] };
    expect(isReadyGiftSetSoldOut(gone, uvItems)).toBe(false);
    expect(isReadyGiftSetSoldOut(all, uvItems)).toBe(true);
    expect(defaultGiftSetChoice(all, catalogs).readyVariantId).toBe(null);
    expect(giftSetChoiceProblem(all, defaultGiftSetChoice(all, catalogs), { uvItems })).toBe("sold_out");
    // Nothing marked: as before.
    expect(giftSetChoiceProblem(C, picked, { uvItems })).toBe(null);
  });

  it("row totals add up to price × N (assembled and ready split by weight)", () => {
    const g = (groupId: string, templateId: string, role: string, quantity: number, manual: number | null = null, zoneId?: string) => ({
      groupId,
      templateId,
      role: role as "pen",
      quantity,
      manualUnitPriceMdl: manual,
      ...(zoneId ? { zoneId, readyVariantId: "v" } : {}),
    });
    const rows = [
      { slotId: "a", giftSet: g("1", B.id, "notebook", 2) },
      { slotId: "b", giftSet: g("1", B.id, "pen", 2) },
      { slotId: "c", giftSet: g("2", C.id, "ready", 3, null, "thermos") },
      { slotId: "d", giftSet: g("2", C.id, "ready", 3, null, "notebook") },
      { slotId: "f", giftSet: g("2", C.id, "ready", 3, null, "pen") },
      { slotId: "e", giftSet: null },
    ];
    const t = giftSetRowTotals(rows, [A, B, C], "retail", { allowManualPrice: true });
    expect((t.get("a") ?? 0) + (t.get("b") ?? 0)).toBe(598);
    expect([t.get("c"), t.get("d"), t.get("f")]).toEqual([933, 567, 300]);
    expect(t.has("e")).toBe(false);
    rows[0]!.giftSet!.manualUnitPriceMdl = 250;
    const manual = giftSetRowTotals(rows, [A, B, C], "retail", { allowManualPrice: true });
    expect((manual.get("a") ?? 0) + (manual.get("b") ?? 0)).toBe(500);
    const dealer = giftSetRowTotals(rows, [A, B, C], "dealer", { allowManualPrice: false });
    expect((dealer.get("a") ?? 0) + (dealer.get("b") ?? 0)).toBe(598);
    expect(giftSetGroupSlotIds("b", rows)).toEqual(["a", "b"]);
    expect(giftSetLineInput(rows[2]!.giftSet!)).toMatchObject({ role: "ready", zoneId: "thermos", readyVariantId: "v" });
    expect(giftSetGroupSlotIds("e", rows)).toEqual(["e"]);
  });

  it("ready set priced by the picked colour's stock card, as the server charges (#12193)", () => {
    const priced = (id: string, sku: string, sell: number | null, dealer: number | null): UvStockItemJson =>
      ({ ...item(id, sku, "gift_sets"), priceTiers: sell == null ? [] : [{ minQty: 1, priceMdl: sell }], dealerPriceMdl: dealer }) as UvStockItemJson;
    const uv = [priced("c1", "GIFT-SET-THERMOS-BLACK", null, null), priced("c2", "GIFT-SET-THERMOS-RED", 600, 310), priced("c3", "GIFT-SET-THERMOS-BLUE", 620, 320)];
    // Picked colour.
    expect(giftSetPricedTemplate(C, "c3", uv)).toMatchObject({ retailPriceMdl: 620, dealerPriceMdl: 320 });
    // No colour yet: the first colour with a price.
    expect(giftSetPricedTemplate(C, null, uv)).toMatchObject({ retailPriceMdl: 600, dealerPriceMdl: 310 });
    // A colour with an empty card: the template.
    expect(giftSetPricedTemplate(C, "c1", uv)).toMatchObject({ retailPriceMdl: 600, dealerPriceMdl: null });
    // Assembled: untouched.
    expect(giftSetPricedTemplate(A, null, uv)).toBe(A);
    const rows = (["thermos", "notebook", "pen"] as const).map((zoneId) => ({
      slotId: zoneId,
      giftSet: { groupId: "g", templateId: C.id, role: "ready" as const, quantity: 2, manualUnitPriceMdl: null, zoneId, readyVariantId: "c2" },
    }));
    const dealer = giftSetRowTotals(rows, [A, B, C], "dealer", { allowManualPrice: false, uvItems: uv });
    expect([...dealer.values()].reduce((s, x) => s + x, 0)).toBe(620);
    const retail = giftSetRowTotals(rows, [A, B, C], "retail", { allowManualPrice: true, uvItems: uv });
    expect([...retail.values()].reduce((s, x) => s + x, 0)).toBe(1200);
  });

  it("stock the unsaved order already takes: other sets / rows, boxes once per set, the edited saved set back", () => {
    const gs = (groupId: string, templateId: string, role: string, quantity: number, readyVariantId?: string) => ({
      groupId,
      templateId,
      role: role as "pen",
      quantity,
      manualUnitPriceMdl: null,
      ...(readyVariantId ? { zoneId: "thermos", readyVariantId } : {}),
    });
    const rows = [
      // Set A ×2 (new): mug, notebook, pen + one box per set.
      { slotId: "1", giftSet: gs("A1", A.id, "mug", 2), variantId: "mug-red", quantity: 2, saved: false },
      { slotId: "2", giftSet: gs("A1", A.id, "notebook", 2), variantId: "nb-blue", quantity: 2, saved: false },
      { slotId: "3", giftSet: gs("A1", A.id, "pen", 2), variantId: "pen-blue", quantity: 2, saved: false },
      // A loose pen row.
      { slotId: "4", giftSet: null, variantId: "pen-blue", quantity: 5, saved: false },
      // Set C ×1: three rows, one set item.
      { slotId: "5", giftSet: gs("C1", C.id, "ready", 1, "set-black"), variantId: null, quantity: 1, saved: false },
      { slotId: "6", giftSet: gs("C1", C.id, "ready", 1, "set-black"), variantId: null, quantity: 1, saved: false },
      // A saved row: already off the stock.
      { slotId: "7", giftSet: null, variantId: "nb-blue", quantity: 9, saved: true },
    ];
    const r = giftSetReservedStock(rows, [A, B, C], null);
    expect(r.get("mug-red")).toBe(2);
    expect(r.get("nb-blue")).toBe(2);
    expect(r.get("pen-blue")).toBe(7);
    expect(r.get(`box:${A.boxSku}`)).toBe(2);
    expect(r.get("set-black")).toBe(1);
    // Editing set A: its own rows do not count.
    const editA = giftSetReservedStock(rows, [A, B, C], "A1");
    expect(editA.get("mug-red")).toBeUndefined();
    expect(editA.get(`box:${A.boxSku}`)).toBeUndefined();
    expect(editA.get("pen-blue")).toBe(5);
    // Editing a saved set: its stock comes back.
    const saved = rows.map((x) => (x.giftSet?.groupId === "A1" ? { ...x, saved: true } : x));
    const back = giftSetReservedStock(saved, [A, B, C], "A1");
    expect(back.get("mug-red")).toBe(-2);
    expect(back.get(`box:${A.boxSku}`)).toBe(-2);
  });

  it("edit mode adds back only what the saved set holds on the ledger (short → «Закупка» holds 0)", () => {
    const gs = (groupId: string, templateId: string, role: string, quantity: number, readyVariantId?: string) => ({
      groupId,
      templateId,
      role: role as "pen",
      quantity,
      manualUnitPriceMdl: null,
      ...(readyVariantId ? { zoneId: role, readyVariantId } : {}),
    });
    const rows = [
      // Saved set C ×2, red: the set item was short → nothing written off.
      { slotId: "1", giftSet: gs("C1", C.id, "ready", 2, "set-red"), variantId: null, quantity: 2, saved: true },
      { slotId: "2", giftSet: gs("C1", C.id, "ready", 2, "set-red"), variantId: null, quantity: 2, saved: true },
      // Saved set A ×3: pen taken in full, notebook short, mug 1 of 3 (older partial), box taken.
      { slotId: "3", giftSet: gs("A1", A.id, "mug", 3), variantId: "mug-red", quantity: 3, saved: true },
      { slotId: "4", giftSet: gs("A1", A.id, "notebook", 3), variantId: "nb-blue", quantity: 3, saved: true },
      { slotId: "5", giftSet: gs("A1", A.id, "pen", 3), variantId: "pen-blue", quantity: 3, saved: true },
      // Saved set B ×1 with the same pen: its unit is not set A's to give back.
      { slotId: "6", giftSet: gs("B1", B.id, "pen", 1), variantId: "pen-blue", quantity: 1, saved: true },
    ];
    const held = giftSetSavedHeldMap([
      { setGroupId: "A1", variantId: "mug-red", sku: "MUG-RED", quantity: 1 },
      { setGroupId: "A1", variantId: "pen-blue", sku: "PEN-BLUE", quantity: 3 },
      { setGroupId: "A1", variantId: "box-a", sku: A.boxSku!, quantity: 3 },
      { setGroupId: "B1", variantId: "pen-blue", sku: "PEN-BLUE", quantity: 1 },
    ]);
    const editC = giftSetReservedStock(rows, [A, B, C], "C1", held);
    expect(editC.get("set-red")).toBeUndefined();
    expect(editC.size).toBe(0);
    const editA = giftSetReservedStock(rows, [A, B, C], "A1", held);
    expect(editA.get("mug-red")).toBe(-1);
    expect(editA.get("nb-blue")).toBeUndefined();
    expect(editA.get("pen-blue")).toBe(-3);
    expect(editA.get(`box:${A.boxSku}`)).toBe(-3);
    // Held set item of a ready set comes back once, not per row.
    const heldC = giftSetSavedHeldMap([{ setGroupId: "C1", variantId: "set-red", sku: "GIFT-SET-THERMOS-RED", quantity: 2 }]);
    expect(giftSetReservedStock(rows, [A, B, C], "C1", heldC).get("set-red")).toBe(-2);
    // Without ledger data: the ordered quantity (old behaviour).
    expect(giftSetReservedStock(rows, [A, B, C], "C1").get("set-red")).toBe(-2);
  });

  it("photo alt names the colour so the set's variants differ", () => {
    const set = { name: "GIFT", itemNames: { ru: "Набор: ручка + блокнот + термос" } };
    expect(giftSetItemAlt({ ...set, variantLabel: "красный" })).toBe("Набор: ручка + блокнот + термос · красный");
    expect(giftSetItemAlt({ ...set, variantLabel: null }, "синий")).toBe("Набор: ручка + блокнот + термос · синий");
    expect(giftSetItemAlt({ ...set, variantLabel: null })).toBe("Набор: ручка + блокнот + термос");
  });

  it("a new set goes after the existing lines; an edited set stays in place", () => {
    const r = (id: string) => ({ id });
    // Lines: A set (a1, a2), B set (b1), and the new row «n» added on top, picked as set C.
    const prev = [r("n"), r("a1"), r("a2"), r("b1")];
    const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
    expect(ids(placeGiftSetRows(prev, ["n"], [r("n"), r("c2"), r("c3")], [], { firstOld: 0, isNewSet: true }))).toEqual([
      "a1", "a2", "b1", "n", "c2", "c3",
    ]);
    // Editing set A (now 3 rows) keeps it first.
    const after = [r("a1"), r("a2"), r("b1"), r("n"), r("c2")];
    expect(ids(placeGiftSetRows(after, ["a1", "a2"], [r("a1"), r("a2"), r("a3")], [], { firstOld: 0, isNewSet: false }))).toEqual([
      "a1", "a2", "a3", "b1", "n", "c2",
    ]);
    // Editing set B in the middle, a leftover row kept right after it.
    expect(ids(placeGiftSetRows(after, ["b1"], [r("b9")], [r("b1")], { firstOld: 2, isNewSet: false }))).toEqual([
      "a1", "a2", "b9", "b1", "n", "c2",
    ]);
  });

  it("swatch colours from hex / name; short option names", () => {
    const v = (id: string, ru: string, colorHex: string | null, variantLabel: string | null = null) => ({
      id,
      name: ru,
      itemNames: { ru, ro: ru, en: ru },
      variantLabel,
      colorHex,
    });
    // Pens: every body hex is the default black → the name decides.
    expect(giftSetSwatchHex(v("p1", "Ручка белая", "#1f1f1f"))).toBe("#ffffff");
    expect(giftSetSwatchHex(v("p2", "Ручка синяя", "#1f1f1f"))).toBe("#1d4ed8");
    expect(giftSetSwatchHex(v("p3", "Ручка зеленая", "#1f1f1f"))).toBe("#16a34a");
    expect(giftSetSwatchHex(v("p4", "Ручка чёрная", "#1f1f1f"))).toBe("#1f1f1f");
    // Mugs: white body, colour inside → the name.
    expect(giftSetSwatchHex(v("m1", "Кружка цветная внутри и ручка 330 мл — красная", "#ffffff"))).toBe("#dc2626");
    expect(giftSetSwatchHex(v("m2", "Кружка цветная внутри и ручка 330 мл — желтая", "#ffffff"))).toBe("#facc15");
    expect(giftSetSwatchHex(v("m3", "Кружка цветная внутри и ручка 330 мл — оранжевая", "#ffffff"))).toBe("#f97316");
    expect(giftSetSwatchHex(v("m4", "Кружка — розовая", "#ffffff"))).toBe("#f472b6");
    // Notebooks: a real cover colour wins.
    expect(giftSetSwatchHex(v("n1", "Синий Блокнот A5", "#17579a"))).toBe("#17579a");
    // Ready set variants: label.
    expect(giftSetSwatchHex(v("s1", "Набор", null, "золотой"))).toBe("#c9a227");
    expect(giftSetSwatchHex(v("s2", "Набор", null, "серый"))).toBe("#9ca3af");
    expect(giftSetSwatchHex(v("x", "Что-то", null))).toBe("#e5e7eb");
    expect(colourFromName("Серебристая ручка")).toBe("#c0c0c0");

    const mugs = [
      v("m1", "Кружка цветная внутри и ручка 330 мл — красная", "#ffffff"),
      v("m2", "Кружка цветная внутри и ручка 330 мл — синяя", "#ffffff"),
    ];
    expect([...giftSetShortNames(mugs).values()]).toEqual(["красная", "синяя"]);
    expect([...giftSetShortNames([v("p1", "Ручка белая", null), v("p2", "Ручка синяя", null)]).values()]).toEqual(["белая", "синяя"]);
    expect([...giftSetShortNames([v("s1", "Набор", null, "чёрный")]).values()]).toEqual(["чёрный"]);
  });
});

describe("box row of a set (withGiftSetBoxLines / giftSetBoxRows)", () => {
  const VAR = "11111111-1111-4111-8111-111111111111";
  const set = (groupId: string, templateId: string, role: "mug" | "notebook" | "pen" | "ready", quantity: number, zoneId?: string) => ({
    groupId,
    templateId,
    role,
    quantity,
    manualUnitPriceMdl: null,
    ...(role === "ready" ? { readyVariantId: VAR, zoneId: zoneId ?? "thermos" } : {}),
  });
  const line = (productType: string, s?: ReturnType<typeof set>) => ({
    productType,
    customerType: "retail" as const,
    ...(s ? { set: s } : {}),
    files: [{ fileName: "a.png" }],
  });

  it("adds one stock line per set right after its last line (A ×2 box, B ×1 box, C set item), none for plain lines", () => {
    const lines = [
      line("paper_print"),
      line("mug", set("a", A.id, "mug", 2)),
      line("notebook", set("a", A.id, "notebook", 2)),
      line("pen", set("a", A.id, "pen", 2)),
      line("notebook", set("b", B.id, "notebook", 1)),
      line("pen", set("b", B.id, "pen", 1)),
      line("uv_print", set("c", C.id, "ready", 1, "thermos")),
      line("notebook", set("c", C.id, "ready", 1, "notebook")),
      line("pen", set("c", C.id, "ready", 1, "pen")),
    ];
    const out = withGiftSetBoxLines(lines, [A, B, C], new Map([["a", "line-box-a"], ["c", "line-unit-c"]]));
    expect(out.map((l) => l.productType)).toEqual([
      "paper_print", "mug", "notebook", "pen", "set_box", "notebook", "pen", "set_box", "uv_print", "notebook", "pen", "set_box",
    ]);
    expect(out[4]).toEqual({
      productType: "set_box",
      orderLineId: "line-box-a",
      quantity: 2,
      customerType: "retail",
      set: { groupId: "a", templateId: A.id, quantity: 2, role: "box", manualUnitPriceMdl: null },
      files: [],
    });
    expect(out[7]).toMatchObject({ quantity: 1, set: { groupId: "b", role: "box" } });
    expect("orderLineId" in out[7]!).toBe(false);
    expect("readyVariantId" in (out[7] as { set: object }).set).toBe(false);
    // C: the set item's stock line names the set's colour variant (the server resolves its SKU).
    expect(out[11]).toEqual({
      productType: "set_box",
      orderLineId: "line-unit-c",
      quantity: 1,
      customerType: "retail",
      set: { groupId: "c", templateId: C.id, quantity: 1, role: "box", manualUnitPriceMdl: null, readyVariantId: VAR },
      files: [],
    });
  });

  it("rebuilds box lines instead of doubling them, and skips a template without a box", () => {
    const once = withGiftSetBoxLines([line("notebook", set("b", B.id, "notebook", 3)), line("pen", set("b", B.id, "pen", 3))], [B]);
    const twice = withGiftSetBoxLines(once, [B]);
    expect(twice.filter((l) => l.productType === "set_box")).toHaveLength(1);
    const unboxed = withGiftSetBoxLines([line("notebook", set("b", B.id, "notebook", 3))], [{ ...B, boxSku: null }]);
    expect(unboxed.map((l) => l.productType)).toEqual(["notebook"]);
  });

  it("box rows follow the set's last row with the set's quantity", () => {
    const rows = [
      { slotId: "s1", giftSet: set("a", A.id, "mug", 2) },
      { slotId: "s2", giftSet: set("a", A.id, "notebook", 2) },
      { slotId: "s3", giftSet: null },
      { slotId: "s4", giftSet: set("c", C.id, "ready", 1) },
    ];
    const boxes = giftSetBoxRows(rows, [A, B, C], new Map([[VAR, { sku: "GIFT-SET-THERMOS-BLACK", label: "чёрный" }]]));
    expect([...boxes.keys()]).toEqual(["s2", "s4"]);
    expect(boxes.get("s2")).toEqual({
      groupId: "a",
      afterSlotId: "s2",
      boxSku: "EW-BOX-300X230X85",
      name: "Коробка набора · 30×23×8,5",
      quantity: 2,
      kind: "assembled",
    });
    expect(boxes.get("s4")).toEqual({
      groupId: "c",
      afterSlotId: "s4",
      boxSku: "GIFT-SET-THERMOS-BLACK",
      name: "Набор с термосом · чёрный",
      quantity: 1,
      kind: "ready",
      variantId: VAR,
    });
    // Colour not in the catalog: still a row (the server checks the variant).
    expect(giftSetBoxRows(rows, [A, B, C]).get("s4")).toMatchObject({ boxSku: "", name: "Набор с термосом" });
  });
});

describe("giftSetComponentTitle", () => {
  const named = (ru: string) => ({ variantLabel: null, itemNames: { ru }, name: ru }) as unknown as UvStockItemJson;
  it("names the product next to the component", () => {
    expect(
      giftSetComponentTitle("Кружка", "S3-K*-3*", [
        named("Кружка цветная внутри и ручка 330 мл — красная"),
        named("Кружка цветная внутри и ручка 330 мл — синяя"),
      ]),
    ).toBe("Кружка — Кружка цветная внутри и ручка 330 мл");
    expect(giftSetComponentTitle("Блокнот", "S3-*-A5", [named("Блокнот Красный A5"), named("Синий Блокнот A5")])).toBe("Блокнот — Блокнот A5");
    // Names only repeat the component: the SKU family of the template.
    expect(giftSetComponentTitle("Ручка", "ARDENES_*", [named("Ручка чёрная"), named("Ручка синяя")])).toBe("Ручка — ARDENES");
    expect(giftSetComponentTitle("Ручка", "", [])).toBe("Ручка");
  });
});
