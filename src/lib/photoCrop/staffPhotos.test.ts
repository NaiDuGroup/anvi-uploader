import { describe, expect, it } from "vitest";
import { namedPaperFormat, namedQuantity } from "@/lib/orderTypeHint/nameQuantity";
import { decisionFor, decisionKey, needsLook, withAsIs, withChoice, withMode } from "./decision";
import { startChoice } from "./geometry";
import { alreadyPaperSize, hasBleed, isCroppablePicture, ownFileName, photoPlan, replacePhotoPaper, type PhotoSize } from "./staffPhotos";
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
    expect(photoPlan(at(6000, 4000, 72), P10x15)).toEqual({ kind: "exact", keepPixels: false });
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
      expect(photoPlan(at(2480, 3508, 72), paper)).toEqual({ kind: "exact", keepPixels: true });
    }
    expect(photoPlan({ ...f, cmyk: true }, P10x15)).toMatchObject({ decision: { asIs: true, confirmed: true }, aside: true });
    expect(photoPlan({ ...at(6000, 4000, 72), cmyk: true }, P10x15)).toEqual({ kind: "exact", keepPixels: true });
    // Framed on request: the way of printing starts as on the sites, whole.
    const framed = { ...withMode(withAsIs(decisionFor(null, "A4", f.px)), "whole"), confirmed: true };
    expect(photoPlan(f, "A4", framed)).toEqual({ kind: "choice", decision: framed, aside: false });
  });

  it("photo formats in inches and clearly larger pictures are photos, not bleed", () => {
    const paper = paperOfType(P10x15)!;
    expect(hasBleed(at(1800, 1200, 300), paper)).toBe(false);
    expect(photoPlan(at(1800, 1200, 300), P10x15)).toEqual({ kind: "exact", keepPixels: false });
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
    expect(photoPlan(f, "other:15x20", mine)).toEqual({ kind: "exact", keepPixels: false });
    // Left as it is by hand: also a picture that would be made to size silently.
    const kept = { ...withAsIs(decisionFor(null, "other:15x20", f.px)), confirmed: true };
    expect(photoPlan(f, "other:15x20", kept)).toEqual({ kind: "choice", decision: kept, aside: false });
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
