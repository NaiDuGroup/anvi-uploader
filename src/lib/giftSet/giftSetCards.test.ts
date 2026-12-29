import { describe, expect, it } from "vitest";
import type { UvStockItemJson } from "@/lib/uv/dto";
import { DEFAULT_GIFT_SET_TEMPLATES, validateGiftSetTemplates } from "./giftSet";
import {
  giftSetCardPhoto,
  giftSetCardPrice,
  giftSetContentsLine,
  giftSetGalleryPhotos,
  giftSetQuickChoice,
  giftSetSameFileSources,
  giftSetUnitStock,
  parseGiftSetQuantity,
  withGiftSetManualPrice,
  withGiftSetQuantity,
} from "./giftSetCards";
import { defaultGiftSetChoice, giftSetRowTotals, type GiftSetRowAssign } from "./giftSetWizard";

const [A, B, C] = DEFAULT_GIFT_SET_TEMPLATES.map((t) => structuredClone(t)) as [
  (typeof DEFAULT_GIFT_SET_TEMPLATES)[number],
  (typeof DEFAULT_GIFT_SET_TEMPLATES)[number],
  (typeof DEFAULT_GIFT_SET_TEMPLATES)[number],
];

function item(
  id: string,
  sku: string,
  categoryCode: string,
  stockQuantity = 5,
  extra: Partial<UvStockItemJson> = {},
): UvStockItemJson {
  return { id, sku, categoryCode, stockQuantity, imageUrl: null, priceTiers: [], dealerPriceMdl: null, ...extra } as unknown as UvStockItemJson;
}

const catalogs = {
  uv: [
    item("p1", "ARDENES_BLUE", "pens", 5, { imageUrl: "https://cdn/pen.jpg" }),
    item("n1", "S3-KBL-A5", "notebooks", 5, { imageUrl: "https://cdn/nb.jpg" }),
    item("c1", "GIFT-SET-THERMOS-BLACK", "gift_sets", 0, {
      imageUrl: "https://cdn/black.jpg",
      priceTiers: [{ minQty: 1, priceMdl: 650 }],
      dealerPriceMdl: 520,
    } as Partial<UvStockItemJson>),
    item("c2", "GIFT-SET-THERMOS-RED", "gift_sets", 4, {
      imageUrl: "https://cdn/red.jpg",
      priceTiers: [{ minQty: 1, priceMdl: 640 }],
    } as Partial<UvStockItemJson>),
  ],
  sublimation: [item("m1", "S3-KKRK-330", "mugs", 5, { imageUrl: "https://cdn/mug.jpg" })],
};

describe("gift set cards", () => {
  it("names what a set holds in one short line", () => {
    expect(giftSetContentsLine(A)).toBe("кружка · блокнот · ручка · коробка 30×23×8,5");
    expect(giftSetContentsLine(B)).toBe("блокнот · ручка · коробка 21,5×20×3");
    expect(giftSetContentsLine({ ...B, boxSku: null })).toBe("блокнот · ручка");
    expect(giftSetContentsLine(C)).toBe("термос · блокнот · ручка");
  });

  it("picture: template photo → ready item photo → collage of the default items → icon", () => {
    expect(giftSetCardPhoto(A, { templateImageUrl: "https://cdn/set-a.jpg", catalogs })).toEqual({ kind: "photo", url: "https://cdn/set-a.jpg" });
    expect(giftSetCardPhoto(A, { catalogs })).toEqual({
      kind: "collage",
      urls: ["https://cdn/mug.jpg", "https://cdn/nb.jpg", "https://cdn/pen.jpg"],
    });
    // The rows' own items (a mug swapped in the order) win over the defaults.
    expect(giftSetCardPhoto(B, { catalogs, itemIds: ["n1", null] })).toEqual({ kind: "photo", url: "https://cdn/nb.jpg" });
    expect(giftSetCardPhoto(B, { catalogs: { uv: [], sublimation: [] } })).toEqual({ kind: "icon" });
    // Ready: the template photo, a pointed colour over it, else the first colour photo.
    expect(giftSetCardPhoto(C, { catalogs })).toEqual({ kind: "photo", url: "https://cdn/black.jpg" });
    expect(giftSetCardPhoto(C, { catalogs, templateImageUrl: "https://cdn/set-c.jpg" })).toEqual({ kind: "photo", url: "https://cdn/set-c.jpg" });
    expect(giftSetCardPhoto(C, { catalogs, templateImageUrl: "https://cdn/set-c.jpg", readyVariantId: "c2" })).toEqual({
      kind: "photo",
      url: "https://cdn/red.jpg",
    });
    expect(giftSetCardPhoto(C, { catalogs: { uv: [], sublimation: [] } })).toEqual({ kind: "icon" });
  });

  it("big view lists the set photo, then every default item / every colour, each once", () => {
    expect(giftSetGalleryPhotos(A, { templateImageUrl: "https://cdn/set-a.jpg", catalogs })).toEqual([
      "https://cdn/set-a.jpg",
      "https://cdn/mug.jpg",
      "https://cdn/nb.jpg",
      "https://cdn/pen.jpg",
    ]);
    expect(giftSetGalleryPhotos(C, { catalogs })).toEqual(["https://cdn/black.jpg", "https://cdn/red.jpg"]);
    expect(giftSetGalleryPhotos(C, { catalogs, templateImageUrl: "https://cdn/black.jpg" })).toEqual([
      "https://cdn/black.jpg",
      "https://cdn/red.jpg",
    ]);
    expect(giftSetGalleryPhotos(B, { catalogs: { uv: [], sublimation: [] } })).toEqual([]);
  });

  it("card price follows the price type (ready: the colour's stock card)", () => {
    expect(giftSetCardPrice(A, "retail", catalogs.uv)).toBe(449);
    expect(giftSetCardPrice({ ...A, dealerPriceMdl: 380 }, "dealer", catalogs.uv)).toBe(380);
    expect(giftSetCardPrice(A, "dealer", catalogs.uv)).toBe(449);
    expect(giftSetCardPrice(C, "retail", catalogs.uv, "c2")).toBe(640);
    expect(giftSetCardPrice(C, "dealer", catalogs.uv, "c1")).toBe(520);
  });

  it("a card click is the dialog's default choice ×1; a ready set takes the clicked colour", () => {
    expect(giftSetQuickChoice(A, catalogs)).toEqual(defaultGiftSetChoice(A, catalogs));
    expect(giftSetQuickChoice(A, catalogs)?.quantity).toBe(1);
    // No colour clicked: the first colour in stock.
    expect(giftSetQuickChoice(C, catalogs)?.readyVariantId).toBe("c2");
    expect(giftSetQuickChoice(C, catalogs, "c1")?.readyVariantId).toBe("c1");
    // A colour of another item is ignored.
    expect(giftSetQuickChoice(C, catalogs, "p1")?.readyVariantId).toBe("c2");
  });

  it("a sold-out colour is never added: another colour by default, nothing when it (or every colour) is clicked", () => {
    const redGone = { ...C, soldOutSkus: ["gift-set-thermos-red"] };
    // Red is in stock, black is at 0 — the owner's mark counts, not the stock.
    expect(giftSetQuickChoice(redGone, catalogs)?.readyVariantId).toBe("c1");
    expect(giftSetQuickChoice(redGone, catalogs, "c1")?.readyVariantId).toBe("c1");
    expect(giftSetQuickChoice(redGone, catalogs, "c2")).toBe(null);
    const allGone = { ...C, soldOutSkus: ["GIFT-SET-THERMOS-RED", "GIFT-SET-THERMOS-BLACK"] };
    expect(giftSetQuickChoice(allGone, catalogs)).toBe(null);
    expect(giftSetQuickChoice(allGone, catalogs, "c1")).toBe(null);
    // The card shows a colour that can be ordered.
    expect(giftSetCardPhoto({ ...C, soldOutSkus: ["GIFT-SET-THERMOS-BLACK"] }, { catalogs })).toEqual({ kind: "photo", url: "https://cdn/red.jpg" });
    expect(giftSetCardPhoto(allGone, { catalogs })).toEqual({ kind: "photo", url: "https://cdn/black.jpg" });
  });

  it("parses the number of sets", () => {
    expect(parseGiftSetQuantity("10")).toBe(10);
    expect(parseGiftSetQuantity(" 3 ")).toBe(3);
    expect(parseGiftSetQuantity("0")).toBe(null);
    expect(parseGiftSetQuantity("")).toBe(null);
    expect(parseGiftSetQuantity("2,5")).toBe(null);
    expect(parseGiftSetQuantity("10000")).toBe(null);
    expect(parseGiftSetQuantity("9999")).toBe(9999);
  });

  const gs = (groupId: string, role: GiftSetRowAssign["role"], quantity = 1): GiftSetRowAssign => ({
    groupId,
    templateId: A.id,
    role,
    quantity,
    manualUnitPriceMdl: null,
  });

  it("the block's quantity changes every row of the set only (same rows as the dialog with N)", () => {
    const assigns = {
      a: { copiesStr: "1", linePriceStr: "", giftSet: gs("g1", "mug") },
      b: { copiesStr: "1", linePriceStr: "", giftSet: gs("g1", "notebook") },
      c: { copiesStr: "1", linePriceStr: "", giftSet: gs("g1", "pen") },
      d: { copiesStr: "7", linePriceStr: "", giftSet: gs("g2", "pen") },
      e: { copiesStr: "2", linePriceStr: "", giftSet: null },
    };
    const next = withGiftSetQuantity(assigns, "g1", 10);
    expect(["a", "b", "c"].map((id) => [next[id]!.copiesStr, next[id]!.giftSet!.quantity])).toEqual([
      ["10", 10],
      ["10", 10],
      ["10", 10],
    ]);
    expect(next.d).toBe(assigns.d);
    expect(next.e).toBe(assigns.e);
    // Totals: 449 × 10 split 160 / 189 / 100.
    const totals = giftSetRowTotals(
      ["a", "b", "c"].map((slotId) => ({ slotId, giftSet: next[slotId]!.giftSet })),
      [A],
      "retail",
      { allowManualPrice: true },
    );
    expect([...totals.values()].reduce((s, x) => s + x, 0)).toBe(4490);
  });

  it("«Своя цена за набор» sets / clears the price on the set's rows", () => {
    const assigns = { a: { giftSet: gs("g1", "mug") }, b: { giftSet: gs("g1", "pen") }, c: { giftSet: gs("g2", "pen") } };
    const priced = withGiftSetManualPrice(assigns, "g1", 399.999);
    expect(priced.a!.giftSet!.manualUnitPriceMdl).toBe(400);
    expect(priced.b!.giftSet!.manualUnitPriceMdl).toBe(400);
    expect(priced.c).toBe(assigns.c);
    expect(withGiftSetManualPrice(priced, "g1", null).a!.giftSet!.manualUnitPriceMdl).toBe(null);
    expect(withGiftSetManualPrice(priced, "g1", 0).a!.giftSet!.manualUnitPriceMdl).toBe(null);
  });

  it("«Тот же файл»: rows of the same set with a file, for a row without one", () => {
    const rows = [
      { slotId: "a", giftSet: gs("g1", "mug"), hasArtwork: true },
      { slotId: "b", giftSet: gs("g1", "notebook"), hasArtwork: false },
      { slotId: "c", giftSet: gs("g1", "pen"), hasArtwork: true, linkOnly: true },
      { slotId: "d", giftSet: gs("g2", "pen"), hasArtwork: true },
      { slotId: "e", giftSet: null, hasArtwork: true },
    ];
    expect(giftSetSameFileSources(rows, "b")).toEqual([{ slotId: "a", role: "mug" }]);
    expect(giftSetSameFileSources(rows, "a")).toEqual([]);
    expect(giftSetSameFileSources(rows, "e")).toEqual([]);
    expect(giftSetSameFileSources(rows, "missing")).toEqual([]);
    const ready = [
      { slotId: "t", giftSet: { ...gs("g3", "ready"), zoneId: "thermos" }, hasArtwork: true },
      { slotId: "n", giftSet: { ...gs("g3", "ready"), zoneId: "notebook" }, hasArtwork: false },
    ];
    expect(giftSetSameFileSources(ready, "n")).toEqual([{ slotId: "t", role: "ready", zoneId: "thermos" }]);
    // The same file on two rows (one took «Тот же файл») is offered once.
    const shared = { name: "logo.png" };
    const same = [
      { slotId: "a", giftSet: gs("g1", "mug"), hasArtwork: true, fileKey: shared },
      { slotId: "b", giftSet: gs("g1", "notebook"), hasArtwork: true, fileKey: shared },
      { slotId: "c", giftSet: gs("g1", "pen"), hasArtwork: false },
    ];
    expect(giftSetSameFileSources(same, "c")).toEqual([{ slotId: "a", role: "mug" }]);
  });

  it("unit stock left after the unsaved order, and the «Закупка» shortage", () => {
    expect(giftSetUnitStock(12, 2, 10)).toEqual({ left: 10, short: false });
    expect(giftSetUnitStock(12, 3, 10)).toEqual({ left: 9, short: true });
    expect(giftSetUnitStock(undefined, 0, 1)).toBe(null);
  });

  it("templates keep an optional stock photo key; anything else is dropped, old templates stay valid", () => {
    const ok = validateGiftSetTemplates([
      { ...A, imageUrl: "catalog/stock/1798-abc-set.jpg" },
      { ...B, imageUrl: "https://evil.example/x.jpg" },
      { ...C },
    ]);
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.templates[0]!.imageUrl).toBe("catalog/stock/1798-abc-set.jpg");
    expect("imageUrl" in ok.templates[1]!).toBe(false);
    expect("imageUrl" in ok.templates[2]!).toBe(false);
  });
});
