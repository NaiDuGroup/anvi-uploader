import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";
vi.mock("server-only", () => ({}));
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import { en } from "@/lib/i18n/en";
import { studioSurfaces, thermosSpecs } from "@/lib/studio/surfaces";
import { rasterMeta } from "./fileMeta";
import type { FileMetaJson } from "./fileMetaFormat";
import { thermosArtworkProblem, thermosArtworkRule, thermosArtworkText, thermosDraftArtworkRule, thermosRuleCoversFile } from "./thermosArtwork";

const SIZE = { widthCm: 17, heightCm: 2.5 };
const meta = (over: Partial<FileMetaJson>): FileMetaJson => ({
  sizeBytes: 1, pixelWidth: null, pixelHeight: null, dpi: null, widthMm: null, heightMm: null, pageCount: null, metaStatus: "ok", ...over,
});
const page = (w: number, h: number) => meta({ widthMm: w * 10, heightMm: h * 10 });
const px = (w: number, h: number) => meta({ pixelWidth: w, pixelHeight: h });

describe("thermos artwork size", () => {
  it("takes the print size, turned or smaller in proportion", () => {
    for (const m of [page(17, 2.5), page(2.5, 17), page(8.5, 1.25), px(2008, 295), px(295, 2008), px(200, 30)]) {
      expect(thermosArtworkProblem(m, SIZE)).toBeNull();
    }
  });

  it("refuses a bigger file and other proportions", () => {
    expect(thermosArtworkProblem(page(10, 5), SIZE)).toEqual({ needed: SIZE, actual: { widthCm: 10, heightCm: 5 } });
    expect(thermosArtworkProblem(page(34, 5), SIZE)?.actual).toEqual({ widthCm: 34, heightCm: 5 });
    expect(thermosArtworkProblem(px(1000, 1000), SIZE)).toEqual({ needed: SIZE, actual: null });
  });

  it("never refuses what cannot be measured", () => {
    for (const m of [null, undefined, meta({ metaStatus: "missing" }), meta({ metaStatus: "unsupported" }), meta({})]) {
      expect(thermosArtworkProblem(m, SIZE)).toBeNull();
    }
  });

  it("the size named in the message comes from the line", () => {
    const wrong = thermosArtworkProblem(page(10, 5), SIZE)!;
    expect(thermosArtworkText(wrong, ru.fileMeta, "ru")).toBe("Нужен макет 17 × 2,5 см, а этот — 10 × 5 см");
    expect(thermosArtworkText(wrong, en.fileMeta, "en")).toBe("The artwork must be 17 × 2.5 cm, this one is 10 × 5 cm");
    expect(thermosArtworkText(wrong, ro.fileMeta, "ro")).toContain("17 × 2,5 cm");
    expect(thermosArtworkText(thermosArtworkProblem(px(9, 9), SIZE)!, ru.fileMeta, "ru")).toBe("Нужен макет 17 × 2,5 см — у этого другие пропорции");
    expect(thermosArtworkText(thermosArtworkProblem(page(10, 5), { widthCm: 12, heightCm: 3 })!, ru.fileMeta, "ru")).toContain("12 × 3 см");
  });

  it("applies to the main print of a stock thermos only", () => {
    const zones = [{ id: "main", ...SIZE }, { id: "z2", widthCm: 5, heightCm: 5 }];
    const rule = thermosArtworkRule({ source: "stock", item: { categoryCode: "thermoses" }, zones })!;
    expect(rule).toEqual({ size: SIZE, otherZoneTags: ["uv:z2"] });
    expect([undefined, null, "uv:main", "uv:gone", "uv:z2"].map((p) => thermosRuleCoversFile(rule, p))).toEqual([true, true, true, true, false]);
    expect(thermosArtworkRule({ source: "stock", item: { categoryCode: "pens" }, zones })).toBeNull();
    expect(thermosArtworkRule({ source: "client", item: null, zones })).toBeNull();
    expect(thermosArtworkRule(null)).toBeNull();
  });

  it("in the wizard: the card's fixed size wins over a typed one", () => {
    const draft = { source: "stock", variantId: "v", zones: [{ id: "main", widthStr: "10", heightStr: "3,5" }] };
    const card = (printArea: typeof SIZE | null, categoryCode = "thermoses") => [{ id: "v", categoryCode, printArea }];
    expect(thermosDraftArtworkRule(draft, card(SIZE))?.size).toEqual(SIZE);
    expect(thermosDraftArtworkRule(draft, card(null))?.size).toEqual({ widthCm: 10, heightCm: 3.5 });
    expect(thermosDraftArtworkRule(draft, card(SIZE, "pens"))).toBeNull();
    expect(thermosDraftArtworkRule({ ...draft, source: "client" }, card(SIZE))).toBeNull();
  });

  it.each(["along", "across"] as const)("our own Studio file passes (%s)", async (layout) => {
    const [spec] = thermosSpecs(studioSurfaces("thermos"), layout);
    // No bleed; an upright design is turned into the lying file (`exportStudioPng`).
    const [width, height] = spec!.turned ? [spec!.pxH, spec!.pxW] : [spec!.pxW, spec!.pxH];
    const png = await sharp({ create: { width, height, channels: 4, background: "#0000" } }).withMetadata({ density: spec!.dpi }).png().toBuffer();
    const facts = await rasterMeta(png);
    expect([facts.widthMm, facts.heightMm].map((n) => Math.round(n!))).toEqual([170, 25]);
    expect(thermosArtworkProblem(meta(facts), SIZE)).toBeNull();
  });
});
