import { describe, expect, it } from "vitest";
import { namedPaperFormat, namedQuantity } from "@/lib/orderTypeHint/nameQuantity";
import { decisionFor, decisionKey, needsLook, withAsIs, withChoice, withMode } from "./decision";
import { startChoice } from "./geometry";
import { alreadyPaperSize, hasBleed, isCroppablePicture, keepsPixels, lowerDpi, otherOwnSize, ownFileName, photoPlan, replacePhotoPaper, type PhotoSize } from "./staffPhotos";
import { paperOfType } from "./paper";

const P10x15 = "other:10x15";
/** A picture of these pixels at this dpi. */
const at = (width: number, height: number, dpi: number | null): PhotoSize => ({
  px: { width, height },
  mm: dpi ? { widthMm: (width / dpi) * 25.4, heightMm: (height / dpi) * 25.4 } : null,
});
/** A picture this large, mm, at 300 dpi. */
const mm = (w: number, h: number): PhotoSize => at(Math.round((w / 25.4) * 300), Math.round((h / 25.4) * 300), 300);

describe("which files are pictures to frame", () => {
  it("photos, never print artwork, whatever type the browser gives it", () => {
    for (const name of ["a.jpg", "a.JPEG", "a.png", "a.heic", "a.webp"]) expect(isCroppablePicture({ name })).toBe(true);
    for (const name of ["a.tif", "a.tiff", "a.psd", "a.pdf", "a.ai", "a.eps", "a.svg", "a.zip", "a.cdr"]) {
      for (const type of ["", "image/tiff", "image/vnd.adobe.photoshop", "application/pdf"]) expect(isCroppablePicture({ name, type }), `${name} ${type}`).toBe(false);
    }
    expect(isCroppablePicture({ name: "photo", type: "image/jpeg" })).toBe(true);
    expect(isCroppablePicture({ name: "scan", type: "image/tiff" })).toBe(false);
    expect(isCroppablePicture({ name: "a.jpg", type: "application/pdf" })).toBe(false);
  });
});

describe("what is done with a picture", () => {
  it("asks about a phone photo, a size its proportions fit is made without a question", () => {
    expect(photoPlan(at(4000, 3000, 72), P10x15)).toEqual({ kind: "choice", decision: decisionFor(null, P10x15, { width: 4000, height: 3000 }), aside: false });
    expect(photoPlan(at(6000, 4000, 72), P10x15)).toEqual({ kind: "exact", redraw: true });
  });

  it("a file that measures its sheet is not touched, either way up", () => {
    expect(photoPlan(mm(100, 150), P10x15)).toEqual({ kind: "as_picked" });
    expect(photoPlan(mm(150, 100), P10x15)).toEqual({ kind: "as_picked" });
    expect(photoPlan(mm(210, 297), "A4")).toEqual({ kind: "as_picked" });
    expect(alreadyPaperSize(mm(101, 150), paperOfType(P10x15)!)).toBe(false);
  });

  it("artwork with bleed is left as it is, without a question, also where its proportions fit", () => {
    for (const [f, paper] of [
      [mm(106, 156), P10x15],
      [mm(156, 106), P10x15],
      [mm(216, 303), "A4"],
      [mm(104, 154), P10x15],
      [mm(110, 160), P10x15],
    ] as const) {
      const plan = photoPlan(f, paper);
      expect(plan).toMatchObject({ kind: "choice", decision: { asIs: true, confirmed: true }, aside: true });
    }
  });

  it("on A formats, and in CMYK, a picture goes as it is unless somebody frames it", () => {
    const f = at(4000, 3000, 72);
    for (const paper of ["A0", "A3", "A4", "A5", "A6"]) {
      expect(photoPlan(f, paper)).toMatchObject({ kind: "choice", decision: { asIs: true, confirmed: true }, aside: true });
      const fits = photoPlan(at(2480, 3508, 72), paper);
      // No whole dpi measures that one within 0.4 mm, and nothing is drawn.
      if (paper === "A0") expect(fits, paper).toMatchObject({ decision: { asIs: true }, aside: true });
      else expect(fits, paper).toEqual({ kind: "exact", redraw: false });
    }
    expect(photoPlan({ ...f, cmyk: true }, P10x15)).toMatchObject({ decision: { asIs: true, confirmed: true }, aside: true });
    expect(photoPlan({ ...at(6000, 4000, 72), cmyk: true }, P10x15)).toEqual({ kind: "exact", redraw: false });
    // Framed on request: the way of printing starts as on the sites, whole.
    const framed = { ...withMode(withAsIs(decisionFor(null, "A4", f.px)), "whole"), confirmed: true };
    expect(photoPlan(f, "A4", framed)).toEqual({ kind: "choice", decision: framed, aside: false });
  });

  it("photo formats in inches and clearly larger pictures are photos, not bleed", () => {
    const paper = paperOfType(P10x15)!;
    expect(hasBleed(at(1800, 1200, 300), paper)).toBe(false);
    expect(photoPlan({ ...at(1800, 1200, 300), camera: true }, P10x15)).toEqual({ kind: "exact", redraw: true });
    // Exported without the camera's data, 4×6 and 8×12 inches still are 10×15 and 20×30.
    expect(photoPlan(at(1800, 1200, 300), P10x15).kind).toBe("exact");
    expect(photoPlan(at(2400, 3600, 300), "other:20x30").kind).toBe("exact");
    // Twice as large on the same sheet is another size.
    expect(photoPlan(at(3600, 2400, 300), P10x15)).toMatchObject({ kind: "choice", aside: true });
    expect(hasBleed(at(2400, 3000, 300), paperOfType("other:20x25")!)).toBe(false);
    expect(hasBleed(mm(115, 165), paper)).toBe(false);
    expect(hasBleed(mm(104, 150), paper)).toBe(false);
    expect(hasBleed(at(4000, 3000, null), paper)).toBe(false);
  });

  it("nothing without a size of the paper or of the picture", () => {
    expect(photoPlan(null, P10x15)).toEqual({ kind: "as_picked" });
    expect(photoPlan(at(4000, 3000, 72), "other")).toEqual({ kind: "as_picked" });
  });

  it("another size starts a new choice; the same one keeps it", () => {
    const f = at(4000, 3000, 72);
    const mine = { ...withAsIs(decisionFor(null, P10x15, f.px)), confirmed: true };
    expect(photoPlan(f, P10x15, mine)).toEqual({ kind: "choice", decision: mine, aside: false });
    expect(photoPlan(f, "other:13x18", mine)).toMatchObject({ decision: { paperType: "other:13x18", confirmed: false } });
    expect(photoPlan(f, "other:15x20", mine)).toEqual({ kind: "exact", redraw: true });
    // Left as it is by hand: also a picture that would be made to size silently.
    const kept = { ...withAsIs(decisionFor(null, "other:15x20", f.px)), confirmed: true };
    expect(photoPlan(f, "other:15x20", kept)).toEqual({ kind: "choice", decision: kept, aside: false });
  });
});

describe("a file made for another print size", () => {
  const asIs = { kind: "choice", decision: { asIs: true, confirmed: true }, aside: true };
  const dpi = (w: number, h: number, d: number): PhotoSize => at(Math.round((w / 25.4) * d), Math.round((h / 25.4) * d), d);

  // What it is, the file, the sheet, whether it is told to be of another size.
  const ARTWORK: [string, PhotoSize, string, boolean][] = [
    ["20×30 cm on 10×15", mm(200, 300), P10x15, true],
    ["the same, a PNG", { ...mm(200, 300), png: true }, P10x15, true],
    ["10×15 cm on 20×30", mm(100, 150), "other:20x30", true],
    ["1 mm of bleed", mm(102, 152), P10x15, true],
    ["2 mm of bleed", mm(134, 184), "other:13x18", true],
    ["3 mm of bleed", mm(106, 156), P10x15, true],
    ["3 mm of bleed, lying", mm(156, 106), P10x15, true],
    ["5 mm of bleed", mm(158, 220), "other:14.8x21", true],
    ["22×22 with crop marks on 20×20", mm(220, 220), "other:20x20", true],
    ["31.6×41.6 with crop marks on 30×40", dpi(316, 416, 200), "other:30x40", true],
    ["52×72 with crop marks on 50×70", dpi(520, 720, 150), "other:50x70", true],
    ["A3 on A4", at(3508, 4961, 300), "A4", true],
    ["A5 on A4", at(1748, 2480, 300), "A4", true],
    ["20×30 on A4", mm(200, 300), "A4", true],
    ["CMYK 20×30 on 10×15", { ...mm(200, 300), cmyk: true }, P10x15, true],
    ["3 mm of bleed, its dpi lost", { ...mm(106, 156), mm: at(1252, 1843, 72).mm }, P10x15, false],
    ["3 mm of bleed, no dpi at all", { ...mm(106, 156), mm: null }, P10x15, false],
  ];

  it.each(ARTWORK)("%s goes as it was picked", (_, f, paper, told) => {
    expect(photoPlan(f, paper)).toMatchObject(asIs);
    expect(otherOwnSize(f, paperOfType(paper)!)).toEqual(told ? f.mm : null);
  });

  it("a camera's 300 dpi says nothing: its photos are made to size", () => {
    const camera = (f: PhotoSize): PhotoSize => ({ ...f, camera: true });
    for (const [f, paper] of [
      [at(6000, 4000, 300), P10x15],
      [mm(200, 300), P10x15],
      [mm(102, 152), P10x15],
      [mm(220, 220), "other:20x20"],
      [{ ...mm(106, 156), mm: null }, P10x15],
    ] as const) {
      expect(photoPlan(camera(f), paper)).toEqual({ kind: "exact", redraw: true });
      expect(otherOwnSize(camera(f), paperOfType(paper)!)).toBeNull();
    }
    expect(photoPlan(camera(at(4961, 3508, 300)), "A4")).toEqual({ kind: "exact", redraw: false });
    expect(photoPlan(camera(at(4000, 3000, 300)), P10x15)).toMatchObject({ aside: false, decision: { confirmed: false } });
  });

  it("no dpi, 72, 96 and 144 are not a size: handled without a question", () => {
    for (const d of [null, 72, 96, 144]) {
      expect(photoPlan(at(1772, 1181, d), P10x15)).toEqual({ kind: "exact", redraw: true });
      expect(photoPlan(at(3543, 2362, d), P10x15)).toEqual({ kind: "exact", redraw: true });
    }
    expect(photoPlan(at(1200, 800, 150), P10x15)).toMatchObject(asIs);
  });

  it("other proportions are asked about as before, and its size is known there", () => {
    const f = mm(220, 300);
    expect(photoPlan(f, P10x15)).toMatchObject({ kind: "choice", aside: false, decision: { confirmed: false } });
    expect(otherOwnSize(f, paperOfType(P10x15)!)).toEqual(f.mm);
  });

  it("framed on purpose, all of it keeps its pixels; a part of it is drawn", () => {
    const paper = paperOfType(P10x15)!;
    expect(keepsPixels(mm(200, 300), paper, startChoice("fill"))).toBe(true);
    expect(keepsPixels(mm(200, 300), paper, { ...startChoice("fill"), zoom: 1.5 })).toBe(false);
    expect(keepsPixels(mm(220, 300), paper, startChoice("fill"))).toBe(false);
  });
});

describe("a picture too large to draw without loss", () => {
  const P50x70 = "other:50x70";
  const paper = paperOfType(P50x70)!;

  it("stays as it was picked, a camera's photo is framed all the same", () => {
    const f = at(9000, 6000, 72);
    expect(photoPlan(f, P50x70)).toMatchObject({ aside: true, decision: { asIs: true } });
    expect(lowerDpi(f, paper, startChoice("fill"))).toBe(171);
    expect(photoPlan({ ...f, camera: true }, P50x70)).toMatchObject({ aside: false, decision: { confirmed: false } });
    // 12 MP loses nothing on any sheet.
    expect(photoPlan(at(4500, 3000, 72), P50x70)).toMatchObject({ aside: false });
  });

  it("with the sheet's proportions its density is enough", () => {
    expect(photoPlan(at(8268, 5906, 72), P50x70)).toEqual({ kind: "exact", redraw: false });
    expect(lowerDpi(at(8268, 5906, 72), paper, startChoice("fill"))).toBeNull();
    // 1 % off: no density fits, and drawing would lose.
    expect(photoPlan(at(8268, 5966, 72), P50x70)).toMatchObject({ aside: true, decision: { asIs: true } });
  });
});

describe("«as it is»", () => {
  const start = decisionFor(null, P10x15, { width: 4000, height: 3000 });
  const asIs = withAsIs({ ...start, confirmed: true });

  it("has to be confirmed, has its own key and nothing to check", () => {
    expect(asIs).toMatchObject({ asIs: true, confirmed: false });
    expect(decisionKey(asIs)).not.toBe(decisionKey(start));
    const square = decisionFor(null, P10x15, { width: 3000, height: 3000 });
    expect(needsLook({ width: 3000, height: 3000 }, paperOfType(P10x15)!, square)).toBe(true);
    expect(needsLook({ width: 3000, height: 3000 }, paperOfType(P10x15)!, withAsIs(square))).toBe(false);
  });

  it("goes with any other choice, also the same way of printing", () => {
    for (const d of [withMode(asIs, "fill"), withMode(asIs, "whole"), withChoice(asIs, startChoice("fill"))]) {
      expect(d.asIs).toBe(false);
      expect(d.confirmed).toBe(false);
    }
  });
});

describe("the ready file's name", () => {
  it("stays the picked one; only another format shows", () => {
    expect(ownFileName("IMG_1.JPG", "image/jpeg")).toBe("IMG_1.JPG");
    expect(ownFileName("IMG_1.heic", "image/jpeg")).toBe("IMG_1.jpg");
    expect(ownFileName("a.png", "image/png")).toBe("a.png");
    expect(ownFileName("a.png", "image/jpeg")).toBe("a.jpg");
  });

  it("says the same quantity and format as before", () => {
    for (const name of ["foto A5 mat, 37 buc.png", "10x15 - 20 шт.heic", "IMG_2034.webp"]) {
      const ready = ownFileName(name, "image/jpeg");
      expect(namedQuantity([ready])).toBe(namedQuantity([name]));
      expect(namedPaperFormat([ready])).toBe(namedPaperFormat([name]));
    }
  });
});

describe("«replace file»: which lines", () => {
  const paper = { productType: "paper_print" };
  const photos = (magnet: boolean) => ({
    kind: "print",
    quote: { kind: "print", mode: "photo", items: [{ size: "10x15", finish: "glossy", copies: 1, ...(magnet ? { magnet: true } : {}) }], lines: [], total: 1 },
  });

  it("plain prints on paper of a known size", () => {
    expect(replacePhotoPaper(paper, "A4")).toBe("A4");
    expect(replacePhotoPaper({ ...paper, shopLineData: null }, P10x15)).toBe(P10x15);
    expect(replacePhotoPaper(paper, null)).toBeNull();
    expect(replacePhotoPaper(paper, "other")).toBeNull();
    expect(replacePhotoPaper({ ...paper, shopLineData: photos(false) }, P10x15)).toBe(P10x15);
  });

  it("no other product, no magnet, no polaroid card, no calendar or sticker of the site", () => {
    for (const productType of ["business_card", "flyer", "postcard", "sticker_sheet", "large_format_print", "uv_print", "mug", "custom_item"]) expect(replacePhotoPaper({ productType }, "A4")).toBeNull();
    expect(replacePhotoPaper({ ...paper, shopLineData: photos(true) }, P10x15)).toBeNull();
    expect(replacePhotoPaper(paper, "other:7.5x10")).toBeNull();
    expect(replacePhotoPaper({ ...paper, shopLineData: { kind: "sheetShop", quote: {} } }, "A4")).toBeNull();
  });
});
