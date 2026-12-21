import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";
vi.mock("server-only", () => ({}));
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import { en } from "@/lib/i18n/en";
import { STUDIO_DEFAULT_PRINT, studioSurfaces, thermosSpecs, type StudioSurfaceSpec } from "@/lib/studio/surfaces";
import { rasterMeta } from "./fileMeta";
import type { FileMetaJson } from "./fileMetaFormat";
import {
  ARTWORK_SIZE_CODE,
  artworkErrorText,
  artworkProblem,
  artworkProblemOf,
  artworkProblemText,
  ArtworkSizeError,
  lineArtworkRule,
  ruleCoversFile,
  replacementMinDpi,
  ruleSizeForFile,
  sublimationDraftArtworkRule,
  uvDraftArtworkRule,
  wholeSheetArtworkRule,
  type LineArtworkRule,
} from "./lineArtwork";
import { buildPostcardLineData, POSTCARD_DEFAULTS } from "@/lib/postcard/postcard";

const SIZE = { widthCm: 17, heightCm: 2.5 };
const meta = (over: Partial<FileMetaJson>): FileMetaJson => ({
  sizeBytes: 1, pixelWidth: null, pixelHeight: null, dpi: null, widthMm: null, heightMm: null, pageCount: null, metaStatus: "ok", ...over,
});
const page = (w: number, h: number) => meta({ widthMm: w * 10, heightMm: h * 10 });
const px = (w: number, h: number, dpi: number | null = null) =>
  meta({ pixelWidth: w, pixelHeight: h, dpi, ...(dpi ? { widthMm: (w / dpi) * 25.4, heightMm: (h / dpi) * 25.4 } : {}) });
const plain: Pick<LineArtworkRule, "card"> = {};

describe("artworkProblem: an exact size", () => {
  it("a picture by its proportions only: 300, 96 and 72 dpi, turned or smaller, all pass", () => {
    for (const m of [px(2008, 295, 300), px(2008, 295, 72), px(1600, 235, 96), px(295, 2008, 72), px(200, 29), px(2008, 296)]) {
      expect(artworkProblem(m, SIZE, plain)).toBeNull();
    }
  });

  it("a picture of other proportions is refused, whatever it says about its size", () => {
    expect(artworkProblem(px(1000, 1000, 300), SIZE, plain)).toEqual({ needed: SIZE, actual: null, reason: "proportions" });
    // #11605: Marius.jpg 1600 × 581 at 96 dpi on a 21 × 9.6 mug (+26 %).
    expect(artworkProblem(px(1600, 581, 96), { widthCm: 21, heightCm: 9.6 }, plain)?.reason).toBe("proportions");
    // 4 % off is too much, 2 % is fine.
    expect(artworkProblem(px(2088, 295), SIZE, plain)).not.toBeNull();
    expect(artworkProblem(px(2048, 295), SIZE, plain)).toBeNull();
  });

  it("a PDF by its page: within 3 % / 3 mm either way round, not smaller, not bigger", () => {
    for (const m of [page(17, 2.5), page(2.5, 17), page(17.2, 2.6), page(16.8, 2.4)]) expect(artworkProblem(m, SIZE, plain)).toBeNull();
    expect(artworkProblem(page(10, 5), SIZE, plain)).toEqual({ needed: SIZE, actual: { widthCm: 10, heightCm: 5 }, reason: "size" });
    expect(artworkProblem(page(8.5, 1.25), SIZE, plain)?.reason).toBe("size");
    expect(artworkProblem(page(34, 5), SIZE, plain)?.actual).toEqual({ widthCm: 34, heightCm: 5 });
    expect(artworkProblem(page(22, 9.6), { widthCm: 21, heightCm: 9.6 }, plain)?.reason).toBe("size");
  });

  it("a size that cannot be read: refused for customers only; a missing file or no facts never", () => {
    const unsupported = meta({ metaStatus: "unsupported" });
    expect(artworkProblem(unsupported, SIZE, plain)).toBeNull();
    expect(artworkProblem(unsupported, SIZE, plain, { strict: true })).toEqual({ needed: SIZE, actual: null, reason: "unreadable" });
    expect(artworkProblem(meta({}), SIZE, plain, { strict: true })?.reason).toBe("unreadable");
    for (const m of [null, undefined, meta({ metaStatus: "missing" })]) {
      expect(artworkProblem(m, SIZE, plain, { strict: true })).toBeNull();
    }
  });
});

describe("artworkProblem: cards and flyers (trim + bleed)", () => {
  const trim = { widthCm: 9, heightCm: 5 };
  const card: Pick<LineArtworkRule, "card"> = { card: { bleedCm: 0.2, allowNoBleed: false } };
  const flyer: Pick<LineArtworkRule, "card"> = { card: { bleedCm: 0.2, allowNoBleed: true } };

  it("takes the bleed footprint, turned too; refuses the finished size on a card, not on a flyer", () => {
    expect(artworkProblem(page(9.4, 5.4), trim, card)).toBeNull();
    expect(artworkProblem(page(5.4, 9.4), trim, card)).toBeNull();
    expect(artworkProblem(px(1110, 638), trim, card)).toBeNull();
    expect(artworkProblem(page(9, 5), trim, card)).toMatchObject({ reason: "no_bleed", needed: { widthCm: 9.4, heightCm: 5.4 }, trim });
    expect(artworkProblem(page(9, 5), trim, flyer)).toBeNull();
    // A print PDF: trim box 9 × 5, the bleed in its media box.
    expect(artworkProblem(meta({ widthMm: 90, heightMm: 50, mediaWidthMm: 94, mediaHeightMm: 54 }), trim, card)).toBeNull();
    expect(artworkProblem(page(14, 14), trim, flyer)?.reason).toBe("size");
    // A phone screenshot on an A6 flyer (#11608): another shape.
    expect(artworkProblem(px(1206, 2622), { widthCm: 10.5, heightCm: 14.8 }, flyer)?.reason).toBe("proportions");
  });
});

describe("lineArtworkRule", () => {
  const uv = (over: Record<string, unknown> = {}) => ({
    source: "stock",
    item: { itemId: "i1", variantId: "v1", categoryCode: "pens" },
    zones: [
      { id: "main", widthCm: 5, heightCm: 0.6, customSize: false },
      { id: "z2", widthCm: 3, heightCm: 3, customSize: true },
    ],
    ...over,
  });

  it("UV: the card's main print; extra zones pass; a typed size or a client item has none; thermoses always", () => {
    const rule = lineArtworkRule({ productType: "uv_print", uvLineData: uv() })!;
    expect(rule.size).toEqual({ widthCm: 5, heightCm: 0.6 });
    expect([undefined, null, "uv:main", "uv:gone", "uv:z2"].map((p) => ruleCoversFile(rule, p))).toEqual([true, true, true, true, false]);
    const typed = uv({ zones: [{ id: "main", widthCm: 5, heightCm: 2, customSize: true }] });
    expect(lineArtworkRule({ productType: "uv_print", uvLineData: typed })).toBeNull();
    expect(lineArtworkRule({ productType: "uv_print", uvLineData: { ...typed, item: { itemId: "t", categoryCode: "thermoses" } } })?.size).toEqual({ widthCm: 5, heightCm: 2 });
    expect(lineArtworkRule({ productType: "uv_print", uvLineData: uv({ source: "client", item: null }) })).toBeNull();
    expect(lineArtworkRule({ productType: "uv_print", uvLineData: null })).toBeNull();
  });

  it("a ready gift set: every print place has its own size", () => {
    const zones = [
      { id: "t", widthCm: 17, heightCm: 2.5, customSize: false },
      { id: "n", widthCm: 14.5, heightCm: 21, customSize: true },
      { id: "p", widthCm: 5, heightCm: 0.6, customSize: true },
    ];
    const rule = lineArtworkRule({ productType: "uv_print", uvLineData: uv({ zones }), setData: { kind: "ready" } })!;
    expect(["uv:t", "uv:n", "uv:p", null].map((p) => ruleSizeForFile(rule, p))).toEqual([SIZE, { widthCm: 14.5, heightCm: 21 }, { widthCm: 5, heightCm: 0.6 }, SIZE]);
  });

  it("mugs, notebooks, pens: the snapshot's print area (an old mug: the classic 21 × 9.6), never «другая»", () => {
    expect(lineArtworkRule({ productType: "mug", mugProductSnapshot: { id: "m", sku: "M", printWidthCm: 20, printHeightCm: 8 } })?.size).toEqual({ widthCm: 20, heightCm: 8 });
    expect(lineArtworkRule({ productType: "mug", mugProductSnapshot: { id: "m", sku: "M" } })?.size).toEqual({ widthCm: 21, heightCm: 9.6 });
    expect(lineArtworkRule({ productType: "mug", mugProductSnapshot: { id: "m", isOther: true } })).toBeNull();
    expect(lineArtworkRule({ productType: "notebook", notebookProductSnapshot: { id: "n", printWidthCm: 14, printHeightCm: 21.4 } })?.size).toEqual({ widthCm: 14, heightCm: 21.4 });
    expect(lineArtworkRule({ productType: "pen", penProductSnapshot: { id: "p", printWidthCm: 4, printHeightCm: 1.5 } })?.size).toEqual({ widthCm: 4, heightCm: 1.5 });
    expect(lineArtworkRule({ productType: "pen", penProductSnapshot: null })).toBeNull();
  });

  it("sublimation: a stock item's print size; pillows and client items have none", () => {
    const data = (categoryCode: string, source = "stock") => ({ source, item: { itemId: "s", categoryCode }, printSize: { widthCm: 20, heightCm: 8 } });
    expect(lineArtworkRule({ productType: "sublimation_print", sublimationLineData: data("mugs") })?.size).toEqual({ widthCm: 20, heightCm: 8 });
    expect(lineArtworkRule({ productType: "sublimation_print", sublimationLineData: data("pillows") })).toBeNull();
    // Puzzles fit any picture themselves (cut to fill or white fields, said to the customer).
    expect(lineArtworkRule({ productType: "sublimation_print", sublimationLineData: data("puzzles") })).toBeNull();
    expect(lineArtworkRule({ productType: "sublimation_print", sublimationLineData: data("xmas_balls") })).toBeNull();
    // A mouse pad lies on a flat sheet too, but its file must have the exact size.
    expect(lineArtworkRule({ productType: "sublimation_print", sublimationLineData: data("mouse_pads") })).not.toBeNull();
    expect(lineArtworkRule({ productType: "sublimation_print", sublimationLineData: { ...data("mugs", "client"), item: null } })).toBeNull();
  });

  it("cards / flyers / postcards: trim and bleed; print-shop fits and stickers have none", () => {
    const bc = { cardWidthCm: 9.4, cardHeightCm: 5.4, cardTrimWidthCm: 9, cardTrimHeightCm: 5, bleedCm: 0.2 };
    expect(lineArtworkRule({ productType: "business_card", businessCardLineData: bc })).toMatchObject({ size: { widthCm: 9, heightCm: 5 }, card: { bleedCm: 0.2, allowNoBleed: false } });
    expect(lineArtworkRule({ productType: "flyer", businessCardLineData: bc })?.card?.allowNoBleed).toBe(true);
    expect(lineArtworkRule({ productType: "business_card", businessCardLineData: { cardWidthCm: 9.4, cardHeightCm: 5.4 } })?.size).toEqual({ widthCm: 9, heightCm: 5 });
    expect(lineArtworkRule({ productType: "flyer", businessCardLineData: { ...bc, artworkFit: "cover" } })).toBeNull();
    expect(lineArtworkRule({ productType: "sticker_sheet", businessCardLineData: bc })).toBeNull();
  });

  it("a whole-sheet postcard: the sheet itself, proportions either way round, no bleed (A4+ and A3+)", () => {
    for (const [format, sheet] of [["A4+", { widthCm: 22.5, heightCm: 32 }], ["A3+", { widthCm: 32, heightCm: 45 }]] as const) {
      const r = buildPostcardLineData({
        paperSnapshot: { id: "p", name: "300", gsm: 300, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 2, retailPricePerSheet: 12, dealerPricePerSheet: 8 } as never,
        avgPaperCostPerSheet: null,
        presetId: "custom" as never,
        trimWidthCm: 0,
        trimHeightCm: 0,
        sides: "one",
        quantity: 3,
        options: { purpose: "postcard", format, wholeSheet: true, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false },
        customerType: "retail",
        settings: POSTCARD_DEFAULTS,
      });
      if (!r.ok) throw new Error(r.code);
      const rule = lineArtworkRule({ productType: "postcard", businessCardLineData: r.data })!;
      expect(rule).toEqual(wholeSheetArtworkRule(sheet));
      expect(rule.card).toBeUndefined();
    }
    // An old line without the trim fields: the postcard's sheet.
    expect(lineArtworkRule({ productType: "postcard", businessCardLineData: { cardWidthCm: 32, cardHeightCm: 45, bleedCm: 0, postcard: { wholeSheet: true, sheetWidthCm: 32, sheetHeightCm: 45 } } })?.size).toEqual({ widthCm: 32, heightCm: 45 });
  });

  it("whole-sheet files: an A4 / A4+ picture either way round passes; a phone photo or a square one is refused; a PDF likewise", () => {
    const rule = wholeSheetArtworkRule({ widthCm: 22.5, heightCm: 32 });
    // A4 at 300 dpi, A4+ at 150 dpi, turned, a 72 dpi export.
    for (const m of [px(2480, 3508, 300), px(1329, 1890, 150), px(3508, 2480), px(638, 907, 72)]) expect(artworkProblem(m, rule.size, rule)).toBeNull();
    // The audit's stretches: 3:4 (6.4 %), 2:3 (5.5 %), square (42 %).
    for (const m of [px(3024, 4032), px(4000, 6000), px(3000, 3000)]) {
      expect(artworkProblem(m, rule.size, rule)).toEqual({ needed: rule.size, actual: null, reason: "proportions" });
    }
    expect(artworkProblem(page(22.5, 32), rule.size, rule)).toBeNull();
    expect(artworkProblem(page(32, 22.5), rule.size, rule)).toBeNull();
    // A PDF prints at its real size (owner 2026-12-21): A4 either way round fits A4+; much smaller or larger pages are refused.
    for (const m of [page(21, 29.7), page(29.7, 21)]) expect(artworkProblem(m, rule.size, rule)).toBeNull();
    for (const m of [page(20, 20), page(21, 27.9), page(10.5, 14.8), page(29.7, 42)]) {
      expect(artworkProblem(m, rule.size, rule)).toMatchObject({ needed: rule.size, reason: "size" });
    }
    // A picture that prints at its real size passes by it, whatever its proportions; nothing taken before is refused now.
    expect(artworkProblem(px(3780, 2480, 300), rule.size, rule)).toBeNull();
    expect(artworkProblem(px(3780, 2480, 300), rule.size, plain)?.reason).toBe("proportions");
    expect(artworkProblem(px(4000, 3000, 72), rule.size, rule)?.reason).toBe("proportions");
    // Every other exact size still goes by the page.
    expect(artworkProblem(page(21, 29.7), rule.size, plain)?.reason).toBe("size");
    // A size we cannot read: customers refused, staff and dealers let through.
    expect(artworkProblem(meta({ metaStatus: "unsupported" }), rule.size, rule)).toBeNull();
    expect(artworkProblem(meta({ metaStatus: "unsupported" }), rule.size, rule, { strict: true })?.reason).toBe("unreadable");
  });

  it("customer-chosen sizes keep their warnings: paper, large format, DTF, custom items", () => {
    for (const productType of ["paper_print", "large_format_print", "dtf_apparel", "custom_item"]) {
      expect(lineArtworkRule({ productType })).toBeNull();
    }
  });
});

describe("rules while the wizard is filled in", () => {
  const draft = { source: "stock", variantId: "v", zones: [{ id: "main", widthStr: "10", heightStr: "3,5" }, { id: "z2", widthStr: "3", heightStr: "3" }] };
  const items = (printArea: typeof SIZE | null, categoryCode = "thermoses") => [{ id: "v", categoryCode, printArea }];

  it("UV: the card's size wins; a thermos without one takes the typed size; other items without one have none", () => {
    expect(uvDraftArtworkRule(draft, items(SIZE))?.size).toEqual(SIZE);
    expect(uvDraftArtworkRule(draft, items(SIZE, "pens"))?.otherZoneTags).toEqual(["uv:z2"]);
    expect(uvDraftArtworkRule(draft, items(null))?.size).toEqual({ widthCm: 10, heightCm: 3.5 });
    expect(uvDraftArtworkRule(draft, items(null, "pens"))).toBeNull();
    expect(uvDraftArtworkRule({ ...draft, source: "client" }, items(SIZE))).toBeNull();
  });

  it("sublimation: the card's size, not on pillows", () => {
    expect(sublimationDraftArtworkRule({ source: "stock", variantId: "v" }, items(SIZE, "mugs"))?.size).toEqual(SIZE);
    expect(sublimationDraftArtworkRule({ source: "stock", variantId: "v" }, items(SIZE, "pillows"))).toBeNull();
    expect(sublimationDraftArtworkRule({ source: "stock", variantId: "v" }, items(SIZE, "puzzles"))).toBeNull();
    expect(sublimationDraftArtworkRule({ source: "stock", variantId: "v" }, items(SIZE, "mouse_pads"))).toMatchObject({ size: SIZE });
  });
});

describe("messages and the server answer", () => {
  it("names the sizes from the line, in three languages", () => {
    const wrong = artworkProblem(page(10, 5), SIZE, plain)!;
    expect(artworkProblemText(wrong, ru.fileMeta, "ru")).toBe("Нужен макет 17 × 2,5 см, а этот — 10 × 5 см");
    expect(artworkProblemText(wrong, en.fileMeta, "en")).toBe("The artwork must be 17 × 2.5 cm, this one is 10 × 5 cm");
    expect(artworkProblemText(wrong, ro.fileMeta, "ro")).toContain("17 × 2,5 cm");
    expect(artworkProblemText(artworkProblem(px(9, 9), SIZE, plain)!, ru.fileMeta, "ru")).toBe("Нужен макет 17 × 2,5 см — у этого другие пропорции");
    expect(artworkProblemText({ needed: SIZE, actual: null, reason: "unreadable" }, ru.fileMeta, "ru")).toContain("PDF, PNG или JPG");
    expect(artworkProblemText({ needed: { widthCm: 9.4, heightCm: 5.4 }, actual: null, reason: "no_bleed", trim: { widthCm: 9, heightCm: 5 } }, ru.fileMeta, "ru")).toContain("с вылетами (готовый размер 9 × 5 см)");
    // An answer of the thermos-only rule (no reason): still told.
    expect(artworkProblemText({ needed: SIZE, actual: { widthCm: 10, heightCm: 5 } }, ru.fileMeta, "ru")).toBe("Нужен макет 17 × 2,5 см, а этот — 10 × 5 см");
  });

  it("a replaced file of a mug, notebook or pen: not under 150 dpi", () => {
    expect(["mug", "notebook", "pen"].map(replacementMinDpi)).toEqual([150, 150, 150]);
    expect(["uv_print", "sublimation_print", "business_card", "paper_print"].map(replacementMinDpi)).toEqual([undefined, undefined, undefined, undefined]);
    const pen = { widthCm: 5, heightCm: 0.6 };
    const minDpi = replacementMinDpi("pen");
    // Made at exactly 150 dpi, turned too: rounding to whole pixels does not refuse it. The dpi written in the file means nothing.
    for (const m of [px(295, 35, 150), px(35, 295), px(295, 35, 72), px(394, 47), px(591, 71), px(1181, 142)]) {
      expect(artworkProblem(m, pen, plain, { minDpi })).toBeNull();
    }
    const low = artworkProblem(px(197, 24, 300), pen, plain, { minDpi })!;
    expect(low).toEqual({ needed: pen, actual: null, reason: "low_dpi", dpi: 100, minDpi: 150 });
    expect(artworkProblemText(low, ru.fileMeta, "ru")).toBe("Нужен макет 5 × 0,6 см, не меньше 150 dpi. У этого при таком размере только 100 dpi");
    expect(artworkProblemOf({ code: ARTWORK_SIZE_CODE, artwork: low })).toEqual(low);
    // Elsewhere (sites, other products) the resolution stays a warning.
    expect(artworkProblem(px(197, 24), pen, plain)).toBeNull();
    expect(artworkProblem(px(300, 300), pen, plain, { minDpi })?.reason).toBe("proportions");
  });

  it("reads the 422 body, the old thermos code too", () => {
    const artwork = { needed: SIZE, actual: null, reason: "proportions", fileName: "a.png" };
    expect(artworkProblemOf({ code: ARTWORK_SIZE_CODE, artwork })).toEqual(artwork);
    expect(artworkProblemOf({ code: "thermos_artwork_size", artwork })).toEqual(artwork);
    expect(artworkProblemOf({ code: "other", artwork })).toBeNull();
    expect(artworkErrorText(new ArtworkSizeError(artwork as never), ru.fileMeta, "ru")).toBe("a.png: Нужен макет 17 × 2,5 см — у этого другие пропорции");
  });
});

describe("files our own editors make pass", () => {
  const png = async (spec: StudioSurfaceSpec, turned = false) => {
    const [width, height] = turned ? [spec.pxH, spec.pxW] : [spec.pxW, spec.pxH];
    const buf = await sharp({ create: { width, height, channels: 4, background: "#0000" } }).withMetadata({ density: spec.dpi }).png().toBuffer();
    return meta(await rasterMeta(buf));
  };

  it.each(["along", "across"] as const)("thermos Studio (%s)", async (layout) => {
    const [spec] = thermosSpecs(studioSurfaces("thermos"), layout);
    expect(artworkProblem(await png(spec!, spec!.turned), SIZE, plain, { strict: true })).toBeNull();
  });

  it.each(["mug", "notebook", "pen"] as const)("%s Studio on its default print area", async (kind) => {
    const [spec] = studioSurfaces(kind);
    const print = STUDIO_DEFAULT_PRINT[kind];
    expect(artworkProblem(await png(spec!), { widthCm: print.widthCm, heightCm: print.heightCm }, plain, { strict: true })).toBeNull();
  });

  it("the shop's card editor: 94 × 54 mm with bleed on a 9 × 5 card", async () => {
    const [spec] = studioSurfaces("card");
    expect(artworkProblem(await png(spec!), { widthCm: 9, heightCm: 5 }, { card: { bleedCm: 0.2, allowNoBleed: false } }, { strict: true })).toBeNull();
  });
});
