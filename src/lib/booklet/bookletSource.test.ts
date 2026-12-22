import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  bookletImageOrientation,
  bookletPdfFileVerdict,
  bookletTrimMm,
  judgeBookletImage,
  judgeBookletPdfBoxes,
  judgeBookletPdfPage,
  measureBookletPdf,
  readBookletPdfBoxes,
} from "./bookletSource";

const PT = 72 / 25.4;
const box = (wMm: number, hMm: number, xMm = 0, yMm = 0) => ({ x: xMm * PT, y: yMm * PT, width: wMm * PT, height: hMm * PT });

describe("judgeBookletImage", () => {
  it.each([
    [1748, 2480, 0],
    [1795, 2528, 2],
    [1819, 2551, 3],
    [874, 1240, 0],
  ] as const)("%i × %i px → bleed %i mm", (w, h, bleed) => {
    expect(judgeBookletImage(w, h)).toEqual({ ok: true, bleedMm: bleed });
  });

  it("trusts a dpi that gives one of the sizes", () => {
    // 152 × 214 mm at 150 dpi.
    expect(judgeBookletImage(898, 1264, 150)).toEqual({ ok: true, bleedMm: 2 });
  });

  it("refuses landscape A5 and other proportions", () => {
    expect(judgeBookletImage(2480, 1748)).toEqual({ ok: false, refusal: { reason: "landscape", widthPx: 2480, heightPx: 1748 } });
    expect(judgeBookletImage(2480, 3508 * 0.9)).toMatchObject({ ok: false, refusal: { reason: "size" } });
    expect(judgeBookletImage(1000, 1000)).toMatchObject({ ok: false, refusal: { reason: "size" } });
  });
});

describe("judgeBookletPdfPage", () => {
  it("exact A5: trim = page, no bleed", () => {
    const v = judgeBookletPdfPage({ pageIndex: 0, mediaBox: box(148, 210), rotation: 0 });
    expect(v.ok && v.page.bleedMm).toBe(0);
  });

  it.each([
    [152, 214, 2],
    [154, 216, 3],
  ])("%i × %i page = A5 + %i mm bleed, trim centred", (w, h, bleed) => {
    const v = judgeBookletPdfPage({ pageIndex: 0, mediaBox: box(w, h), rotation: 0 });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.page.bleedMm).toBeCloseTo(bleed, 5);
    expect(v.page.trim.x / PT).toBeCloseTo(bleed, 5);
    expect(v.page.trim.width / PT).toBeCloseTo(148, 5);
  });

  it("TrimBox inside a bigger page with marks: bleed from the BleedBox", () => {
    const v = judgeBookletPdfPage({
      pageIndex: 0,
      mediaBox: box(168, 230),
      trimBox: box(148, 210, 10, 10),
      bleedBox: box(154, 216, 7, 7),
      rotation: 0,
    });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.page.bleedMm).toBeCloseTo(3, 5);
    expect(v.page.trim.x / PT).toBeCloseTo(10, 5);
  });

  it("a page turned by /Rotate 90 that shows A5 portrait is fine", () => {
    const v = judgeBookletPdfPage({ pageIndex: 0, mediaBox: box(210, 148), rotation: 90 });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.page.widthMm).toBeCloseTo(148, 1);
    expect(v.page.heightMm).toBeCloseTo(210, 1);
  });

  it("refuses landscape and other sizes with the measured size", () => {
    expect(judgeBookletPdfPage({ pageIndex: 2, mediaBox: box(210, 148), rotation: 0 })).toEqual({
      ok: false,
      pageIndex: 2,
      refusal: { reason: "landscape", widthMm: 210, heightMm: 148 },
    });
    expect(judgeBookletPdfPage({ pageIndex: 0, mediaBox: box(210, 297), rotation: 0 })).toMatchObject({
      ok: false,
      refusal: { reason: "size", widthMm: 210, heightMm: 297 },
    });
  });
});

describe("measureBookletPdf", () => {
  it("measures every page of a real file", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([148 * PT, 210 * PT]);
    doc.addPage([152 * PT, 214 * PT]);
    doc.addPage([210 * PT, 148 * PT]);
    const verdicts = await measureBookletPdf(await doc.save());
    expect(verdicts.map((v) => (v.ok ? Math.round(v.page.bleedMm) : v.refusal.reason))).toEqual([0, 2, "landscape"]);
  });

  it("answers «unreadable» for garbage", async () => {
    expect(await measureBookletPdf(new TextEncoder().encode("not a pdf"))).toEqual([
      { ok: false, pageIndex: 0, refusal: { reason: "unreadable" } },
    ]);
  });
});

describe("bookletPdfFileVerdict", () => {
  it("refuses the whole PDF when one page is refused, so no later page shifts", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([148 * PT, 210 * PT]);
    doc.addPage([210 * PT, 148 * PT]);
    doc.addPage([148 * PT, 210 * PT]);
    const verdict = bookletPdfFileVerdict(await measureBookletPdf(await doc.save()));
    expect(verdict.ok).toBe(false);
    if (verdict.ok) return;
    expect(verdict.pageCount).toBe(3);
    expect(verdict.refused.map((v) => [v.pageIndex, v.refusal.reason])).toEqual([[1, "landscape"]]);
  });

  it("takes every page of a PDF whose pages all fit, in order", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([148 * PT, 210 * PT]);
    doc.addPage([152 * PT, 214 * PT]);
    const verdict = bookletPdfFileVerdict(await measureBookletPdf(await doc.save()));
    expect(verdict.ok && verdict.pages.map((p) => p.pageIndex)).toEqual([0, 1]);
  });

  it("refuses an unreadable file", async () => {
    expect(bookletPdfFileVerdict(await measureBookletPdf(new TextEncoder().encode("x"))).ok).toBe(false);
  });
});

describe("landscape booklet: the same rules, width and height swapped", () => {
  it("trim 210 × 148", () => {
    expect(bookletTrimMm("landscape")).toEqual({ widthMm: 210, heightMm: 148 });
    expect(bookletTrimMm()).toEqual({ widthMm: 148, heightMm: 210 });
  });

  it.each([
    [2480, 1748, 0],
    [2528, 1795, 2],
    [2551, 1819, 3],
  ] as const)("picture %i × %i px → bleed %i mm", (w, h, bleed) => {
    expect(judgeBookletImage(w, h, null, "landscape")).toEqual({ ok: true, bleedMm: bleed });
    expect(bookletImageOrientation(w, h)).toBe("landscape");
    expect(bookletImageOrientation(h, w)).toBe("portrait");
  });

  it("trusts a dpi that gives one of the landscape sizes", () => {
    expect(judgeBookletImage(1264, 898, 150, "landscape")).toEqual({ ok: true, bleedMm: 2 });
  });

  it("refuses portrait pages (reason «portrait») and other sizes", () => {
    expect(judgeBookletImage(1795, 2528, null, "landscape")).toEqual({
      ok: false,
      refusal: { reason: "portrait", widthPx: 1795, heightPx: 2528 },
    });
    expect(judgeBookletImage(1000, 1000, null, "landscape")).toMatchObject({ ok: false, refusal: { reason: "size" } });
    expect(bookletImageOrientation(1000, 1000)).toBeNull();
  });

  it("PDF pages: trim, even bleed, TrimBox, /Rotate, and refusals", () => {
    expect(judgeBookletPdfPage({ pageIndex: 0, mediaBox: box(210, 148), rotation: 0, orientation: "landscape" })).toMatchObject({
      ok: true,
      page: { bleedMm: 0 },
    });
    const bled = judgeBookletPdfPage({ pageIndex: 0, mediaBox: box(214, 152), rotation: 0, orientation: "landscape" });
    expect(bled.ok && bled.page.bleedMm).toBeCloseTo(2, 5);
    expect(bled.ok && bled.page.trim.width / PT).toBeCloseTo(210, 5);
    const marked = judgeBookletPdfPage({
      pageIndex: 0,
      mediaBox: box(230, 168),
      trimBox: box(210, 148, 10, 10),
      bleedBox: box(216, 154, 7, 7),
      rotation: 0,
      orientation: "landscape",
    });
    expect(marked.ok && marked.page.bleedMm).toBeCloseTo(3, 5);
    // A portrait MediaBox turned by /Rotate 90 shows a landscape page.
    expect(judgeBookletPdfPage({ pageIndex: 0, mediaBox: box(148, 210), rotation: 90, orientation: "landscape" }).ok).toBe(true);
    expect(judgeBookletPdfPage({ pageIndex: 1, mediaBox: box(152, 214), rotation: 0, orientation: "landscape" })).toEqual({
      ok: false,
      pageIndex: 1,
      refusal: { reason: "portrait", widthMm: 152, heightMm: 214 },
    });
    expect(
      judgeBookletPdfPage({ pageIndex: 0, mediaBox: box(168, 230), trimBox: box(148, 210, 10, 10), rotation: 0, orientation: "landscape" }),
    ).toMatchObject({ ok: false, refusal: { reason: "portrait", widthMm: 148, heightMm: 210 } });
    expect(judgeBookletPdfPage({ pageIndex: 0, mediaBox: box(297, 210), rotation: 0, orientation: "landscape" })).toMatchObject({
      ok: false,
      refusal: { reason: "size" },
    });
  });

  it("a file read once is judged for either orientation; a PDF is still taken whole or not at all", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([210 * PT, 148 * PT]);
    doc.addPage([214 * PT, 152 * PT]);
    const boxes = await readBookletPdfBoxes(await doc.save());
    expect(bookletPdfFileVerdict(judgeBookletPdfBoxes(boxes, "landscape")).ok).toBe(true);
    const asPortrait = bookletPdfFileVerdict(judgeBookletPdfBoxes(boxes, "portrait"));
    expect(asPortrait.ok).toBe(false);
    if (!asPortrait.ok) expect(asPortrait.refused.map((v) => v.refusal.reason)).toEqual(["landscape", "landscape"]);
    expect(judgeBookletPdfBoxes(await readBookletPdfBoxes(new TextEncoder().encode("x")), "landscape")).toEqual([
      { ok: false, pageIndex: 0, refusal: { reason: "unreadable" } },
    ]);
  });
});
