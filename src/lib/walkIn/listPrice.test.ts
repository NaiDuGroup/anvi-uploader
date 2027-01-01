import { describe, expect, it } from "vitest";
import { walkInPrintRecord, withoutRecordPrices } from "@/lib/shop/photoLineRecord";
import { photoPaperType, shopPrintPrice, type ShopPrintQuote } from "@/lib/storefront/printPrices";
import { followListPrice } from "./listOrderPrice";
import { isAtListPrice, listUnitPrice, recordOfFile } from "./listPrice";

const ref = (fileName: string) => ({ fileName, fileUrl: `uploads/1-x-${fileName}` });
const record = (quote: ShopPrintQuote, names: string[]) => walkInPrintRecord(quote, names.map(ref), shopPrintPrice(quote)!.itemTotals);
const photo = (size: string, copies = 1) => ({ size, finish: "glossy" as const, copies });
const photos = (...items: ReturnType<typeof photo>[]) => record({ kind: "print", mode: "photo", items }, items.map((_, i) => `${i}.jpg`));
const file = (fileName: string, paperType: string, more: object = {}) => ({ ...ref(fileName), copies: 1, color: "color", paperType, ...more });
const pdf = record({ kind: "print", mode: "doc", items: [{ format: "A4", color: "bw", sides: "two", pages: 4, copies: 1 }] }, ["a.pdf"]);

describe("list price of a studio line", () => {
  it("follows the size of a photo and the size, colour and pages of a document", () => {
    const rec = photos(photo("10x15"));
    const at = (paperType: string, more?: object) => listUnitPrice(rec, [file("0.jpg", paperType, more)]);
    expect([at("other:10x15"), at("other:30x40"), at("other:31x41"), at("A5")]).toEqual([6, 70, null, null]);
    expect(at("other:10x15", { photoMagnet: { size: "10x15", finish: "matte" } })).toBe(35);
    const doc = (paperType: string, more: object = {}) => listUnitPrice(pdf, [file("a.pdf", paperType, { color: "bw", pageCount: 4, ...more })]);
    expect([doc("A4"), doc("A4", { pageCount: 8 }), doc("A5")]).toEqual([8, 16, null]);
    expect(doc("A3")).toBeGreaterThan(8);
    // Pages nobody counted: the price stays where it is.
    expect(doc("A3", { pageCount: null })).toBeUndefined();
  });

  it("many photos on one line: the average per copy, and each row its own", () => {
    const rec = photos(photo("10x15", 3), photo("30x40"));
    const files = [file("0.jpg", "other:10x15", { copies: 3 }), file("1.jpg", "other:30x40")];
    expect(listUnitPrice(rec, files)).toBe(22);
    expect(isAtListPrice(rec, 22)).toBe(true);
    expect(isAtListPrice(rec, 20)).toBe(false);
    expect(listUnitPrice(recordOfFile(rec, files[1]!), [files[1]!])).toBe(70);
    expect(listUnitPrice(recordOfFile(rec, files[0]!), [{ ...files[0]!, paperType: photoPaperType("30x40") }])).toBe(70);
    // One of them is off the list: no price for the line.
    expect(listUnitPrice(rec, [files[0]!, { ...files[1]!, paperType: "other:31x41" }])).toBeNull();
  });

  it("is nothing for a plain staff line and a dealer's upload, and starts with a chosen photo", () => {
    expect(listUnitPrice(null, [file("a.jpg", "other:10x15")])).toBeUndefined();
    const dealer = withoutRecordPrices(photos(photo("10x15")));
    expect(listUnitPrice(dealer, [file("0.jpg", "other:30x40")])).toBeUndefined();
    expect(isAtListPrice(dealer, 6)).toBe(false);
    expect(listUnitPrice(null, [file("a.jpg", "other:10x15", { photoFinish: "matte" })])).toBe(6);
  });
});

describe("price of the order", () => {
  const line = (unit: number | null, copies = 1, productType = "paper_print") => ({ input: { productType, files: [{ copies }] }, manualUnitPriceMdl: unit });
  const stored = { price: 12, lines: [{ productType: "paper_print", manualUnitPriceMdl: 6, files: [{ copies: 2 }], shopLineData: photos(photo("10x15", 2)) }] };
  const price = (p: object) => followListPrice({ price: 12, typed: false, resolved: [line(70, 2)], stored, ...p });
  it("follows the lines only while it is their sum", () => {
    expect(price({})).toBe(140);
    expect(price({ resolved: [line(70, 2), line(null)] })).toBeNull();
    expect(price({ typed: true })).toBe(12);
    expect(price({ price: 99 })).toBe(99);
    expect(price({ stored: { ...stored, price: 50 }, price: 50 })).toBe(50);
    expect(price({ resolved: [line(70, 2), line(5, 1, "mug")] })).toBe(12);
    expect(price({ stored: { ...stored, lines: [{ ...stored.lines[0]!, shopLineData: null }] } })).toBe(12);
  });
});
