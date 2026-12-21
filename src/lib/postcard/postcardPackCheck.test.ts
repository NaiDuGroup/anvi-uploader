import { describe, expect, it } from "vitest";
import sharp from "sharp";
import type { FileMetaJson } from "@/lib/files/fileMetaFormat";
import { artworkProblem, lineArtworkRule } from "@/lib/files/lineArtwork";
import { buildPostcardLineData } from "./postcard";
import { cardPackFromPicks, cardPackFromStored, setCardPackBack, type CardPackFile } from "./postcardPackDraft";
import { checkCardPackFiles, isWholeImage, type PackFileFact } from "./postcardPackCheck";

const TRIM = { widthCm: 5.5, heightCm: 8 };
const meta = (m: Partial<FileMetaJson>): FileMetaJson => ({
  sizeBytes: 1,
  pixelWidth: null,
  pixelHeight: null,
  dpi: null,
  widthMm: null,
  heightMm: null,
  pageCount: null,
  metaStatus: "ok",
  ...m,
});
const px = (pixelWidth: number, pixelHeight: number): PackFileFact => ({ meta: meta({ pixelWidth, pixelHeight }), broken: false });
const pack = (...names: string[]) => cardPackFromPicks(names.map((n) => ({ file: new File(["x"], n), path: n, archive: null }))).draft;
const by = (facts: Record<string, PackFileFact | undefined>) => (f: CardPackFile) => facts[f.name];

describe("checkCardPackFiles", () => {
  it("refuses exactly what the server refuses", () => {
    // The rule of a line the builder stores, as `assertLineArtwork` reads it.
    const built = buildPostcardLineData({
      paperSnapshot: { id: "p", name: "300", sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 12, dealerPricePerSheet: 5 },
      avgPaperCostPerSheet: null,
      presetId: "custom",
      trimWidthCm: 5.5,
      trimHeightCm: 8,
      sides: "one",
      quantity: 1,
      options: { purpose: "card", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false },
      customerType: "retail",
    });
    if (!built.ok) throw new Error(built.code);
    const rule = lineArtworkRule({ productType: "postcard", businessCardLineData: built.data })!;
    const files = [px(697, 992), px(992, 697), px(650, 945), px(670, 992), px(712, 992), px(684, 973), px(679, 966), px(600, 854), px(1000, 1000)];
    for (const fact of files) {
      const { problems } = checkCardPackFiles(pack("a.jpg"), TRIM, () => fact);
      const { pixelWidth: w, pixelHeight: h } = fact.meta!;
      expect([w, h, problems.length > 0]).toEqual([w, h, artworkProblem(fact.meta, rule.size, rule) != null]);
    }
  });

  it("lists every bad front and back in use with its reason", () => {
    const d = pack("back.jpg", "1.jpg", "2.jpg", "3.jpg", "4.pdf");
    const facts = by({
      "back.jpg": px(1000, 1000),
      "1.jpg": px(697, 992),
      "2.jpg": px(349, 496),
      "3.jpg": { meta: null, broken: true },
      "4.pdf": { meta: meta({ widthMm: 100, heightMm: 150, pageCount: 1 }), broken: false },
    });
    const { problems, pending, total } = checkCardPackFiles(d, TRIM, facts);
    expect([pending, total]).toEqual([0, 5]);
    expect(problems.map((p) => [p.file.name, p.kind])).toEqual([["2.jpg", "small"], ["3.jpg", "broken"], ["4.pdf", "shape"], ["back.jpg", "shape"]]);
    expect(problems[0]).toMatchObject({ dpi: 149, needed: { widthCm: 5.9, heightCm: 8.4 } });
    expect(problems[2]).toMatchObject({ actual: { widthCm: 10, heightCm: 15 } });
    // A back nobody uses is not sent.
    expect(checkCardPackFiles(setCardPackBack(d, "all", null), TRIM, facts).problems.map((p) => p.file.name)).not.toContain("back.jpg");
  });

  it("broken files are found before a size is typed; files still being read are counted", () => {
    const d = pack("1.jpg", "2.jpg", "3.jpg");
    const r = checkCardPackFiles(d, null, by({ "1.jpg": px(10, 1000), "2.jpg": { meta: null, broken: true } }));
    expect(r).toMatchObject({ pending: 1, total: 3 });
    expect(r.problems.map((p) => p.file.name)).toEqual(["2.jpg"]);
  });

  it("files already on the order pass while the size stays, as on the server", () => {
    const d = cardPackFromStored({ separateSets: true, cards: [{ front: "u/1", back: null, copies: 1, group: "" }] }, [{ id: "f", fileName: "1.jpg", fileUrl: "u/1" }]);
    const bad = () => px(1000, 1000);
    expect(checkCardPackFiles(d, TRIM, bad, TRIM).problems).toEqual([]);
    expect(checkCardPackFiles(d, TRIM, bad, { widthCm: 6, heightCm: 8 }).problems).toHaveLength(1);
    expect(checkCardPackFiles(d, TRIM, bad, null).problems).toHaveLength(1);
  });
});

describe("isWholeImage", () => {
  const image = () => sharp({ create: { width: 300, height: 200, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 40 }, background: "#fff" } });
  it("takes whole JPEG and PNG, refuses cut-off ones and other files", async () => {
    for (const bytes of [await image().jpeg().toBuffer(), await image().jpeg({ progressive: true }).toBuffer(), await image().withMetadata({ density: 300 }).jpeg().toBuffer(), await image().png().toBuffer()]) {
      const b = new Uint8Array(bytes);
      expect(isWholeImage(b)).toBe(true);
      expect(isWholeImage(b.slice(0, Math.floor(b.length / 2)))).toBe(false);
      expect(isWholeImage(b.slice(0, b.length - 12))).toBe(false);
    }
    expect(isWholeImage(new TextEncoder().encode("not a picture"))).toBe(false);
    expect(isWholeImage(new Uint8Array())).toBe(false);
  });
});
