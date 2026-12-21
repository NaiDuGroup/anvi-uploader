import { describe, expect, it } from "vitest";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream, type PDFRef } from "pdf-lib";

/** Where each image of a content stream lands: «a 0 0 d e f cm» matrices multiplied out. */
function imagePlacements(content: string): { x: number; y: number; w: number; h: number; name: string }[] {
  return [...content.matchAll(/q\s([\s\S]*?)Q/g)].flatMap((block) => {
    const name = /\/(\S+) Do/.exec(block[1]!)?.[1];
    if (!name) return [];
    let [a, d, e, f] = [1, 1, 0, 0];
    for (const m of block[1]!.matchAll(/([-\d.]+) 0 0 ([-\d.]+) ([-\d.]+) ([-\d.]+) cm/g)) {
      const [na, nd, ne, nf] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
      e += a * ne;
      f += d * nf;
      a *= na;
      d *= nd;
    }
    return [{ x: e, y: f, w: a, h: d, name }];
  });
}

/** Decoded content stream text of one page. */
function pageContent(doc: PDFDocument, index: number): string {
  const contents = doc.getPage(index).node.Contents();
  const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
  return refs
    .map((r) => {
      const stream = r instanceof PDFRawStream ? r : doc.context.lookup(r as PDFRef);
      return stream instanceof PDFRawStream ? new TextDecoder().decode(decodePDFRawStream(stream).decode()) : "";
    })
    .join("\n");
}
import {
  MUG_SHEET_PDF_HEIGHT_PT,
  MUG_SHEET_PDF_WIDTH_PT,
  buildMugSheetsPdf,
  buildMugSheetsPdfFileName,
} from "./buildMugSheetsPdf";
import {
  dpiToPixelsPerMeter,
  injectPngPhysChunk,
} from "@/lib/notebook/pngPhysChunk";

// 1x1 white PNG.
const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC",
  ),
  (c) => c.charCodeAt(0),
);

describe("buildMugSheetsPdf", () => {
  it("puts every sheet on its own A4 page", async () => {
    const bytes = await buildMugSheetsPdf([PNG, PNG, PNG]);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(3);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeCloseTo(MUG_SHEET_PDF_WIDTH_PT, 1);
    expect(height).toBeCloseTo(MUG_SHEET_PDF_HEIGHT_PT, 1);
    expect(width).toBeCloseTo(595.28, 1);
    expect(height).toBeCloseTo(841.89, 1);
  });

  it("lays the label tab pictures over a shared sheet image, at their sheet-pixel spot", async () => {
    const overlay = { png: PNG, xPx: 73, yPx: 196, widthPx: 1153, heightPx: 138 };
    const page = { png: PNG, sheetWidthPx: 2480, sheetHeightPx: 3508, overlays: [overlay] };
    const doc = await PDFDocument.load(await buildMugSheetsPdf([page, { ...page }, PNG]));
    expect(doc.getPageCount()).toBe(3);

    // Image placements of page 1: each «q … cm … /Image Do Q» block, with its
    // translate and scale matrices folded together (pdf-lib writes no rotation here).
    const cms = imagePlacements(pageContent(doc, 0));
    expect(cms).toHaveLength(2);
    const [sheet, tab] = cms;
    // The sheet fills the page.
    expect(sheet!.w).toBeCloseTo(MUG_SHEET_PDF_WIDTH_PT, 1);
    expect(sheet!.h).toBeCloseTo(MUG_SHEET_PDF_HEIGHT_PT, 1);
    expect(sheet!.x).toBe(0);
    expect(sheet!.y).toBe(0);
    // The tab: same pixel → point scale as the sheet, y measured from the bottom.
    const k = MUG_SHEET_PDF_WIDTH_PT / 2480;
    expect(tab!.w).toBeCloseTo(1153 * k, 2);
    expect(tab!.h).toBeCloseTo(138 * (MUG_SHEET_PDF_HEIGHT_PT / 3508), 2);
    expect(tab!.x).toBeCloseTo(73 * k, 2);
    expect(tab!.y).toBeCloseTo(MUG_SHEET_PDF_HEIGHT_PT - (196 + 138) * (MUG_SHEET_PDF_HEIGHT_PT / 3508), 2);
    expect(tab!.name).not.toBe(sheet!.name);

    // Page 2 shows the same sheet image object (copies share it), page 3 has no overlay.
    const ref = (pageIndex: number, name: string) =>
      String(doc.getPage(pageIndex).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict).get(PDFName.of(name)));
    const page2 = imagePlacements(pageContent(doc, 1));
    expect(page2).toHaveLength(2);
    expect(ref(1, page2[0]!.name)).toBe(ref(0, sheet!.name));
    expect(imagePlacements(pageContent(doc, 2))).toHaveLength(1);
  });

  it("accepts sheets carrying the 300 DPI pHYs chunk", async () => {
    const ppm = dpiToPixelsPerMeter(300);
    const withDpi = injectPngPhysChunk(PNG, ppm, ppm);
    const doc = await PDFDocument.load(await buildMugSheetsPdf([withDpi]));
    expect(doc.getPageCount()).toBe(1);
  });

  it("rejects an empty list", async () => {
    await expect(buildMugSheetsPdf([])).rejects.toThrow();
  });
});

describe("buildMugSheetsPdfFileName", () => {
  const date = new Date(2026, 9, 27);
  it("lists every order and the page count", () => {
    expect(buildMugSheetsPdfFileName([2920, 2931, 2925, null], 2, date)).toBe(
      "mug-sheets_2920_2925_2931_2p_20261027.pdf",
    );
  });
  it("handles a single order and unknown orders", () => {
    expect(buildMugSheetsPdfFileName([2920], 1, date)).toBe(
      "mug-sheets_2920_1p_20261027.pdf",
    );
    expect(buildMugSheetsPdfFileName([null], 1, date)).toBe(
      "mug-sheets_1p_20261027.pdf",
    );
  });
});
