import { describe, expect, it } from "vitest";
import { photoRecordAfterEdit, walkInPrintRecord } from "@/lib/shop/photoLineRecord";
import { shopPrintPrice, type ShopPrintQuote } from "@/lib/storefront/printPrices";
import { listUnitPrice } from "./listPrice";
import { choiceLinesOfNotes, repeatedPrints, repeatsAsOneRow } from "./repeatPrint";

const ref = (fileName: string, paperType = "A4") => ({ fileName, fileUrl: `uploads/1-x-${fileName}`, paperType });
/** As the anvi.md checkout stores it: no `walkIn`. */
const site = (quote: ShopPrintQuote, names: string[]) => {
  return { ...walkInPrintRecord(quote, names.map((n) => ref(n)), shopPrintPrice(quote)!.itemTotals), walkIn: undefined };
};
const docs = site(
  {
    kind: "print",
    mode: "doc",
    items: [
      { format: "A4", color: "bw", sides: "two", pages: 4, copies: 1 },
      { format: "A4", color: "bw", sides: "one", pages: 2, copies: 1 },
    ],
  },
  ["a.pdf", "b.pdf"],
);

describe("what a repeated order takes from the record", () => {
  it("documents: sides and pages by file, whatever the order of the files", () => {
    expect(repeatedPrints(docs, [ref("b.pdf"), ref("a.pdf")])).toEqual([{ sides: "one", pages: 2 }, { sides: "two", pages: 4 }]);
    // Replaced under another name: the one left.
    expect(repeatedPrints(docs, [ref("new.pdf"), ref("b.pdf")])).toEqual([{ sides: "two", pages: 4 }, { sides: "one", pages: 2 }]);
    // Two unknown files of two kinds: nothing is guessed.
    expect(repeatedPrints(docs, [ref("x.pdf"), ref("y.pdf")])).toEqual([null, null]);
    expect(repeatedPrints(null, [ref("a.pdf")])).toEqual([null]);
  });

  it("photos of the site: the finish of each and the card of a polaroid", () => {
    const rec = site(
      { kind: "print", mode: "photo", items: [{ size: "10x15", finish: "matte", copies: 1 }, { size: "polaroid", finish: "glossy", copies: 2, card: "landscape", whole: true }] },
      ["1.jpg", "2.jpg"],
    );
    expect(repeatedPrints(rec, [ref("1.jpg", "other:10x15"), ref("2.jpg", "other:10x7.5")])).toEqual([
      { finish: "matte", look: {} },
      { finish: "glossy", look: { card: "landscape", whole: true } },
    ]);
  });

  it("one row: not for documents, nor for prints and magnets together", () => {
    const files = [ref("a.pdf"), ref("b.pdf")];
    expect([repeatsAsOneRow(docs, files, 50), repeatsAsOneRow(docs, files, 1)]).toEqual([false, true]);
    const photo = { size: "10x15", finish: "matte" as const, copies: 1 };
    const pics = [ref("1.jpg", "other:10x15"), ref("2.jpg", "other:10x15")];
    const of = (magnet: object) => site({ kind: "print", mode: "photo", items: [photo, { ...photo, ...magnet }] }, ["1.jpg", "2.jpg"]);
    expect([repeatsAsOneRow(of({}), pics, 50), repeatsAsOneRow(of({ finish: "glossy" }), pics, 50), repeatsAsOneRow(of({ magnet: true }), pics, 50)]).toEqual([true, true, false]);
  });

  it("the new line gets the record and the list price of the walk-in page", () => {
    const file = { ...ref("a.pdf"), copies: 2, color: "bw", pageCount: 4, docSides: "two" as const };
    expect(listUnitPrice(null, [file])).toBe(8);
    expect(listUnitPrice(null, [{ ...file, pageCount: null }])).toBeUndefined();
    expect(photoRecordAfterEdit({ stored: null, isPaper: true, files: [file], site: false, manualUnitPriceMdl: 8 })).toMatchObject({
      walkIn: true,
      total: 16,
      quote: { mode: "doc", items: [{ format: "A4", color: "bw", sides: "two", pages: 4, copies: 2 }] },
    });
    expect(photoRecordAfterEdit({ stored: null, isPaper: true, files: [{ ...file, docSides: undefined }], site: false })).toBeUndefined();
  });

  it("notes: only what was chosen for files without a price", () => {
    expect(choiceLinesOfNotes("Позвонить\nДвусторонняя печать: a5.pdf\nФото · матовая: https://x")).toBe("Двусторонняя печать: a5.pdf\nФото · матовая: https://x");
    expect(choiceLinesOfNotes(null)).toBe("");
  });
});
