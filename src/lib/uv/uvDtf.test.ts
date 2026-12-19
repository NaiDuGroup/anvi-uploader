import { describe, expect, it } from "vitest";
import { buildUvLineData } from "./buildUvLineData";
import { parseUvLineData } from "./parseUvLineData";
import { emptyUvStickersDraft, quoteUvDraft, uvDraftFromLineData, uvDraftToInput, withUvItem, withUvTechnique } from "./uvDraft";
import { uvInputFromLineData } from "./uvInputFromLineData";
import { uvLineInputSchema, type UvLineInput } from "./uvLineInput";
import { UvLineErrorCode } from "./uvLineCalc";
import { CATALOG, INK_COSTS, PEN } from "./uvTestFixtures";

/** UV-DTF films A + B at 9.90 lei/m each (INPRINT OtterPro 32 cm × 100 m, 990 lei a roll). */
const COSTS = { ...INK_COSTS, uvDtfFilmPerMeterMdl: 19.8 };
const ctx = { item: null, settings: CATALOG.settings, inkCosts: COSTS };

function stickers(widthCm: number, heightCm: number, quantity: number): UvLineInput {
  return uvLineInputSchema.parse({
    source: "stickers",
    technique: "transfer",
    quantity,
    zones: [{ id: "z1", placement: "front", widthCm, heightCm, whiteLayers: 2, varnish: true }],
  });
}

describe("UV-DTF stickers", () => {
  it("sells a full-width 29×42 sheet by the metre: 0.42 m × 500 = 210 retail, × 240 = 100 dealer", () => {
    const retail = buildUvLineData(stickers(29, 42, 1), "retail", ctx);
    expect(retail.technique).toBe("transfer");
    expect(retail.pricing.transferMeters).toBeCloseTo(0.42, 3);
    expect(retail.pricing.totalSellPriceMdl).toBe(210);
    const dealer = buildUvLineData(stickers(29, 42, 1), "dealer", ctx);
    expect(dealer.pricing.totalSellPriceMdl).toBe(100);
  });

  describe("always exactly two white layers (owner 2026-11-07)", () => {
    const ctx15 = { ...ctx, settings: { ...CATALOG.settings, whiteLayerSurchargePct: 15 } };
    function a3(whiteLayers: number, quantity = 1): UvLineInput {
      return uvLineInputSchema.parse({
        source: "stickers",
        technique: "transfer",
        quantity,
        zones: [{ id: "z1", placement: "as_is", widthCm: 29, heightCm: 42, whiteLayers, varnish: true }],
      });
    }

    it("accepts old payloads with any layer count and prices them as two (no +15%)", () => {
      const two = buildUvLineData(a3(2), "retail", ctx15);
      expect(two.pricing.totalSellPriceMdl).toBe(210);
      for (const layers of [0, 1, 3, 5]) {
        const input = a3(layers);
        expect(input.zones[0]!.whiteLayers).toBe(layers);
        const d = buildUvLineData(input, "retail", ctx15);
        expect(d.zones[0]!.whiteLayers).toBe(2);
        expect(d.pricing.whiteSurchargeTotalMdl).toBe(0);
        expect(d.pricing.totalSellPriceMdl).toBe(210);
        expect(d.consumption.whiteMl).toBe(two.consumption.whiteMl);
        expect(d.costs.whiteInkCostMdl).toBe(two.costs.whiteInkCostMdl);
      }
      expect(buildUvLineData(a3(4), "dealer", ctx15).pricing.totalSellPriceMdl).toBe(100);
    });

    it("a stock UV-DTF item also prints two layers", () => {
      const input = uvLineInputSchema.parse({
        source: "stock",
        technique: "transfer",
        variantId: PEN.id,
        quantity: 2,
        zones: [{ id: "z1", placement: "front", whiteLayers: 4, varnish: true }],
      });
      const d = buildUvLineData(input, "retail", { ...ctx15, item: PEN });
      expect(d.zones[0]!.whiteLayers).toBe(2);
      expect(d.pricing.whiteSurchargeTotalMdl).toBe(0);
      expect(d.pricing.totalSellPriceMdl).toBe(200);
    });

    it("the wizard sends two layers and old saved lines open with two", () => {
      const draft = emptyUvStickersDraft();
      const edited = {
        ...draft,
        zones: draft.zones.map((z) => ({ ...z, widthStr: "10", heightStr: "10", whiteLayers: 4 })),
      };
      expect(uvDraftToInput(edited)!.zones[0]!.whiteLayers).toBe(2);
      const saved = buildUvLineData(a3(2), "retail", ctx15);
      const old = { ...saved, zones: saved.zones.map((z) => ({ ...z, whiteLayers: 3 })) };
      expect(uvDraftFromLineData(old).zones[0]!.whiteLayers).toBe(2);
      expect(parseUvLineData(JSON.parse(JSON.stringify(old)))!.zones[0]!.whiteLayers).toBe(2);
    });
  });

  it("raises a small order to the UV-DTF minimum (100 retail, 50 dealer)", () => {
    expect(buildUvLineData(stickers(5, 5, 1), "retail", ctx).pricing.totalSellPriceMdl).toBe(100);
    expect(buildUvLineData(stickers(5, 5, 1), "dealer", ctx).pricing.totalSellPriceMdl).toBe(50);
  });

  it("costs film A + B per metre and ink with two white layers and varnish", () => {
    const d = buildUvLineData(stickers(29, 100, 1), "retail", ctx);
    expect(d.pricing.totalSellPriceMdl).toBe(500);
    expect(d.consumption.filmMeters).toBeCloseTo(1, 3);
    expect(d.costs.filmCostMdl).toBeCloseTo(19.8, 2);
    expect(d.zones[0]).toMatchObject({ whiteLayers: 2, varnish: true, primer: false, unitPrintPriceMdl: 0 });
    expect(d.consumption.whiteMl).toBeGreaterThan(d.consumption.cmykMl);
    expect(d.consumption.varnishMl).toBeGreaterThan(0);
    expect(d.costs.totalCostMdl).toBeCloseTo(
      d.costs.filmCostMdl! + d.costs.cmykInkCostMdl + d.costs.whiteInkCostMdl + d.costs.varnishCostMdl,
      2,
    );
  });

  it("lays many stickers out on the film width", () => {
    const d = buildUvLineData(stickers(10, 10, 20), "retail", ctx);
    // Two 10 cm stickers fit across 29 cm with the gap: 10 rows ≈ 1.05 m.
    expect(d.pricing.transferMeters!).toBeGreaterThan(1);
    expect(d.pricing.transferMeters!).toBeLessThan(1.1);
  });

  it("refuses a sticker wider than the film", () => {
    expect(() => buildUvLineData(stickers(35, 35, 1), "retail", ctx)).toThrowError(UvLineErrorCode.ZoneWiderThanFilm);
  });

  it("keeps the stock item price for a UV-DTF item (print included) and counts the film in the cost", () => {
    const input = uvLineInputSchema.parse({
      source: "stock",
      technique: "transfer",
      variantId: PEN.id,
      quantity: 2,
      zones: [{ id: "z1", placement: "front", whiteLayers: 2, varnish: true }],
    });
    const d = buildUvLineData(input, "retail", { ...ctx, item: PEN });
    expect(d.pricing.totalSellPriceMdl).toBe(200);
    expect(d.pricing.transferMeters).toBe(0);
    expect(d.consumption.filmMeters!).toBeGreaterThan(0);
    expect(d.costs.filmCostMdl!).toBeGreaterThan(0);
  });

  it("refuses stickers without UV-DTF", () => {
    const r = uvLineInputSchema.safeParse({
      source: "stickers",
      technique: "direct",
      quantity: 1,
      zones: [{ id: "z1", placement: "front", widthCm: 5, heightCm: 5 }],
    });
    expect(r.success).toBe(false);
  });
});

describe("UV-DTF draft", () => {
  it("starts stickers with two white layers and varnish, and round-trips through a saved line", () => {
    const draft = { ...emptyUvStickersDraft(), zones: emptyUvStickersDraft().zones.map((z) => ({ ...z, widthStr: "29", heightStr: "42" })) };
    expect(draft.zones[0]).toMatchObject({ whiteLayers: 2, varnish: true, primer: false });
    const input = uvDraftToInput(draft);
    expect(input).toMatchObject({ source: "stickers", technique: "transfer" });
    const q = quoteUvDraft(draft, "retail", { ...CATALOG, inkCosts: COSTS });
    if (!q.ok) throw new Error(q.code);
    expect(q.data.pricing.totalSellPriceMdl).toBe(210);
    const saved = parseUvLineData(JSON.parse(JSON.stringify(q.data)));
    expect(saved?.source).toBe("stickers");
    expect(uvInputFromLineData(saved)).toMatchObject({ source: "stickers", technique: "transfer" });
    expect(uvDraftFromLineData(saved!)).toMatchObject({ source: "stickers", technique: "transfer" });
  });

  it("switches a direct line to UV-DTF and back", () => {
    const direct = withUvItem(emptyUvStickersDraft(), CATALOG, "client", null);
    const back = withUvTechnique({ ...direct, technique: "transfer" }, "direct");
    expect(back.zones[0]).toMatchObject({ whiteLayers: 1, varnish: false });
    const again = withUvTechnique(back, "transfer");
    expect(again.zones[0]).toMatchObject({ whiteLayers: 2, varnish: true, primer: false });
  });

  it("picks UV-DTF for an item marked as UV-DTF (mugs without sublimation)", () => {
    const mug = { ...PEN, id: "mug-1", printNorms: { ...PEN.printNorms, transfer: true } };
    const cat = { ...CATALOG, items: [PEN, mug] };
    const d = withUvItem(withUvItem(emptyUvStickersDraft(), cat, "client", null), cat, "stock", "mug-1");
    expect(d.technique).toBe("transfer");
    expect(d.zones[0]).toMatchObject({ whiteLayers: 2, varnish: true });
    const pen = withUvItem(d, cat, "stock", PEN.id);
    expect(pen.technique ?? "direct").toBe("direct");
  });
});

describe("UV-DTF on the workshop board", () => {
  it("lists every sticker with its artwork for the UV-DTF film", async () => {
    const { groupLines } = await import("@/lib/workshopBoard/groupLines");
    const { collectUvDtfFilmTransfers, hasUvDtfLines } = await import("@/lib/dtf/dtfFilmLayout");
    const { uvZoneFilePaperType } = await import("./uvConstants");
    const data = buildUvLineData(stickers(6, 4, 5), "retail", ctx);
    const lineId = "o1-line";
    const order = {
      id: "o1",
      orderNumber: 9100,
      phone: "+37300000000",
      clientName: null,
      status: "SENT_TO_WORKSHOP",
      isPrio: false,
      unreadCommentCount: 0,
      commentCount: 0,
      createdAt: "2026-11-02T00:00:00.000Z",
      notes: null,
      orderLines: [
        {
          id: lineId,
          sortOrder: 0,
          productType: "uv_print",
          mugProductSnapshot: null,
          notebookProductSnapshot: null,
          penProductSnapshot: null,
          largeFormatLineData: null,
          uvLineData: JSON.parse(JSON.stringify(data)) as unknown,
          files: [],
        },
      ],
      files: [
        {
          id: "f1",
          fileName: "logo.png",
          fileUrl: "/logo.png",
          copies: 5,
          color: "color",
          paperType: uvZoneFilePaperType("z1"),
          pageCount: null,
          orderLineId: lineId,
        },
      ],
      productType: "uv_print",
      createdByName: null,
      sentToWorkshopByName: null,
    };
    const [section] = groupLines([order as Parameters<typeof groupLines>[0][number]]);
    const lines = section!.groups.flatMap((g) => g.lines);
    expect(hasUvDtfLines(lines)).toBe(true);
    const film = collectUvDtfFilmTransfers(lines);
    expect(film.transfers).toHaveLength(5);
    expect(film.transfers.every((t) => t.fileId === "f1" && t.widthCm === 6 && t.heightCm === 4)).toBe(true);
    expect(film.orderNumbers).toEqual([9100]);
  });

  it("puts a UV-DTF notebook (spiral LEYNAX) into the UV-DTF section with its covers on the film", async () => {
    const { groupLines } = await import("@/lib/workshopBoard/groupLines");
    const { collectUvDtfFilmTransfers, hasUvDtfLines, filmLineChoices } = await import("@/lib/dtf/dtfFilmLayout");
    const { notebookVariantToSnapshot } = await import("@/lib/notebook/notebookProductSnapshot");
    const lineId = "o2-line";
    const variant = {
      id: "11111111-1111-4111-8111-111111111111",
      sellPrice: 99,
      avgCost: null,
      purchaseCost: null,
      item: {
        sku: "NB7994S102",
        nameRo: "Blocnotes LEYNAX negru",
        nameRu: "Блокнот LEYNAX чёрный",
        nameEn: "Notebook LEYNAX Black",
        imageUrl: null,
        attributes: { printWidthCm: 13.8, printHeightCm: 18, printDpi: 300, binding: "spiral", uvDtf: true },
      },
    };
    const snap = notebookVariantToSnapshot(variant);
    expect(snap.uvDtf).toBe(true);
    expect(notebookVariantToSnapshot({ ...variant, item: { ...variant.item, attributes: { printWidthCm: 14, printHeightCm: 21 } } }).uvDtf).toBeUndefined();
    const order = {
      id: "o2",
      orderNumber: 9101,
      phone: "+37300000000",
      clientName: null,
      status: "SENT_TO_WORKSHOP",
      isPrio: false,
      unreadCommentCount: 0,
      commentCount: 0,
      createdAt: "2026-12-17T00:00:00.000Z",
      notes: null,
      orderLines: [
        {
          id: lineId,
          sortOrder: 0,
          productType: "notebook",
          mugProductSnapshot: null,
          notebookProductSnapshot: JSON.parse(JSON.stringify(snap)) as unknown,
          penProductSnapshot: null,
          largeFormatLineData: null,
          files: [],
        },
      ],
      files: [
        { id: "nb1", fileName: "cover.png", fileUrl: "/cover.png", copies: 2, color: "color", paperType: null, pageCount: null, orderLineId: lineId },
      ],
      productType: "notebook",
      createdByName: null,
      sentToWorkshopByName: null,
    };
    const [section] = groupLines([order as Parameters<typeof groupLines>[0][number]]);
    // UV-DTF is inside the one «UV» section since 2026-12-17: «UV-DTF · Блокноты».
    expect(section!.key).toBe("uv_print");
    expect(section!.subcategories?.map((c) => c.key)).toEqual(["uv_dtf_notebook"]);
    expect(section!.uvDtf?.totals.lineCount).toBe(1);
    expect(section!.groups[0]!.label).toContain("UV-DTF");
    const lines = section!.groups.flatMap((g) => g.lines);
    expect(hasUvDtfLines(lines)).toBe(true);
    const film = collectUvDtfFilmTransfers(lines);
    expect(film.transfers).toHaveLength(2);
    expect(film.transfers.every((t) => t.fileId === "nb1" && t.widthCm === 13.8 && t.heightCm === 18)).toBe(true);
    expect(section!.totals.totalLinearMeters).toBeGreaterThan(0.17);
    expect(filmLineChoices(lines, "uv_dtf")).toHaveLength(1);
    // Without the flag the notebook stays in its own section.
    const plain = { ...order, orderLines: [{ ...order.orderLines[0]!, notebookProductSnapshot: { ...snap, uvDtf: undefined } }] };
    const [plainSection] = groupLines([plain as Parameters<typeof groupLines>[0][number]]);
    // A plain notebook is printed by direct UV: «Блокноты» inside «UV-печать».
    expect(plainSection!.key).toBe("uv_print");
    expect(plainSection!.subcategories?.map((c) => c.key)).toEqual(["notebook"]);

    // QA 2026-12-17: a UV-DTF notebook without a print size, or without cover files,
    // is not dropped silently — it counts as «нет макета» so the film modal warns.
    const noSize = {
      ...order,
      orderLines: [{ ...order.orderLines[0]!, notebookProductSnapshot: { ...snap, printWidthCm: undefined, printHeightCm: undefined } }],
    };
    const noSizeLines = groupLines([noSize as Parameters<typeof groupLines>[0][number]]).flatMap((s) => s.groups.flatMap((g) => g.lines));
    expect(hasUvDtfLines(noSizeLines)).toBe(true);
    expect(filmLineChoices(noSizeLines, "uv_dtf")).toHaveLength(1);
    const noSizeFilm = collectUvDtfFilmTransfers(noSizeLines);
    expect(noSizeFilm.transfers).toHaveLength(0);
    // Its 2 copies (the cover file's copies) are missing.
    expect(noSizeFilm.missingArtworkCount).toBe(2);
    const noFiles = { ...order, files: [] };
    const noFilesLines = groupLines([noFiles as Parameters<typeof groupLines>[0][number]]).flatMap((s) => s.groups.flatMap((g) => g.lines));
    expect(filmLineChoices(noFilesLines, "uv_dtf")).toHaveLength(1);
    const noFilesFilm = collectUvDtfFilmTransfers(noFilesLines);
    expect(noFilesFilm.transfers).toHaveLength(0);
    // No files → quantity 0 on the board: still at least one missing notebook.
    expect(noFilesFilm.missingArtworkCount).toBe(1);
  });
});

describe("UV-DTF film download → «Печатается» (owner 2026-12-18)", () => {
  it("moves only the ticked waiting UV-DTF lines; printing / done / unticked / «Нужен макет» stay", async () => {
    const { uvDtfLinesToMarkPrinting } = await import("@/lib/dtf/dtfFilmLayout");
    const mk = (id: string, lineStatus: string, facts: unknown = { kind: "uv", data: { transfer: true, zones: [], quantity: 1 } }) =>
      ({ orderId: `o-${id}`, orderLineId: id, status: "SENT_TO_WORKSHOP", lineStatus, facts }) as unknown as import("@/lib/workshopBoard/types").WorkshopBoardLine;
    const lines = [
      mk("wait", "WAITING"),
      mk("printing", "PRINTING"),
      mk("done", "DONE"),
      mk("unticked", "WAITING"),
      mk("held", "NEEDS_LAYOUT"),
      mk("direct", "WAITING", { kind: "uv", data: { transfer: false, zones: [], quantity: 1 } }),
      mk("nb", "WAITING", { kind: "notebook", data: { transfer: true, quantity: 1 } }),
    ];
    const ticked = new Set(["wait", "printing", "done", "held", "direct", "nb"]);
    expect(uvDtfLinesToMarkPrinting(lines, ticked).map((l) => l.orderLineId)).toEqual(["wait", "nb"]);
  });
});
