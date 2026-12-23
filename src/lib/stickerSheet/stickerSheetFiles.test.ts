import { describe, expect, it } from "vitest";
import {
  stickerCopiesFromPath,
  stickerPooledFileOrder,
  stickerPooledPages,
  stickerPooledPieces,
  stickerSheetsFromPath,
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

describe("«Пакет файлов» «листов»: whole sheets from names", () => {
  /** Prod #12112: the client's four files (as uploaded, with the storage prefix too). */
  const order12112 = [
    "stickere_3x3_cm_taiere_contur_5_foi_A4.png",
    "stickere_4x4_cm_taiere_conttur_5_foi_A4.png",
    "1798013410726-F6vxXah4-stickere_4x4_cm_taiere_contur_5_foi_A4.png",
    "1798013411169-nF8-u_-3-stickere_3x3_cm_taiere_conttur_5_foi_A4.png",
  ];
  it("prod #12112: «5_foi_A4» = 5 A4 sheets, never 5 pieces; «3x3_cm» / «4x4_cm» still read as sizes", () => {
    for (const name of order12112) {
      expect(stickerSheetsFromPath(name)).toEqual({ sheets: 5, format: "A4", from: "file" });
      expect(stickerCopiesFromPath(name)).toBeNull();
    }
    expect(stickerSizeFromPath(order12112[0]!)).toEqual({ widthMm: 30, heightMm: 30 });
    expect(stickerSizeFromPath(order12112[1]!)).toEqual({ widthMm: 40, heightMm: 40 });
    expect(stickerSizeFromPath("logo 4x4cm.png")).toEqual({ widthMm: 40, heightMm: 40 });
    expect(stickerSizeFromPath("logo_10_x_9_mm.png")).toEqual({ widthMm: 10, heightMm: 9 });
  });
  it("Romanian, Russian and English spellings; the format when stated (Cyrillic А too)", () => {
    expect(stickerSheetsFromPath("logo 5 foi A4.png")).toEqual({ sheets: 5, format: "A4", from: "file" });
    expect(stickerSheetsFromPath("logo 5 foi.png")).toEqual({ sheets: 5, format: null, from: "file" });
    expect(stickerSheetsFromPath("logo 1 foaie A3.png")).toEqual({ sheets: 1, format: "A3", from: "file" });
    expect(stickerSheetsFromPath("logo 5 coli A4.png")?.sheets).toBe(5);
    expect(stickerSheetsFromPath("logo 2 coala A3.jpg")).toEqual({ sheets: 2, format: "A3", from: "file" });
    expect(stickerSheetsFromPath("logo 5 file A4.png")).toEqual({ sheets: 5, format: "A4", from: "file" });
    expect(stickerSheetsFromPath("логотип 5 листов А4.png")).toEqual({ sheets: 5, format: "A4", from: "file" });
    expect(stickerSheetsFromPath("логотип 3 листа.png")).toEqual({ sheets: 3, format: null, from: "file" });
    expect(stickerSheetsFromPath("логотип 1 лист A3.png")).toEqual({ sheets: 1, format: "A3", from: "file" });
    expect(stickerSheetsFromPath("logo 5 sheets A3.png")).toEqual({ sheets: 5, format: "A3", from: "file" });
    expect(stickerSheetsFromPath("logo-12-sheet-a4.png")).toEqual({ sheets: 12, format: "A4", from: "file" });
  });
  it("a folder states the sheets when the file does not; the file's own name wins", () => {
    expect(stickerSheetsFromPath("comanda/5 foi A4/logo.png")).toEqual({ sheets: 5, format: "A4", from: "folder" });
    expect(stickerSheetsFromPath("5 foi A4/logo 2 foi.png")).toEqual({ sheets: 2, format: null, from: "file" });
  });
  it("not sheets: pieces, sizes, «file» without a format, words that only start like it", () => {
    expect(stickerSheetsFromPath("logo 5 buc.png")).toBeNull();
    expect(stickerSheetsFromPath("logo 10x9cm.png")).toBeNull();
    expect(stickerSheetsFromPath("design 2 file.png")).toBeNull();
    expect(stickerSheetsFromPath("100 листовок A5.png")).toBeNull();
    expect(stickerSheetsFromPath("IMG_2024.jpg")).toBeNull();
    expect(stickerSheetsFromPath("A4.png")).toBeNull();
  });
  it("a sheet count next to «x»: the pieces parser no longer reads it as copies", () => {
    expect(stickerCopiesFromPath("logo x 5 foi A4.png")).toBeNull();
    expect(stickerCopiesFromPath("logo 5 листов.png")).toBeNull();
    // Pieces stated alongside sheets are still pieces.
    expect(stickerCopiesFromPath("logo 3 buc 5 foi.png")?.copies).toBe(3);
  });
});
