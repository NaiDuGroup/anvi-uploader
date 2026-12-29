import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { rasterMeta } from "@/lib/files/fileMeta";
import { parseJpegHead, parseJpegOrientation } from "@/lib/files/localFileMeta";
import { photoCrop } from "@/lib/storefront/printFit";
import { SHOP_PHOTO_SIZES } from "@/lib/storefront/printPrices";
import { choiceKey, decisionFor, needsLook, squareOnLongPaper, SQUARE_PHOTO_MAX_RATIO, withChoice, withMode } from "./decision";
import { exactJpeg, exactPng } from "./exact";
import {
  CROP_MAX_ZOOM,
  clampChoice,
  cutPct,
  dpiAfterLoss,
  drawKeepsDpi,
  EXACT_OFF_MM,
  losslessDpi,
  moveChoice,
  nativeCut,
  photoNeedsChoice,
  placeOnSheet,
  printedDpi,
  printedRect,
  READY_MAX_PIXELS,
  readySize,
  startChoice,
  turnPaper,
  zoomChoice,
} from "./geometry";
import { withJpegDensity } from "./jfif";
import { defaultCropMode, paperOfType, readyFileName } from "./paper";

const p18x24 = paperOfType("other:18x24")!;
const landscape = { width: 6000, height: 4000 };
const tall = { width: 1170, height: 2532 };
const fill = startChoice("fill");

describe("which pictures need a choice", () => {
  it("not when the proportions match, either way up, within about 2 %", () => {
    expect(photoNeedsChoice({ width: 3000, height: 4000 }, p18x24)).toBe(false);
    expect(photoNeedsChoice({ width: 4000, height: 3000 }, p18x24)).toBe(false);
    expect(photoNeedsChoice({ width: 3050, height: 4000 }, p18x24)).toBe(false);
    expect(photoNeedsChoice({ width: 3100, height: 4000 }, p18x24)).toBe(true);
    // A 300 dpi scan of an A4 page, and one a few pixels off.
    expect(photoNeedsChoice({ width: 2480, height: 3508 }, paperOfType("A4"))).toBe(false);
    expect(photoNeedsChoice({ width: 2496, height: 3500 }, paperOfType("A4"))).toBe(false);
  });

  it("not when the paper or the pixels are unknown", () => {
    expect(photoNeedsChoice(null, p18x24)).toBe(false);
    for (const type of ["other", "other:x24", "other:0x24", "business_card_front"]) expect(photoNeedsChoice(landscape, paperOfType(type))).toBe(false);
  });

  it("custom sizes with a decimal comma", () => {
    expect(paperOfType("other:10,5x15")).toEqual({ widthCm: 10.5, heightCm: 15 });
  });
});

describe("the frame", () => {
  it("starts centred and cuts what the page always said it cuts", () => {
    for (const px of [landscape, tall, { width: 5000, height: 1000 }, { width: 2000, height: 2000 }]) {
      for (const s of SHOP_PHOTO_SIZES.filter((x) => !x.cards)) {
        const old = photoCrop(px, s.id)!;
        const r = printedRect(px, s, fill);
        expect(cutPct(px, s, fill)).toBe(old.pct);
        expect(r.width).toBeCloseTo(old.keep.width, 6);
        expect(r.height).toBeCloseTo(old.keep.height, 6);
        expect(r.x + r.width / 2).toBeCloseTo(0.5, 6);
      }
    }
  });

  it("always has the paper's proportions and stays inside the picture", () => {
    let c = fill;
    for (let i = 0; i < 200; i++) {
      c = i % 3 === 0 ? zoomChoice(landscape, p18x24, c, c.zoom * (i % 2 ? 1.4 : 0.6), { x: (i % 7) / 7, y: (i % 5) / 5 }) : moveChoice(landscape, p18x24, c, Math.sin(i) * 0.6, Math.cos(i) * 0.6);
      const r = printedRect(landscape, p18x24, c);
      expect((r.width * landscape.width) / (r.height * landscape.height)).toBeCloseTo(24 / 18, 6);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(1 + 1e-9);
      expect(r.y + r.height).toBeLessThanOrEqual(1 + 1e-9);
      expect(c.zoom).toBeGreaterThanOrEqual(1);
      expect(c.zoom).toBeLessThanOrEqual(CROP_MAX_ZOOM);
    }
  });

  it("goes to the very edge and no further", () => {
    expect(printedRect(landscape, p18x24, moveChoice(landscape, p18x24, fill, -9, 0)).x).toBe(0);
    const right = printedRect(landscape, p18x24, moveChoice(landscape, p18x24, fill, 9, 0));
    expect(right.x + right.width).toBeCloseTo(1, 9);
  });

  it("zooms around the point under the finger", () => {
    const at = { x: 0.7, y: 0.4 };
    const point = (r: ReturnType<typeof printedRect>) => ({ x: r.x + r.width * at.x, y: r.y + r.height * at.y });
    const before = point(printedRect(landscape, p18x24, fill));
    const after = point(printedRect(landscape, p18x24, zoomChoice(landscape, p18x24, fill, 2, at)));
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });

  it("whole: nothing is cut", () => {
    expect(cutPct(tall, p18x24, { ...fill, mode: "whole", zoom: 3 })).toBe(0);
  });

  it("survives broken numbers", () => {
    expect(clampChoice(landscape, p18x24, { mode: "fill", zoom: NaN, cx: 0.5, cy: 0.5 }).zoom).toBe(1);
  });
});

describe("defaults and names", () => {
  it("photo and custom sizes fill the sheet, A4 and larger are printed whole", () => {
    for (const type of ["A6", "A5", "other:18x24", "other:30x45"]) expect(defaultCropMode(type)).toBe("fill");
    for (const type of ["A4", "A3", "A2", "A1", "A0"]) expect(defaultCropMode(type)).toBe("whole");
  });

  it("names the ready file by its size", () => {
    expect(readyFileName("33323.jpg", "other:18x24")).toBe("33323_18x24.jpg");
    expect(readyFileName("IMG_1.2.HEIC", "A4")).toBe("IMG_1.2_A4.jpg");
    expect(readyFileName("fără extensie", "other:10,5x15")).toBe("fără extensie_10,5x15.jpg");
    expect(readyFileName(".jpg", "A5")).toBe("photo_A5.jpg");
  });
});

describe("decisions", () => {
  const paper = "other:18x24";
  it("another size starts over, the same one is kept", () => {
    const d = { ...decisionFor(null, paper), confirmed: true };
    expect(decisionFor(d, paper)).toBe(d);
    expect(decisionFor(d, "A4")).toMatchObject({ confirmed: false, seen: false, choice: { mode: "whole" } });
  });

  it("a changed frame or way is confirmed again; looking at it is not a change", () => {
    const d = { ...decisionFor(null, paper), confirmed: true };
    expect(withChoice(d, d.choice)).toMatchObject({ confirmed: true, seen: true });
    expect(withChoice(d, { ...d.choice, zoom: 1.5 }).confirmed).toBe(false);
    expect(withMode(d, "whole").confirmed).toBe(false);
    expect(withMode(d, "fill")).toBe(d);
  });

  it("asks to look at a big cut until it was opened or is printed whole", () => {
    const d = decisionFor(null, paper);
    expect(cutPct(tall, p18x24, d.choice)).toBeGreaterThanOrEqual(20);
    expect(needsLook(tall, p18x24, d)).toBe(true);
    expect(needsLook(tall, p18x24, { ...d, seen: true })).toBe(false);
    expect(needsLook(tall, p18x24, withMode(d, "whole"))).toBe(false);
    expect(needsLook(landscape, p18x24, d)).toBe(false); // 11 %
  });

  it("the ready file depends on the paper, the way and the frame", () => {
    const keys = [choiceKey(paper, fill), choiceKey("A4", fill), choiceKey(paper, { ...fill, mode: "whole" }), choiceKey(paper, { ...fill, cx: 0.4 })];
    expect(new Set(keys).size).toBe(4);
    expect(choiceKey(paper, { ...fill, mode: "whole", zoom: 2 })).toBe(keys[2]);
  });
});

describe("square pictures", () => {
  const p10x15 = paperOfType("other:10x15")!;
  const square = { width: 2000, height: 2000 };

  it("are printed whole on a longer sheet, and marked to be looked at", () => {
    const d = decisionFor(null, "other:10x15", square);
    expect(d).toMatchObject({ choice: { mode: "whole" }, square: true, confirmed: false });
    expect(needsLook(square, p10x15, d)).toBe(true);
    expect(needsLook(square, p10x15, { ...d, seen: true })).toBe(false);
    expect(needsLook(square, p10x15, { ...d, confirmed: true })).toBe(false);
  });

  it("up to 1.2 : 1, where filling 10×15 starts to cut a fifth; 5:4 fills the sheet as before", () => {
    const at = (ratio: number) => ({ width: 1200, height: Math.round(1200 * ratio) });
    expect(cutPct(at(SQUARE_PHOTO_MAX_RATIO), p10x15, fill)).toBe(20);
    expect(squareOnLongPaper(at(1.2), p10x15)).toBe(true);
    expect(squareOnLongPaper({ width: 1440, height: 1200 }, p10x15)).toBe(true);
    expect(squareOnLongPaper(at(1.25), p10x15)).toBe(false);
    expect(decisionFor(null, "other:10x15", at(1.25)).choice.mode).toBe("fill");
  });

  it("not on square or nearly square paper; A4 is printed whole anyway, without a mark", () => {
    for (const type of ["other:3x3", "other:20x20", "other:25x30"]) expect(decisionFor(null, type, square)).toMatchObject({ choice: { mode: "fill" } });
    expect(decisionFor(null, "A4", square).square).toBeUndefined();
  });

  it("the customer's own decision is never replaced; the same way chosen by hand takes the mark off", () => {
    const own = withMode(decisionFor(null, "other:10x15", square), "fill");
    expect(decisionFor(own, "other:10x15", square)).toBe(own);
    // Filling cuts a third: still marked, now for the cut.
    expect(needsLook(square, p10x15, own)).toBe(true);
    const whole = withMode(decisionFor(null, "other:10x15", square), "whole");
    expect(needsLook(square, p10x15, whole)).toBe(false);
    expect(needsLook(square, p10x15, withMode(own, "whole"))).toBe(false);
  });
});

describe("the ready file's size", () => {
  it("300 dpi at most, the picture's own dpi below it", () => {
    expect(readySize({ width: 12000, height: 8000 }, p18x24, fill)).toEqual({ dpi: 300, width: 2835, height: 2126 });
    const px = { width: 1600, height: 1067 };
    const s = readySize(px, p18x24, fill);
    expect(s.dpi).toBe(Math.floor(printedDpi(px, p18x24, fill)));
    expect(s.width).toBeLessThanOrEqual(1600);
    expect(s.height).toBeLessThanOrEqual(1067);
  });

  it("an exact 300 stays 300", () => {
    // 12.7 × 25.4 cm = 5 × 10 inches
    expect(readySize({ width: 3000, height: 3000 }, { widthCm: 25.4, heightCm: 12.7 }, fill).dpi).toBe(300);
  });

  it("zoom lowers the dpi, never under 72", () => {
    const at = (zoom: number) => readySize(landscape, p18x24, { ...fill, zoom }).dpi;
    expect(at(1)).toBe(300);
    expect(at(4)).toBeLessThan(150);
    expect(readySize({ width: 300, height: 200 }, p18x24, fill).dpi).toBe(72);
  });

  it("never more than 16 million pixels", () => {
    for (const type of ["A3", "A2", "A1", "A0", "other:300x500", "other:30x45"]) {
      const s = readySize({ width: 20000, height: 13000 }, paperOfType(type)!, startChoice("whole"));
      expect(s.width * s.height).toBeLessThanOrEqual(READY_MAX_PIXELS);
      expect(s.dpi).toBeGreaterThan(0);
    }
  });

  it("whole: the picture is centred, untouched proportions", () => {
    const size = readySize(tall, p18x24, startChoice("whole"));
    const to = placeOnSheet(tall, size, "whole");
    expect(to.height).toBe(size.height);
    expect(to.width / to.height).toBeCloseTo(tall.width / tall.height, 2);
    expect(Math.abs(to.x * 2 + to.width - size.width)).toBeLessThanOrEqual(1);
  });
});

describe("the density written in the JPEG", () => {
  const jpeg = async (width: number, height: number, exif = false): Promise<Uint8Array> => {
    const img = sharp({ create: { width, height, channels: 3, background: "#a33" } }).jpeg();
    return new Uint8Array(await (exif ? img.withExif({ IFD0: { XResolution: "72/1", YResolution: "72/1", ResolutionUnit: "2" } }) : img).toBuffer());
  };

  it("measures exactly the paper, as the server reads it", async () => {
    for (const [type, px] of [["other:18x24", landscape], ["A4", tall], ["other:10x15", { width: 9000, height: 2000 }]] as const) {
      const paper = paperOfType(type)!;
      const s = readySize(px, paper, startChoice(defaultCropMode(type)));
      const out = withJpegDensity(await jpeg(s.width, s.height), s.dpi)!;
      const meta = await rasterMeta(Buffer.from(out));
      const t = turnPaper(px, paper);
      expect(meta.dpi).toBe(s.dpi);
      // Half a pixel is the most a whole number of pixels can be off.
      expect(Math.abs(meta.widthMm! - t.widthCm * 10)).toBeLessThanOrEqual(0.05 + 12.7 / s.dpi);
      expect(Math.abs(meta.heightMm! - t.heightCm * 10)).toBeLessThanOrEqual(0.05 + 12.7 / s.dpi);
    }
    const s = readySize({ width: 12000, height: 8000 }, p18x24, fill);
    const meta = await rasterMeta(Buffer.from(withJpegDensity(await jpeg(s.width, s.height), s.dpi)!));
    expect([meta.widthMm, meta.heightMm]).toEqual([240, 180]);
  });

  it("replaces another density, in JFIF and in EXIF, and keeps the picture", async () => {
    for (const exif of [false, true]) {
      const src = await jpeg(400, 300, exif);
      const out = withJpegDensity(src, 211)!;
      expect(parseJpegHead(out)).toMatchObject({ width: 400, height: 300, dpi: 211 });
      const meta = await sharp(Buffer.from(out)).metadata();
      expect(meta).toMatchObject({ width: 400, height: 300, density: 211 });
      expect(meta.exif).toBeUndefined();
      expect(await sharp(Buffer.from(out)).raw().toBuffer()).toEqual(await sharp(Buffer.from(src)).raw().toBuffer());
    }
  });

  const sizeCm = async (b: Uint8Array) => {
    const m = await rasterMeta(Buffer.from(b));
    return [m.widthMm! / 10, m.heightMm! / 10];
  };

  it("a matching JPEG keeps its pixels and measures the paper", async () => {
    for (const [type, w, h] of [["other:10x15", 1800, 1200], ["other:10x15", 1000, 1500], ["other:3x3", 1000, 1000], ["other:20x30", 1500, 1000], ["A4", 1240, 1754]] as const) {
      const src = await jpeg(w, h);
      const paper = paperOfType(type)!;
      const made = exactJpeg(src, paper)!;
      const t = turnPaper({ width: w, height: h }, paper);
      const [cw, ch] = await sizeCm(made.bytes);
      expect(Math.abs(cw! - t.widthCm)).toBeLessThanOrEqual(EXACT_OFF_MM / 10 + 0.01);
      expect(Math.abs(ch! - t.heightCm)).toBeLessThanOrEqual(EXACT_OFF_MM / 10 + 0.01);
      expect(made.px).toEqual({ width: w, height: h });
      expect((await sharp(Buffer.from(made.bytes)).raw().toBuffer()).equals(await sharp(Buffer.from(src)).raw().toBuffer())).toBe(true);
    }
  });

  it("another file, or one too far off for a whole dpi, does not keep its pixels", () => {
    const p10x15 = paperOfType("other:10x15")!;
    expect(exactJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0]), p10x15)).toBeNull();
    // 1.5 % off the proportions: no question, but not the exact size either.
    expect(photoNeedsChoice({ width: 1827, height: 1200 }, p10x15)).toBe(false);
    expect(losslessDpi({ width: 1827, height: 1200 }, p10x15)).toBeNull();
  });

  /** Half red, half blue, so a turn or changed colours show. */
  const twoTone = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: "#d02010" } }).composite([
      { input: { create: { width: width >> 1, height, channels: 3, background: "#1030c0" } }, left: 0, top: 0 },
    ]);
  const seen = async (b: Uint8Array) => (await sharp(Buffer.from(b)).rotate().toColourspace("srgb").raw().toBuffer());

  it("a JPEG turned by EXIF stays turned the same way", async () => {
    const paper = paperOfType("other:10x15")!;
    for (const orientation of [2, 3, 6, 8]) {
      const src = new Uint8Array(await twoTone(1800, 1200).withMetadata({ orientation }).jpeg().toBuffer());
      const made = exactJpeg(src, paper)!;
      expect(parseJpegOrientation(made.bytes)).toBe(orientation);
      expect(made.dpi).toBe(305);
      expect((await sharp(Buffer.from(made.bytes)).metadata()).density).toBe(305);
      const meta = await rasterMeta(Buffer.from(made.bytes));
      const upright: boolean = orientation >= 5;
      expect([Math.round(meta.widthMm! / 10), Math.round(meta.heightMm! / 10)]).toEqual(upright ? [10, 15] : [15, 10]);
      expect((await seen(made.bytes)).equals(await seen(src))).toBe(true);
    }
  });

  /** With Adobe's marker (`transform` null: without); sharp writes no JFIF header itself. */
  const adobe = (jpeg: Uint8Array, transform: number | null): Uint8Array => {
    const marker = transform == null ? [] : [0xff, 0xee, 0, 14, 0x41, 0x64, 0x6f, 0x62, 0x65, 0, 100, 0, 0, 0, 0, transform];
    return Uint8Array.from([0xff, 0xd8, ...marker, ...jpeg.subarray(2)]);
  };

  it("the colours stay: no JFIF header where the file holds RGB or CMYK", async () => {
    const ycc = new Uint8Array(await twoTone(300, 200).jpeg().toBuffer());
    const cmyk = new Uint8Array(await twoTone(300, 200).toColourspace("cmyk").jpeg().toBuffer());
    // [file, may it get a JFIF header]: the first is read as RGB because of Adobe's 0.
    const files: [Uint8Array, boolean][] = [
      [adobe(ycc, 0), false],
      [adobe(ycc, 1), true],
      [adobe(ycc, null), true],
      [cmyk, false],
    ];
    const names = adobe(ycc, null);
    // Components named R, G, B: RGB as well (SOF and SOS both name them).
    for (let p = 2; p < names.length && names[p] === 0xff; p += 2 + ((names[p + 2]! << 8) | names[p + 3]!)) {
      const at: number = names[p + 1] === 0xc0 ? p + 10 : names[p + 1] === 0xda ? p + 5 : 0;
      if (at) [0x52, 0x47, 0x42].forEach((c, i) => (names[at + i * (names[p + 1] === 0xc0 ? 3 : 2)] = c));
      if (names[p + 1] === 0xda) break;
    }
    files.push([names, false]);
    for (const [src, jfif] of files) {
      for (const orientation of [1, 6]) {
        const out = withJpegDensity(src, 211, orientation)!;
        expect(out[3] === 0xe0).toBe(jfif);
        expect(parseJpegHead(out)!.dpi).toBe(211);
        const meta = await sharp(Buffer.from(out)).metadata();
        expect(meta).toMatchObject({ density: 211, space: (await sharp(Buffer.from(src)).metadata()).space });
        expect(parseJpegOrientation(out)).toBe(orientation);
        expect((await sharp(Buffer.from(out)).raw().toBuffer()).equals(await sharp(Buffer.from(src)).raw().toBuffer())).toBe(true);
      }
    }
  });

  it("Photoshop's own block goes: it can hold another density", async () => {
    const src = new Uint8Array(await jpeg(300, 200));
    const block = [0xff, 0xed, 0, 6, 1, 2, 3, 4];
    const out = withJpegDensity(Uint8Array.from([0xff, 0xd8, ...block, ...src.subarray(2)]), 211)!;
    expect(out.length).toBe(withJpegDensity(src, 211)!.length);
  });

  it("a PNG keeps its pixels and gets the density instead of its old one", async () => {
    for (const withOld of [true, false]) {
      const img = twoTone(1000, 1414).png();
      const src = await (withOld ? img.withMetadata({ density: 72 }) : img).toBuffer();
      const made = (await exactPng(new Blob([new Uint8Array(src)]), { width: 1000, height: 1414 }, paperOfType("A2")!))!;
      const out = Buffer.from(await new Blob(made.parts).arrayBuffer());
      const meta = await rasterMeta(out);
      expect(Math.abs(meta.widthMm! - 420)).toBeLessThanOrEqual(EXACT_OFF_MM);
      expect(Math.abs(meta.heightMm! - 594)).toBeLessThanOrEqual(EXACT_OFF_MM);
      expect(out.toString("latin1").split("pHYs")).toHaveLength(2);
      expect((await sharp(out).raw().toBuffer()).equals(await sharp(src).raw().toBuffer())).toBe(true);
    }
    const jpg = await jpeg(1000, 1414);
    expect(await exactPng(new Blob([jpg as BlobPart]), { width: 1000, height: 1414 }, paperOfType("A2")!)).toBeNull();
  });

  it("a large sheet is drawn anew only where that keeps up to 300 dpi of the picture", () => {
    const at = (type: string, width: number, height: number): boolean => drawKeepsDpi({ width, height }, paperOfType(type)!, startChoice(defaultCropMode(type)));
    expect(at("A2", 4961, 7016)).toBe(false);
    expect(at("A2", 3307, 4677)).toBe(true); // 200 dpi: 15.5 MP
    expect(at("A3", 3508, 4961)).toBe(false); // 300 dpi: 17.4 MP
    expect(at("A4", 9921, 14031)).toBe(true); // 1200 dpi: 300 is enough
    expect(at("other:10x15", 6000, 4000)).toBe(true);
    expect(at("other:20x30", 300, 200)).toBe(true);
  });

  it("a small matching picture gets a low dpi, not more pixels", () => {
    const small = { width: 300, height: 200 };
    const s = readySize(small, paperOfType("other:20x30")!, fill, 1);
    expect(s).toEqual({ dpi: 25, width: 295, height: 197 });
  });

  it("is not for other files", () => {
    expect(withJpegDensity(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0]), 300)).toBeNull();
  });
});

describe("the studio's ready file keeps the picture's own pixels", () => {
  const p10x15 = paperOfType("other:10x15")!;
  const phone = { width: 4032, height: 3024 };

  it("a frame of a 12 MP photo is copied pixel for pixel, whichever part it is", () => {
    for (const choice of [fill, { ...fill, zoom: 2.3, cx: 0.9, cy: 0.1 }]) {
      const { size, from } = nativeCut(phone, p10x15, choice);
      expect(from).toMatchObject({ width: size.width, height: size.height });
      expect([from.x, from.y, from.width, from.height].every(Number.isInteger)).toBe(true);
      expect(from.x + from.width).toBeLessThanOrEqual(phone.width);
      expect(from.y + from.height).toBeLessThanOrEqual(phone.height);
      expect(Math.abs((size.width / size.dpi) * 2.54 - 15)).toBeLessThanOrEqual(0.04);
      expect(Math.abs((size.height / size.dpi) * 2.54 - 10)).toBeLessThanOrEqual(0.04);
    }
    expect(nativeCut(phone, p10x15, fill).size).toEqual({ dpi: 683, width: 4032, height: 2688 });
  });

  it("printed whole: the picture is not scaled, white is added", () => {
    const { size } = nativeCut(phone, p10x15, startChoice("whole"));
    expect(size).toMatchObject({ width: 4536, height: 3024 });
    expect(placeOnSheet(phone, size, "whole")).toEqual({ x: 252, y: 0, width: 4032, height: 3024 });
  });

  it("a size no whole dpi fits is trimmed by a hair, not resampled; a PNG is not even trimmed", () => {
    const px = { width: 3000, height: 1200 };
    const jpeg = nativeCut(px, p18x24, fill);
    expect(jpeg.size).toEqual({ dpi: 169, width: 1597, height: 1198 });
    expect(jpeg.from).toMatchObject({ width: 1597, height: 1198 });
    const png = nativeCut(px, p18x24, fill, { wholeDpi: false });
    expect(png.size).toMatchObject({ width: 1600, height: 1200 });
  });

  it("no more than a phone can draw, and it is known when that costs resolution", () => {
    const p50x70 = paperOfType("other:50x70")!;
    const big = { width: 9000, height: 6000 };
    const { size } = nativeCut(big, p50x70, fill);
    expect(size.width * size.height).toBeLessThanOrEqual(READY_MAX_PIXELS);
    expect(dpiAfterLoss(big, p50x70, fill)).toBe(171);
    // 48 MP on 10×15 stays far over 300 dpi.
    expect(dpiAfterLoss({ width: 8064, height: 6048 }, p10x15, fill)).toBeNull();
    expect(dpiAfterLoss(phone, p50x70, fill)).toBeNull();
    // Whole pixels are no loss: stories, screenshots, an A4 at 150 dpi; nor are 293 of 300 dpi.
    for (const [width, height, w, h] of [[1080, 1920, 13, 18], [1080, 2400, 13, 18], [1080, 2340, 13, 18], [1080, 1080, 13, 18], [1240, 1754, 10, 15], [1240, 1754, 30, 45], [4000, 6000, 30, 40]] as const) {
      const type = `other:${w}x${h}`;
      for (const mode of ["fill", "whole"] as const) expect(dpiAfterLoss({ width, height }, paperOfType(type)!, startChoice(mode)), `${width}×${height} on ${type} ${mode}`).toBeNull();
    }
  });
});
