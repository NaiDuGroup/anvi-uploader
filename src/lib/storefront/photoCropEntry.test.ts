import { describe, expect, it } from "vitest";
import { choiceKey } from "@/lib/photoCrop/decision";
import { shopCropTexts } from "./cropTexts";
import { shopT } from "./i18n";
import { cropDpi, cropPaperType, cropProblem, cropState, entryDecision, needsOriginal, type CropEntry } from "./photoCropEntry";
import { printItemPaperType, SHOP_PHOTO_SIZES } from "./printPrices";

const file = { name: "a.jpg" } as File;
const px = { width: 6000, height: 4000 };
const entry = (p: Partial<CropEntry> = {}): CropEntry => ({ file, name: "a.jpg", px, photo: { size: "18x24" }, ...p });
const confirmed = (e: CropEntry): CropEntry => ({ ...e, crop: { ...entryDecision(e), confirmed: true } });
const ready = (e: CropEntry): CropEntry => {
  const c = confirmed(e);
  return { ...c, ready: { key: choiceKey(c.crop!.paperType, c.crop!.choice), ref: { fileKey: "k", fileName: "a_18x24.jpg" }, px, thumb: "" } };
};

describe("which file of a photo is ordered", () => {
  it("the paper is the one stored with the order; the polaroid has no choice", () => {
    for (const s of SHOP_PHOTO_SIZES.filter((x) => !x.imageCm)) expect(cropPaperType(s.id)).toBe(printItemPaperType("photo", { size: s.id, finish: "glossy", copies: 1 }));
    expect(cropState(entry({ photo: { size: "polaroid" } }))).toBe("plain");
  });

  it("matching photos go as they are, others are asked about, made, then ready", () => {
    expect(cropState(entry({ photo: { size: "10x15" } }))).toBe("plain");
    expect(cropState(entry())).toBe("ask");
    expect(cropState(confirmed(entry()))).toBe("prepare");
    expect(cropState(ready(entry()))).toBe("ready");
  });

  it("another size or frame asks again", () => {
    expect(cropState({ ...ready(entry()), photo: { size: "30x40" } })).toBe("ask");
    const r = ready(entry());
    expect(cropState({ ...r, crop: { ...r.crop!, choice: { ...r.crop!.choice, cx: 0.45 } } })).toBe("prepare");
    // Back to the confirmed size: nothing was lost.
    expect(cropState({ ...ready(entry()), photo: { size: "18x24" } })).toBe("ready");
  });

  it("waits while the picture is opened; one that cannot be opened goes as it is", () => {
    expect(cropState(entry({ px: null }))).toBe("reading");
    expect(cropProblem([entry({ px: null })])).toBe("cropReading");
    expect(cropState(entry({ px: null, pxFailed: true }))).toBe("plain");
  });

  it("a cart line without its picture: left alone until its size changes", () => {
    const made: Partial<CropEntry> = { file: undefined, px: { width: 2835, height: 2126 }, ref: { fileKey: "k", fileName: "a_18x24.jpg", printReady: true }, storedSize: "18x24" };
    expect(cropState(entry(made))).toBe("plain");
    // Same proportions, but the file measures 18×24: it is not sent as 30×40.
    expect(cropState(entry({ ...made, photo: { size: "30x40" } }))).toBe("pick_again");
    expect(cropProblem([entry({ ...made, photo: { size: "30x40" } })])).toBe("cropPickAgainAll");
    const plain: Partial<CropEntry> = { file: undefined, storedSize: "10x15" };
    expect(cropState(entry({ ...plain, photo: { size: "10x15" } }))).toBe("plain");
    expect(cropState(entry({ ...plain, photo: { size: "30x45" } }))).toBe("plain");
    expect(cropState(entry({ ...plain, photo: { size: "18x24" } }))).toBe("pick_again");
    // A repeated order: the pixels are not known.
    expect(cropState(entry({ ...plain, px: null }))).toBe("pick_again");
    expect(cropState(entry({ ...plain, px: null, name: "IMG.HEIC" }))).toBe("plain");
  });

  it("a cart line that went out untouched gets its picture back from the storage", () => {
    const sent: CropEntry = entry({ file: undefined, storedSize: "10x15", ref: { fileKey: "uploads/1-a.jpg", fileName: "a.jpg" } });
    expect(needsOriginal(sent)).toBe(true);
    expect(cropProblem([sent])).toBe("cropReading");
    // Its own size, or one of the same proportions, needs nothing.
    expect(needsOriginal({ ...sent, photo: { size: "10x15" } })).toBe(false);
    expect(needsOriginal({ ...sent, photo: { size: "polaroid" }, px: null })).toBe(false);
    // Back again: the usual choice; not there any more: picked again.
    expect(cropState({ ...sent, file })).toBe("ask");
    expect(cropState({ ...sent, missing: true })).toBe("pick_again");
    // A framed file is not the original, a repeated order's copy is not public.
    expect(cropState({ ...sent, ref: { ...sent.ref!, printReady: true } })).toBe("pick_again");
    expect(cropState({ ...sent, ref: { ...sent.ref!, fileKey: "shop-orders/1-a.jpg" } })).toBe("pick_again");
  });

  it("the dpi follows the zoom", () => {
    const e = entry();
    const d = entryDecision(e);
    expect(cropDpi({ ...e, crop: { ...d, choice: { ...d.choice, zoom: 2 } } })).toBe(Math.floor((4000 / (18 / 2.54)) / 2));
  });
});

it("the crop step's words are filled in every language", () => {
  for (const lang of ["ro", "ru", "en"] as const) {
    const t = shopCropTexts(shopT(lang), "add");
    const all = Object.values(t).map((v) => (typeof v === "function" ? (v as (a: never, b: never) => string)(3 as never, 7 as never) : v));
    for (const s of all) expect(s).toMatch(/^[^{}|]+$/);
  }
});
