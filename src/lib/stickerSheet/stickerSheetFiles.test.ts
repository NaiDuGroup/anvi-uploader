import { describe, expect, it } from "vitest";
import {
  stickerCopiesFromPath,
  stickerPooledFileOrder,
  stickerPooledPages,
  stickerPooledPieces,
  stickerSizeFromPath,
} from "./stickerSheetFiles";

describe("«Пакет файлов» for sticker sheets: copies from names", () => {
  const root = "10x9cm, stickere decupate, la fiecare scrie cantitatea in mapa";
  it("prod #11669 folders: 1 / 2 / 4 / 5 buc (de) fiecare", () => {
    expect(stickerCopiesFromPath(`${root}/10x9cm, 1 buc fiecare, stickere/a.jpg`)).toEqual({ copies: 1, from: "folder" });
    expect(stickerCopiesFromPath(`${root}/10x9cm, 2 buc de fiecare, stickere/b.jpg`)).toEqual({ copies: 2, from: "folder" });
    expect(stickerCopiesFromPath(`${root}/10x9cm, 4 buc fiecare/c.jpg`)).toEqual({ copies: 4, from: "folder" });
    expect(stickerCopiesFromPath(`${root}/10x9cm, 5 buc fiecare/d.jpg`)).toEqual({ copies: 5, from: "folder" });
    expect(stickerCopiesFromPath(`${root}/x.jpg`)).toBeNull();
  });
  it("the file's own name wins over the folder; other spellings", () => {
    expect(stickerCopiesFromPath("5 buc fiecare/logo 3 buc.png")).toEqual({ copies: 3, from: "file" });
    expect(stickerCopiesFromPath("logo 12 шт.png")?.copies).toBe(12);
    expect(stickerCopiesFromPath("logo_7pcs.png")?.copies).toBe(7);
    expect(stickerCopiesFromPath("logo x 6.png")?.copies).toBe(6);
    expect(stickerCopiesFromPath("logo 8x.png")?.copies).toBe(8);
    expect(stickerCopiesFromPath("logo 9 copii.jpg")?.copies).toBe(9);
    // A size is not a count.
    expect(stickerCopiesFromPath("logo 10x9cm.jpg")).toBeNull();
    expect(stickerCopiesFromPath("IMG_2024.jpg")).toBeNull();
  });
  it("size from names: 10x9cm → 100 × 90 mm", () => {
    expect(stickerSizeFromPath(`${root}/10x9cm, 1 buc fiecare/a.jpg`)).toEqual({ widthMm: 100, heightMm: 90 });
    expect(stickerSizeFromPath("50 x 33 mm/logo.png")).toEqual({ widthMm: 50, heightMm: 33 });
    expect(stickerSizeFromPath("logo.png")).toBeNull();
  });
});

describe("«Пакет файлов»: pooling", () => {
  it("files in natural name order, copies consecutive, pieces filled page by page", () => {
    const files = stickerPooledFileOrder([
      { id: "b", fileName: "img10.jpg", copies: 2 },
      { id: "a", fileName: "img2.jpg", copies: 3 },
    ]);
    expect(files.map((f) => f.id)).toEqual(["a", "b"]);
    expect(stickerPooledPieces(files)).toBe(5);
    expect(stickerPooledPages(files, 4)).toEqual([["a", "a", "a", "b"], ["b"]]);
    expect(stickerPooledPages(files, 4, 3)).toHaveLength(3);
  });
  it("prod #11669: 15 × 1 + 4 × 2 + 8 × 4 + 6 × 5 = 85 pieces", () => {
    const f = (n: number, c: number, p: string) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, copies: c }));
    expect(stickerPooledPieces([...f(15, 1, "a"), ...f(4, 2, "b"), ...f(8, 4, "c"), ...f(6, 5, "d")])).toBe(85);
  });
});
