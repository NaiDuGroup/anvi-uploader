import { describe, expect, it } from "vitest";
import { namedPaperFormat, namedQuantity, quantityOnlyInName } from "./nameQuantity";

describe("namedQuantity", () => {
  it.each([
    ["A4, 200g mat, 37 buc.jpg", 37],
    ["carton 8x10cm - 48buc.png", 48],
    ["carnet_verde_2-buc копия.png", 2],
    ["pixuri_13_bucati.png", 13],
    ["cana_1_bucata.png", 1],
    ["стикеры 20 шт.png", 20],
    ["50 штук А4 (2).pdf", 50],
    ["plic 3 bucăți.jpg", 3],
    ["plic 3 bucăți.jpg".normalize("NFD"), 3],
    ["card 15 pcs.pdf", 15],
    ["брошюра 12 экз.pdf", 12],
    ["vizitka 100 de buc...jpg", 100],
    ["9x5cm_mat-200_buc3.jpg", 200],
    ["9x5 - 100 buc.jpg", 100],
    ["Sticker 6X6 cm-100buc-v2.png", 100],
    ["10x5cm, taiate fiecare aparte - 50 buc.jpg", 50],
    // Typos and letters added to make the name unique.
    ["A4 300 buccc.jpg", 300],
    ["3_buctttti.jpg", 3],
    ["2 bucataa.jpg", 2],
    ["2bucatiii.png", 2],
    ["5 bucmm.png", 5],
    ["4_buccati.png", 4],
    ["A4, 2 bucс.jpg", 2],
  ])("%s → %i", (name, quantity) => {
    expect(namedQuantity([name])).toBe(quantity);
  });

  it.each([
    "50 x 70.jpg",
    "40 x 60 foaie.jpg",
    "10x15cm.jpg",
    "10x15 buc.jpg",
    "2 копия.jpg",
    "poza копия.jpg",
    "poza copie (2).jpg",
    "raport 2026 copie.pdf",
    "A4, 300g mat.jpg",
    "A4 buc.jpg",
    "+373 69 000 001.jpg",
    "0-02-05-7da417129446356bb719c16ffe66d7ed.jpg",
    "viber_image_2026-04-13_12-38-31-400.jpg",
    "6947967000000.jpg",
    "logo x20.png",
    "2 buc fiecare.zip",
    "cate 5 bucati de fiecare.rar",
    "po 14 buc.rar",
    "по 10 шт.zip",
    "4 шт на листе А4.pdf",
    "300 - 400 шт.jpg",
    "1 500 buc.jpg",
    "tricou alb - 5 buc S si 3 buc M.png",
    "puzzle_a4_120_buc.zip",
    "30 bucuresti.jpg",
    "2 buchete.jpg",
    "https://drive.google.com/file/d/1a-3pcs-48buc/view?usp=sharing",
  ])("%s → nothing", (name) => {
    expect(namedQuantity([name])).toBeNull();
  });

  it("front and back of one line are one quantity; two numbers are none", () => {
    expect(namedQuantity(["Front 108 buc.jpg", "Back 108 buc.jpg", null])).toBe(108);
    expect(namedQuantity(["Front 108 buc.jpg", "Back.jpg"])).toBe(108);
    expect(namedQuantity(["Front 108 buc.jpg", "Back 54 buc.jpg"])).toBeNull();
  });
});

describe("quantityOnlyInName", () => {
  const line = { productType: "paper_print", quantity: 1, fileNames: ["A4 48 buc.jpg"] };
  it("only for a line of exactly 1 whose quantity is one number", () => {
    expect(quantityOnlyInName(line)).toBe(48);
    expect(quantityOnlyInName({ ...line, productType: "business_card" })).toBe(48);
    // 54 entered for 108 can be sheets.
    expect(quantityOnlyInName({ ...line, quantity: 54 })).toBeNull();
    expect(quantityOnlyInName({ ...line, quantity: null })).toBeNull();
    expect(quantityOnlyInName({ ...line, fileNames: ["A4 1 buc.jpg"] })).toBeNull();
    expect(quantityOnlyInName({ ...line, productType: "dtf_apparel" })).toBeNull();
    expect(quantityOnlyInName({ ...line, inGiftSet: true })).toBeNull();
  });
});

describe("namedPaperFormat", () => {
  it.each([
    ["A3, 150g mat.pdf", "A3"],
    ["а5_flyer.pdf", "A5"],
    ["poster A4 (2).pdf", "A4"],
    ["A5 pe foaie A3.pdf", null],
    ["A3+ 300g.pdf", null],
    ["SRA3.pdf", null],
    ["A2 poster.pdf", null],
    ["orgstecloA5.png", null],
    ["A40.pdf", null],
    ["poster.pdf", null],
  ])("%s → %s", (name, format) => {
    expect(namedPaperFormat([name])).toBe(format);
  });
});
