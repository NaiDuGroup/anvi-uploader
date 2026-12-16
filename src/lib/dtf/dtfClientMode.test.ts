import { describe, expect, it } from "vitest";
import {
  dtfDraftFromLineData,
  dtfDraftToInput,
  emptyDtfDraft,
  quoteDtfDraft,
  withDtfClientItemKind,
  withDtfClientMode,
  withDtfGarment,
  type DtfDraft,
} from "./dtfDraft";
import { dtfInputFromLineData } from "./dtfInputFromLineData";
import { toDtfPublicSummary } from "./dtfPublicSummary";
import { dealerEditDtfLineData } from "@/lib/dealerOrderEditView";
import { A4, CATALOG, LOGO } from "./dtfTestFixtures";
import type { DtfCatalogJson } from "./dtfDto";
import type { DtfLineData } from "./types";

/** A client's garment line: 1 piece, the A4 format, nothing preselected. */
function clientDraft(qty = 1): DtfDraft {
  const d = withDtfGarment(emptyDtfDraft(CATALOG), CATALOG, "client", null);
  return { ...d, sizes: d.sizes.map((s) => ({ ...s, quantityStr: String(qty) })) };
}

function quote(draft: DtfDraft, customer: "retail" | "dealer" = "retail", catalog: DtfCatalogJson = CATALOG): DtfLineData {
  const q = quoteDtfDraft(draft, customer, catalog);
  if (!q.ok) throw new Error(q.code);
  return q.data;
}

const PRESS_FEE_CATALOG: DtfCatalogJson = { ...CATALOG, settings: { ...CATALOG.settings, pressFeePerZoneMdl: 15 } };

describe("client's garment: «Нанести на изделие»", () => {
  it("starts in «apply» with no item and no place, and saves without a place", () => {
    const draft = clientDraft();
    expect(draft.clientMode).toBe("apply");
    expect(draft.clientItemKind).toBeUndefined();
    expect(draft.zones.map((z) => [z.placement, z.unplaced])).toEqual([["other", true]]);
    const input = dtfDraftToInput(draft);
    expect(input?.zones[0]).toMatchObject({ placement: "other", unplaced: true });
    const data = quote(draft);
    expect(data.clientMode).toBe("apply");
    expect(data.zones[0]).toMatchObject({ placement: "other", unplaced: true });
    expect(data.zones[0]?.placementNote).toBeUndefined();
  });

  it("the item and the place do not change the price", () => {
    const plain = quote(clientDraft(3)).pricing.totalSellPriceMdl;
    const shorts = withDtfClientItemKind(clientDraft(3), "bottoms");
    const placed: DtfDraft = {
      ...shorts,
      zones: shorts.zones.map((z) => ({ ...z, unplaced: undefined, placement: "other", placementNote: "Левая штанина спереди" })),
    };
    const data = quote(placed);
    expect(data.pricing.totalSellPriceMdl).toBe(plain);
    expect(data.clientItemKind).toBe("bottoms");
    expect(data.zones[0]).toMatchObject({ placement: "other", placementNote: "Левая штанина спереди" });
    expect(data.zones[0]?.unplaced).toBeUndefined();
  });

  it("keeps the name of an «other» item only for that kind (≤ 40 chars)", () => {
    const other = { ...withDtfClientItemKind(clientDraft(), "other"), clientItemNote: "  трусы " };
    expect(quote(other)).toMatchObject({ clientItemKind: "other", clientItemNote: "трусы" });
    const bag = { ...other, clientItemKind: "bag" as const };
    expect(quote(bag).clientItemNote).toBeUndefined();
    expect(dtfDraftToInput({ ...other, clientItemNote: "x".repeat(41) })).toBeNull();
  });

  it("a top keeps its T-shirt places; another item turns them into «по согласованию»", () => {
    const top = withDtfClientItemKind(clientDraft(), "top");
    const placed: DtfDraft = { ...top, zones: top.zones.map((z) => ({ ...z, unplaced: undefined, placement: "back" })) };
    expect(withDtfClientItemKind(placed, "hoodie").zones[0]?.placement).toBe("back");
    const shorts = withDtfClientItemKind(placed, "bottoms");
    expect(shorts.zones[0]).toMatchObject({ placement: "other", unplaced: true });
    // A suggested place of the old item goes, a typed one stays.
    const suggested: DtfDraft = {
      ...shorts,
      zones: [
        { ...shorts.zones[0]!, unplaced: undefined, placementNote: "Карман" },
        { id: "z2", placement: "other", placementNote: "на манжете", presetId: LOGO, widthStr: "", heightStr: "" },
      ],
    };
    const bag = withDtfClientItemKind(suggested, "bag", ["Левая штанина спереди", "Карман"]);
    expect(bag.zones.map((z) => [z.unplaced ?? false, z.placementNote ?? null])).toEqual([
      [true, null],
      [false, "на манжете"],
    ]);
    // Clearing the item keeps the places.
    expect(withDtfClientItemKind(bag, undefined).clientItemKind).toBeUndefined();
  });
});

describe("client's garment: «Только плёнка»", () => {
  it("without a retail no-press price costs the same as pressed (no line gets cheaper)", () => {
    const pressed = quote(clientDraft(3), "retail", PRESS_FEE_CATALOG);
    const film = quote(withDtfClientMode(clientDraft(3), "film"), "retail", PRESS_FEE_CATALOG);
    expect(film.clientMode).toBe("film");
    expect(film.zones.every((z) => z.noPress && z.unplaced && z.placement === "other")).toBe(true);
    expect(film.pricing.pressSellTotalMdl).toBe(0);
    expect(film.pricing.totalSellPriceMdl).toBe(pressed.pricing.totalSellPriceMdl);
    // A4 180 less the 7 % run discount (2+ pieces) = 165, plus the press fee 15.
    expect(film.pricing.totalSellPriceMdl).toBe(3 * (165 + 15));
  });

  it("uses the retail no-press price once the owner sets it", () => {
    const catalog: DtfCatalogJson = {
      ...PRESS_FEE_CATALOG,
      presets: PRESS_FEE_CATALOG.presets.map((p) => (p.id === A4 ? { ...p, retailNoPressPrice: 130 } : p)),
    };
    const film = quote(withDtfClientMode(clientDraft(3), "film"), "retail", catalog);
    // 130 less the 7 % run discount, rounded to 5 lei = 120; no press fee.
    expect(film.zones[0]?.unitPrintPriceMdl).toBe(120);
    expect(film.pricing.totalSellPriceMdl).toBe(360);
    expect(quote(withDtfClientMode(clientDraft(1), "film"), "retail", catalog).pricing.totalSellPriceMdl).toBe(130);
    // Pressing on the client's item is unchanged.
    expect(quote(clientDraft(3), "retail", catalog).pricing.totalSellPriceMdl).toBe(3 * (165 + 15));
  });

  it("still applies the print-only minimum", () => {
    const catalog: DtfCatalogJson = {
      ...CATALOG,
      presets: CATALOG.presets.map((p) => (p.id === LOGO ? { ...p, retailNoPressPrice: 30, dealerNoPressPrice: 10 } : p)),
    };
    const draft = withDtfClientMode(clientDraft(1), "film");
    const logo: DtfDraft = { ...draft, zones: draft.zones.map((z) => ({ ...z, presetId: LOGO })) };
    const retail = quote(logo, "retail", catalog);
    expect(retail.pricing.totalSellPriceMdl).toBe(CATALOG.settings.minimumPrintOnlyRetailMdl);
    const dealer = quote(logo, "dealer", catalog);
    expect(dealer.pricing.totalSellPriceMdl).toBe(CATALOG.settings.minimumPrintOnlyDealerMdl);
  });

  it("drops the item and the places, and survives edit / repeat / dealer edit", () => {
    const named = { ...withDtfClientItemKind(clientDraft(2), "other"), clientItemNote: "шторы" };
    const film = withDtfClientMode(named, "film");
    const input = dtfDraftToInput(film);
    expect(input?.clientItemKind).toBeUndefined();
    const data = quote(film);
    expect(data.clientItemKind).toBeUndefined();
    expect(dtfInputFromLineData(data)).toMatchObject({ clientMode: "film", garmentSource: "client" });
    const reopened = dtfDraftFromLineData(data, CATALOG);
    expect(reopened.clientMode).toBe("film");
    expect(quote(reopened).pricing.totalSellPriceMdl).toBe(data.pricing.totalSellPriceMdl);
    const dealerView = dealerEditDtfLineData(data);
    expect(dealerView).toMatchObject({ clientMode: "film" });
    expect((dealerView?.zones as { unplaced?: boolean }[])[0]?.unplaced).toBe(true);
    expect(toDtfPublicSummary(data)).toMatchObject({ clientMode: "film" });
  });

  it("is ignored on our stock item", () => {
    const stock = { ...emptyDtfDraft(CATALOG), clientMode: "film" as const, clientItemKind: "bag" as const };
    const withQty = { ...stock, sizes: stock.sizes.map((s) => ({ ...s, quantityStr: s.size === "M" ? "1" : "" })) };
    const input = dtfDraftToInput(withQty);
    expect(input?.clientMode).toBeUndefined();
    const data = quote(withQty);
    expect([data.clientMode, data.clientItemKind, data.zones[0]?.noPress]).toEqual([undefined, undefined, false]);
  });
});

describe("old client lines", () => {
  it("read as «apply» with their T-shirt place and the same price", () => {
    const old = quote(clientDraft(2));
    const legacy: DtfLineData = {
      ...old,
      clientMode: undefined,
      zones: old.zones.map((z) => ({ ...z, placement: "front_mid", unplaced: undefined })),
    };
    delete (legacy as Partial<DtfLineData>).clientMode;
    const draft = dtfDraftFromLineData(legacy, CATALOG);
    expect(draft.clientMode).toBeUndefined();
    expect(draft.zones[0]).toMatchObject({ placement: "front_mid" });
    expect(draft.zones[0]?.unplaced).toBeUndefined();
    const again = quote(draft);
    expect(again.zones[0]?.placement).toBe("front_mid");
    expect(again.pricing.totalSellPriceMdl).toBe(old.pricing.totalSellPriceMdl);
    // A client switch on an existing client line keeps the place.
    expect(withDtfGarment(draft, CATALOG, "client", null).zones[0]?.placement).toBe("front_mid");
  });
});
