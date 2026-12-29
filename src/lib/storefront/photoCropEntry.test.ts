import { describe, expect, it } from "vitest";
import { choiceKey, exactKey } from "@/lib/photoCrop/decision";
import { shopCropTexts } from "./cropTexts";
import { shopT } from "./i18n";
import { cropDpi, cropPaperType, cropProblem, cropState, entryDecision, needsOriginal, originalRef, uploadsOwn, wantsReady, type CropEntry } from "./photoCropEntry";
import { patchPhotoChoice } from "./printForm";
import { printItemPaperType, SHOP_PHOTO_SIZES, type ShopPhotoItem } from "./printPrices";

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
    for (const s of SHOP_PHOTO_SIZES.filter((x) => !x.cards)) expect(cropPaperType(s.id)).toBe(printItemPaperType("photo", { size: s.id, finish: "glossy", copies: 1 }));
    expect(cropState(entry({ photo: { size: "polaroid" } }))).toBe("plain");
  });

  it("matching photos are only made to size, others are asked about, made, then ready", () => {
    const match = entry({ photo: { size: "10x15" } });
    expect(cropState(match)).toBe("exact");
    const made = { ...match, ready: { key: exactKey("other:10x15"), ref: { fileKey: "k", fileName: "a_10x15.jpg" }, px, thumb: "" } };
    expect(cropState(made)).toBe("exact_ready");
    expect([match, made, entry()].map(uploadsOwn)).toEqual([true, true, false]);
    // Same proportions, another size: another file.
    expect(cropState({ ...made, photo: { size: "20x30" } })).toBe("exact");
    // No file of this size could be made: as picked, for this size only.
    expect(cropState({ ...match, exactFailed: "other:10x15" })).toBe("plain");
    expect(cropState({ ...match, exactFailed: "other:10x15", photo: { size: "20x30" } })).toBe("exact");
    expect(cropState(entry())).toBe("ask");
    expect(cropState(confirmed(entry()))).toBe("prepare");
    expect(cropState(ready(entry()))).toBe("ready");
  });

  it("a file made for a size or a frame chosen before is not wanted any more", () => {
    const match = entry({ photo: { size: "20x30" } });
    expect([exactKey("other:20x30"), exactKey("other:10x15")].map((k) => wantsReady(match, k))).toEqual([true, false]);
    const framed = confirmed(entry());
    const key = choiceKey(framed.crop!.paperType, framed.crop!.choice);
    expect(wantsReady(framed, key)).toBe(true);
    expect(wantsReady({ ...framed, photo: { size: "30x40" } }, key)).toBe(false);
    expect(wantsReady({ ...framed, crop: { ...framed.crop!, choice: { ...framed.crop!.choice, cx: 0.45 } } }, key)).toBe(false);
    expect(wantsReady({ ...match, photo: { size: "polaroid" } }, exactKey("other:20x30"))).toBe(false);
  });

  it("another size or frame asks again", () => {
    expect(cropState({ ...ready(entry()), photo: { size: "30x40" } })).toBe("ask");
    const r = ready(entry());
    expect(cropState({ ...r, crop: { ...r.crop!, choice: { ...r.crop!.choice, cx: 0.45 } } })).toBe("prepare");
    // Back to the confirmed size: nothing was lost.
    expect(cropState({ ...ready(entry()), photo: { size: "18x24" } })).toBe("ready");
  });

  it("a magnet is cut like the paper photo of its size: switching keeps the choice, a replaced size asks again", () => {
    // The page's row: the crop fields and the photo options side by side.
    const row = { ...ready(entry({ photo: { size: "30x45" }, px: { width: 4000, height: 3000 } })), photo: { size: "30x45", finish: "matte", copies: 1 } as ShopPhotoItem };
    expect(cropState(row)).toBe("ready");
    // 30×45 is not made as a magnet: 30×42 has other proportions, the ready 30×45 is not sent.
    const magnet = { ...row, ...patchPhotoChoice(row, { magnet: true }) };
    expect([magnet.photo.size, magnet.resizedFrom, cropState(magnet)]).toEqual(["30x42", "30x45", "ask"]);
    const back = { ...magnet, ...patchPhotoChoice(magnet, { magnet: false }) };
    expect([back.photo.size, back.resizedFrom, cropState(back)]).toEqual(["30x45", undefined, "ready"]);
    for (const size of ["20x25", "20x30", "30x42", "10x15"]) {
      const paper = ready(entry({ photo: { size }, px: { width: 3000, height: 1200 } }));
      expect(cropState(paper)).toBe("ready");
      expect(cropState({ ...paper, photo: { size, magnet: true } })).toBe("ready");
    }
  });

  it("a polaroid goes as it is, standing or lying, on paper and as a magnet", () => {
    for (const p of [px, { width: 3000, height: 4000 }])
      for (const magnet of [true, undefined]) {
        expect(cropState(entry({ px: p, photo: { size: "polaroid", magnet } }))).toBe("plain");
        // The file made for another size is not a polaroid's.
        expect(cropState({ ...ready(entry({ px: p })), photo: { size: "polaroid", magnet } })).toBe("plain");
      }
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
    // Its own size needs nothing; one of the same proportions is another file of its own.
    expect(needsOriginal({ ...sent, photo: { size: "10x15" } })).toBe(false);
    expect(needsOriginal({ ...sent, photo: { size: "20x30" } })).toBe(true);
    expect(cropState({ ...sent, photo: { size: "20x30" }, missing: true })).toBe("plain");
    expect(needsOriginal({ ...sent, photo: { size: "polaroid" }, px: null })).toBe(false);
    // Back again: the usual choice; not there any more: picked again.
    expect(cropState({ ...sent, file })).toBe("ask");
    expect(cropState({ ...sent, missing: true })).toBe("pick_again");
    // A framed file is not the original, a repeated order's copy is not public.
    expect(cropState({ ...sent, ref: { ...sent.ref!, printReady: true } })).toBe("pick_again");
    expect(cropState({ ...sent, ref: { ...sent.ref!, fileKey: "shop-orders/1-a.jpg" } })).toBe("pick_again");
  });

  it("a cart line made to size without a question: another size starts from the picked picture, never from the made one", () => {
    const original = { fileKey: "uploads/1-a.jpg", fileName: "a.jpg" };
    const sent: CropEntry = entry({ file: undefined, photo: { size: "10x15" }, storedSize: "10x15", ref: { fileKey: "uploads/2-a_10x15.jpg", fileName: "a_10x15.jpg", printReady: true, original } });
    expect(cropState(sent)).toBe("plain");
    expect(originalRef(sent)).toEqual(original);
    for (const size of ["18x24", "20x30", "polaroid"]) expect(needsOriginal({ ...sent, photo: { size } })).toBe(true);
    expect(cropState({ ...sent, photo: { size: "20x30" }, missing: true })).toBe("pick_again");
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
