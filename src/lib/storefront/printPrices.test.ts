import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { repeatPrintLine } from "@/lib/shop/account/accountRules";
import { parseShopPrintLine, printItemText, printLineImage, printLineTitle, printOptionsText, printStaffSummaryRu, printQtyText, shopPrintFiles, shopPrintFilesProblem } from "@/lib/shop/printLine";
import { canStepQuantity, lineQuantity, parseCart, serializeCart, withQuantity, type CartLine } from "./cart";
import { lineMissingFile } from "./fileRules";
import { SHOP_LANGS, SHOP_STRING_KEYS, shopT } from "./i18n";
import { describeQuoteLine, EMPTY_LINE_LABELS } from "./lineLabels";
import { nearestMagnetSize, patchPhotoChoice } from "./printForm";
import { parsePublicQuoteLine } from "@/lib/publicQuote/publicQuoteSchema";
import { betterPhotoSize, photoCrop } from "./printFit";
import { countPdfPages, isBigPrintFile, printFileKind } from "./printFiles";
import {
  docSheets,
  isMagnetSize,
  isShopPrintQuote,
  photoCard,
  photoLineKind,
  photoSizeText,
  photoDpi,
  photoLowRes,
  printItemPaperType,
  SHOP_DOC_PRICES,
  SHOP_PHOTO_DEFAULT_FINISH,
  SHOP_PHOTO_SIZES,
  SHOP_POLAROID,
  SHOP_PRINT_MAX_FILES,
  PRINT_LINE_MAX_FILES,
  SHOP_PRINT_PRICE_TABLE,
  shopPrintPrice,
  type ShopDocItem,
  type ShopPrintQuote,
} from "./printPrices";

const doc = (items: Partial<ShopDocItem>[]): ShopPrintQuote => ({
  kind: "print",
  mode: "doc",
  items: items.map((i) => ({ format: "A4", color: "bw", sides: "one", pages: 1, copies: 1, ...i })),
});
const photo = (items: { size?: string; finish?: "glossy" | "matte"; copies?: number; magnet?: true }[]): ShopPrintQuote => ({
  kind: "print",
  mode: "photo",
  items: items.map((i) => ({ size: "10x15", finish: "glossy", copies: 1, ...i })),
});

describe("print price list (PDF pages 6 and 9)", () => {
  it("documents: b/w A4 2 lei a side, duplex 4 a sheet; A3 4 / 8; colour A4 5, A3 10", () => {
    expect(shopPrintPrice(doc([{ pages: 10 }]))?.total).toBe(20);
    expect(shopPrintPrice(doc([{ pages: 10, sides: "two" }]))?.total).toBe(20);
    expect(shopPrintPrice(doc([{ format: "A3", pages: 3 }]))?.total).toBe(12);
    expect(shopPrintPrice(doc([{ format: "A3", pages: 4, sides: "two" }]))?.total).toBe(16);
    expect(shopPrintPrice(doc([{ color: "color", pages: 3 }]))?.total).toBe(15);
    expect(shopPrintPrice(doc([{ color: "color", format: "A3", pages: 1 }]))?.total).toBe(10);
  });

  it("guessed values: colour duplex = 2 × one side (A4 10, A3 20)", () => {
    expect(SHOP_DOC_PRICES.A4.color.two[0]!.priceMdl).toBe(10);
    expect(SHOP_DOC_PRICES.A3.color.two[0]!.priceMdl).toBe(20);
  });

  it("duplex with an odd page count: the last page is one-sided", () => {
    expect(docSheets({ pages: 5, sides: "two" })).toEqual({ one: 1, two: 2 });
    // 2 duplex sheets × 10 + 1 side × 5, × 2 copies.
    expect(shopPrintPrice(doc([{ color: "color", sides: "two", pages: 5, copies: 2 }]))?.total).toBe(50);
  });

  it("copies multiply; quantity = printed pages; per-file totals add up", () => {
    const p = shopPrintPrice(doc([{ pages: 12, copies: 3 }, { pages: 1, color: "color" }]))!;
    expect(p.itemTotals).toEqual([72, 5]);
    expect(p.total).toBe(77);
    expect(p.quantity).toBe(37);
  });

  it("photos by size, mixed sizes in one line", () => {
    const prices = Object.fromEntries(SHOP_PHOTO_SIZES.map((s) => [s.id, s.tiers[0]!.priceMdl]));
    expect(prices).toEqual({
      polaroid: 8,
      "9x13": 6,
      "10x15": 6,
      "13x18": 10,
      "15x21": 15,
      "18x24": 25,
      "20x25": 30,
      "20x30": 30,
      "21x30": 30,
      "25x30": 35,
      "25x38": 40,
      "30x40": 70,
      "30x42": 70,
      "30x45": 70,
    });
    const p = shopPrintPrice(photo([{ copies: 10 }, { size: "13x18", finish: "matte", copies: 2 }, { size: "21x30" }]))!;
    expect(p.itemTotals).toEqual([60, 20, 30]);
    expect(p.total).toBe(110);
    expect(p.quantity).toBe(13);
    expect(SHOP_PHOTO_DEFAULT_FINISH).toBe("glossy");
  });

  it("totals are whole lei", () => {
    for (const q of [doc([{ pages: 7, copies: 3, sides: "two", color: "color" }]), photo([{ size: "polaroid", copies: 7 }])]) {
      const p = shopPrintPrice(q)!;
      expect(Number.isInteger(p.total)).toBe(true);
      p.itemTotals.forEach((v) => expect(Number.isInteger(v)).toBe(true));
    }
  });

  it("a bigger quantity is never cheaper once tiers exist (pooled per price row)", () => {
    const table = {
      ...SHOP_PRINT_PRICE_TABLE,
      photo: { ...SHOP_PRINT_PRICE_TABLE.photo, "10x15": [{ minQty: 1, priceMdl: 6 }, { minQty: 100, priceMdl: 4 }] },
    };
    const at = (n: number) => shopPrintPrice(photo([{ copies: n }]), table)!.total;
    expect(at(99)).toBe(400); // capped by 100 × 4
    expect(at(100)).toBe(400);
    expect(at(80)).toBe(400); // 480 → 400
    expect(at(60)).toBe(360);
    for (let n = 1; n < 150; n++) expect(at(n)).toBeLessThanOrEqual(at(n + 1));
    // Two files of one size share the tier.
    const two = shopPrintPrice(photo([{ copies: 50 }, { copies: 50 }]), table)!;
    expect(two.total).toBe(400);
    expect(two.itemTotals.reduce((s, v) => s + v, 0)).toBe(400);
  });

  it("rejects invalid lines", () => {
    expect(shopPrintPrice(doc([{ pages: 0 }]))).toBeNull();
    expect(shopPrintPrice(photo([{ size: "11x11" }]))).toBeNull();
    expect(isShopPrintQuote({ kind: "print", mode: "doc", items: [] })).toBe(false);
    // The cart of the site and a stored order line: 50 and 300 files.
    const files = (n: number) => doc(Array.from({ length: n }, () => ({})));
    expect([isShopPrintQuote(files(SHOP_PRINT_MAX_FILES + 1), SHOP_PRINT_MAX_FILES), isShopPrintQuote(files(SHOP_PRINT_MAX_FILES + 1))]).toEqual([false, true]);
    expect([isShopPrintQuote(files(PRINT_LINE_MAX_FILES)), isShopPrintQuote(files(PRINT_LINE_MAX_FILES + 1))]).toEqual([true, false]);
    expect(isShopPrintQuote({ kind: "print", mode: "doc", items: [{ size: "10x15", finish: "glossy", copies: 1 }] })).toBe(false);
  });
});

describe("photo magnets", () => {
  const m = (size: string, copies = 1, finish: "glossy" | "matte" = "glossy") => ({ size, copies, finish, magnet: true as const });

  it("price of every size, the same for both finishes; 30×45 is not made", () => {
    const prices = { polaroid: 35, "9x13": 35, "10x15": 35, "13x18": 60, "15x21": 70, "18x24": 80, "20x25": 110, "20x30": 110, "21x30": 110, "25x30": 140, "25x38": 150, "30x40": 200, "30x42": 200 };
    for (const s of SHOP_PHOTO_SIZES) {
      const want: number | undefined = (prices as Record<string, number>)[s.id];
      expect(isMagnetSize(s.id), s.id).toBe(want != null);
      for (const finish of ["glossy", "matte"] as const) {
        expect(shopPrintPrice(photo([m(s.id, 1, finish)]))?.total ?? null, s.id).toBe(want ?? null);
        // No quantity discount.
        if (want) expect(shopPrintPrice(photo([m(s.id, 120, finish)]))!.total).toBe(want * 120);
      }
    }
  });

  it("a magnet and a paper photo of one size are separate price pools", () => {
    const p = shopPrintPrice(photo([{ copies: 10 }, m("10x15", 3), { copies: 1 }]))!;
    expect(p.itemTotals).toEqual([60, 105, 6]);
    expect(p.total).toBe(171);
    expect(p.quantity).toBe(14);
    // A paper tier is not reached with magnets.
    const table = { ...SHOP_PRINT_PRICE_TABLE, photo: { ...SHOP_PRINT_PRICE_TABLE.photo, "10x15": [{ minQty: 1, priceMdl: 6 }, { minQty: 100, priceMdl: 4 }] } };
    expect(shopPrintPrice(photo([{ copies: 10 }, m("10x15", 200)]), table)!.itemTotals).toEqual([60, 7000]);
  });

  it("validation: only `true`, only a magnet size; items without the field stay valid", () => {
    expect(isShopPrintQuote(photo([m("10x15")]))).toBe(true);
    expect(isShopPrintQuote(photo([{ size: "30x45" }]))).toBe(true);
    expect(isShopPrintQuote(photo([m("30x45")]))).toBe(false);
    for (const magnet of [false, 1, "true", null]) {
      expect(isShopPrintQuote({ kind: "print", mode: "photo", items: [{ size: "10x15", finish: "glossy", copies: 1, magnet }] })).toBe(false);
    }
  });

  it("texts: title, options, count, staff note", () => {
    const ro = shopT("ro");
    const ru = shopT("ru");
    const only = photo([m("10x15", 3, "matte")]);
    const mixed = photo([{ copies: 2 }, m("10x15", 3, "matte"), { copies: 1 }]);
    expect([photoLineKind(only), photoLineKind(mixed), photoLineKind(photo([{}])), photoLineKind(doc([{}]))]).toEqual(["magnet", "mixed", "photo", "photo"]);
    expect(printLineTitle(only, ro)).toBe("Magneți foto");
    expect(printLineTitle(mixed, ru)).toBe("Фото и фотомагниты");
    expect(printOptionsText(mixed, ro)).toBe("10×15 · Lucioasă × 3; Magnet · 10×15 · Mată × 3");
    expect(printQtyText(only, ru)).toBe("3 магнита");
    expect(printQtyText(mixed, ro)).toBe("3 fotografii, 3 magneți");
    expect(printStaffSummaryRu(only)).toBe("Фотомагниты: 3 шт. (10×15 мат ×3)");
    expect(printStaffSummaryRu(mixed)).toBe("Фотопечать: 3 фото (10×15 ×3) + Фотомагниты: 3 шт. (10×15 мат ×3)");
    expect(printStaffSummaryRu(photo([m("polaroid", 2, "matte")]))).toBe("Фотомагниты: 2 шт. (Polaroid 7,5×10 мат ×2)");
    expect(printStaffSummaryRu(mixed, { short: true })).toBe("Фотопечать: 3 фото + Фотомагниты: 3 шт.");
    expect(printLineImage(only)).toBe("/photo-magnet.svg");
    expect(printLineImage(mixed)).toBe("/photo-print.svg");
    const parsed = parseShopPrintLine({ kind: "print", quote: mixed }, ru)!;
    expect(parsed.title).toBe("Фото и фотомагниты");
    expect(parsed.rows[1]).toMatchObject({ text: "Магнит · 10×15 · Матовая × 3", magnet: true });
    expect(parsed.rows[0]).not.toHaveProperty("magnet");
  });

  it("the form: a size that is not made as a magnet changes visibly and comes back on paper", () => {
    expect(nearestMagnetSize("30x45")).toBe("30x42");
    expect(nearestMagnetSize("polaroid")).toBe("polaroid");
    const start = { photo: { size: "30x45", finish: "matte" as const, copies: 2 } };
    const on = patchPhotoChoice(start, { magnet: true });
    expect(on).toEqual({ photo: { size: "30x42", finish: "matte", copies: 2, magnet: true }, resizedFrom: "30x45", paperFinish: "matte" });
    // Other fields keep the message, a new size clears it.
    expect(patchPhotoChoice(on, { copies: 5 }).resizedFrom).toBe("30x45");
    expect(patchPhotoChoice(on, { size: "10x15" })).toEqual({ photo: { size: "10x15", finish: "matte", copies: 2, magnet: true }, paperFinish: "matte" });
    // «For all files» with 30×45 while this one is a magnet.
    expect(patchPhotoChoice({ photo: { ...start.photo, size: "10x15", magnet: true } }, { size: "30x45" }).resizedFrom).toBe("30x45");
    expect(patchPhotoChoice(on, { magnet: false })).toEqual(start);
  });

  it("starts a magnet matte and gives the paper finish back", () => {
    const paper = { photo: { size: "10x15", finish: "glossy" as const, copies: 1 } };
    const magnet = patchPhotoChoice(paper, { magnet: true });
    expect(magnet.photo.finish).toBe("matte");
    expect(patchPhotoChoice(patchPhotoChoice(magnet, { copies: 3 }), { magnet: false }).photo.finish).toBe("glossy");
    // A finish picked on the magnet stays, on it and back on paper.
    const glossy = patchPhotoChoice(magnet, { finish: "glossy" });
    expect(glossy.photo.finish).toBe("glossy");
    expect(patchPhotoChoice(glossy, { size: "13x18" }).photo.finish).toBe("glossy");
    expect(patchPhotoChoice(patchPhotoChoice(magnet, { finish: "matte" }), { magnet: false }).photo.finish).toBe("matte");
    // «Magnet» again on a glossy magnet changes nothing.
    expect(patchPhotoChoice(glossy, { magnet: true }).photo.finish).toBe("glossy");
  });

  it("never suggests a size that is not made as a magnet", () => {
    const px = { width: 6000, height: 4000 };
    for (const s of SHOP_PHOTO_SIZES) {
      const better = betterPhotoSize(px, s.id, true);
      if (better) expect(isMagnetSize(better)).toBe(true);
    }
  });
});

describe("photo quality at the chosen size", () => {
  it("dpi in either orientation; < 150 dpi warns", () => {
    // 1800×1200 px on 10×15 cm → 304 dpi.
    expect(photoDpi({ width: 1800, height: 1200 }, "10x15")).toBe(305);
    expect(photoLowRes({ width: 1800, height: 1200 }, "10x15")).toBe(false);
    expect(photoLowRes({ width: 1800, height: 1200 }, "30x45")).toBe(true);
    expect(photoLowRes(null, "10x15")).toBe(false);
    // Polaroid: the window 6.5×8 (portrait and square photos) or 9×5.5 (landscape).
    expect(photoDpi({ width: 768, height: 945 }, "polaroid")).toBe(300);
    expect(photoDpi({ width: 768, height: 768 }, "polaroid")).toBe(244);
    expect(photoDpi({ width: 1063, height: 650 }, "polaroid")).toBe(300);
  });

  it("polaroid: the card and its window add up with the margins; the photo chooses the card", () => {
    const size = SHOP_PHOTO_SIZES.find((s) => s.id === "polaroid")!;
    expect(photoSizeText(size)).toBe("Polaroid 7,5×10");
    for (const c of Object.values(SHOP_POLAROID)) {
      expect(c.window.widthCm + c.margin.left + c.margin.right).toBe(c.card.widthCm);
      expect(c.window.heightCm + c.margin.top + c.margin.bottom).toBe(c.card.heightCm);
    }
    expect(photoCard(size, { width: 3, height: 4 })).toBe(SHOP_POLAROID.portrait);
    expect(photoCard(size, { width: 4, height: 4 })).toBe(SHOP_POLAROID.portrait);
    expect(photoCard(size, null)).toBe(SHOP_POLAROID.portrait);
    expect(photoCard(size, { width: 4, height: 3 })).toBe(SHOP_POLAROID.landscape);
    expect(photoCard(SHOP_PHOTO_SIZES.find((s) => s.id === "10x15")!, { width: 4, height: 3 })).toBeNull();
  });
});

describe("polaroid: the customer's card and the photo kept whole", () => {
  const base = { photo: { size: "polaroid", finish: "matte" as const, copies: 2, magnet: true as const } };

  it("kept in the form while the size is a polaroid, gone with it", () => {
    const set = patchPhotoChoice(patchPhotoChoice(base, { card: "landscape" }), { whole: true });
    expect(set.photo).toEqual({ ...base.photo, card: "landscape", whole: true });
    expect(patchPhotoChoice(set, { copies: 3 }).photo).toMatchObject({ card: "landscape", whole: true, copies: 3 });
    expect(patchPhotoChoice(patchPhotoChoice(set, { card: null }), { whole: false }).photo).toEqual(base.photo);
    expect(patchPhotoChoice(set, { size: "10x15" }).photo).toEqual({ ...base.photo, size: "10x15" });
  });

  it("valid on a polaroid only, in the cart and at the checkout, and free", () => {
    const line = (size: string) => ({ kind: "print" as const, mode: "photo" as const, items: [{ size, finish: "matte" as const, copies: 2, card: "portrait" as const, whole: true as const }] });
    expect(isShopPrintQuote(line("polaroid"))).toBe(true);
    expect(isShopPrintQuote(line("10x15"))).toBe(false);
    expect(parsePublicQuoteLine(line("polaroid")).ok).toBe(true);
    expect(parsePublicQuoteLine(line("10x15")).ok).toBe(false);
    expect(shopPrintPrice(line("polaroid"))!.total).toBe(16);
    expect(printItemText("photo", line("polaroid").items[0]!, shopT("ru"))).toBe("Polaroid 7,5×10 · Матовая · Вертикально · Целиком, с белыми полями × 2");
  });

  it("quality and cut follow the choice", () => {
    const px = { width: 1063, height: 650 };
    expect(photoDpi(px, "polaroid", { card: "portrait" })).toBe(206);
    expect(photoDpi(px, "polaroid", { card: "portrait", whole: true })).toBe(415);
    expect(photoCrop(px, "polaroid", { card: "portrait" })!.pct).toBe(50);
    expect(photoCrop(px, "polaroid", { card: "portrait", whole: true })).toBeNull();
  });
});

describe("page counting and file kinds", () => {
  it("counts PDF pages; a broken PDF answers null (the customer types the count)", async () => {
    const d = await PDFDocument.create();
    for (let i = 0; i < 3; i++) d.addPage();
    expect(await countPdfPages(await d.save())).toBe(3);
    expect(await countPdfPages(new TextEncoder().encode("%PDF-1.7 broken"))).toBeNull();
    expect(await countPdfPages(new Uint8Array())).toBeNull();
  });

  it("an encrypted (password) PDF still gives its page count when the page tree is readable", async () => {
    const d = await PDFDocument.create();
    d.addPage();
    d.addPage();
    d.context.trailerInfo.Encrypt = d.context.obj({ Filter: "Standard", V: 1, R: 2 });
    expect(await countPdfPages(await d.save())).toBe(2);
  });

  it("documents take PDF, Word and images; photos take images only", () => {
    expect(printFileKind({ name: "a.pdf", type: "application/pdf" }, "doc")).toBe("pdf");
    expect(printFileKind({ name: "a.PDF" }, "doc")).toBe("pdf");
    expect(printFileKind({ name: "cv.docx" }, "doc")).toBe("word");
    expect(printFileKind({ name: "scan.jpg", type: "image/jpeg" }, "doc")).toBe("image");
    expect(printFileKind({ name: "a.zip" }, "doc")).toBeNull();
    expect(printFileKind({ name: "IMG_1.HEIC" }, "photo")).toBe("image");
    expect(printFileKind({ name: "a.pdf", type: "application/pdf" }, "photo")).toBeNull();
    expect(isBigPrintFile(201 * 1024 * 1024)).toBe(true);
    expect(isBigPrintFile(10 * 1024 * 1024)).toBe(false);
  });
});

describe("order files (as print.anvi.md stores them)", () => {
  const files = [
    { fileKey: "shop-orders/1-a.pdf", fileName: "a.pdf" },
    { fileKey: "shop-orders/1-b.pdf", fileName: "b.pdf" },
  ];

  it("documents: one File per item with copies, colour, A4/A3 and the page count", () => {
    const q = doc([{ pages: 12, copies: 2, sides: "two" }, { format: "A3", color: "color", pages: 1 }]);
    expect(shopPrintFiles(q, files)).toEqual([
      { fileName: "a.pdf", fileUrl: "shop-orders/1-a.pdf", copies: 2, color: "bw", paperType: "A4", pageCount: 12 },
      { fileName: "b.pdf", fileUrl: "shop-orders/1-b.pdf", copies: 1, color: "color", paperType: "A3", pageCount: 1 },
    ]);
  });

  it("photos: colour, paperType other:<w>x<h>", () => {
    const q = photo([{ copies: 4 }, { size: "21x30" }]);
    expect(shopPrintFiles(q, files).map((f) => [f.paperType, f.color, f.copies])).toEqual([
      ["other:10x15", "color", 4],
      ["other:21x30", "color", 1],
    ]);
    expect(printItemPaperType("photo", { size: "polaroid", finish: "matte", copies: 1 })).toBe("other:7.5x10");
  });

  it("files are required, one per item", () => {
    const q = doc([{}, {}]);
    expect(shopPrintFilesProblem(q, [])).toBe("required");
    expect(shopPrintFilesProblem(q, files.slice(0, 1))).toBe("count_mismatch");
    expect(shopPrintFilesProblem(q, files)).toBeNull();
  });

  it("the admin view lists every file with its options and price", () => {
    const t = shopT("ru");
    const q = doc([{ pages: 12, copies: 2, sides: "two" }, { format: "A3", color: "color", pages: 1 }]);
    const parsed = parseShopPrintLine(
      { kind: "print", quote: q, printItems: [{ fileName: "a.pdf", fileKey: "k1", total: 48 }, { fileName: "b.pdf", fileKey: "k2", total: 10 }] },
      t,
    );
    expect(parsed?.rows).toEqual([
      { fileName: "a.pdf", text: "A4 · Ч/б · Двусторонняя · 12 стр. × 2", total: 48, pagesByCustomer: false },
      { fileName: "b.pdf", text: "A3 · Цветная · Односторонняя · 1 стр. × 1", total: 10, pagesByCustomer: false },
    ]);
    expect(parseShopPrintLine({ kind: "mug", quote: {} }, t)).toBeNull();
    const ph = parseShopPrintLine({ kind: "print", quote: photo([{ finish: "matte", copies: 3 }]) }, t);
    expect(ph?.rows[0]).toEqual({ fileName: "#1", text: "10×15 · Матовая × 3", total: null, pagesByCustomer: false });
  });

  it("the Russian staff texts: grouped options, printed pages, one summary", () => {
    const t = shopT("ru");
    const q = doc([{ pages: 12, copies: 2 }, { pages: 3 }, { color: "color", sides: "two", pages: 4 }]);
    expect(printOptionsText(q, t)).toBe(
      "A4 · Ч/б · Односторонняя: 2 файла, 27 стр. к печати; A4 · Цветная · Двусторонняя: 1 файл, 4 стр. к печати",
    );
    expect(printQtyText(q, t)).toBe("31 стр. к печати");
    expect(printStaffSummaryRu(q)).toBe("Печать документов: 3 файла, 31 стр. (A4 ч/б ×27, A4 цвет 2-стор. ×4)");
    expect(printStaffSummaryRu(q, { short: true, customerPages: 1 })).toBe(
      "Печать документов: 3 файла, 31 стр. — стр. указаны клиентом (1 из 3)",
    );
    expect(printStaffSummaryRu(photo([{ copies: 3 }, { size: "30x45", finish: "matte", copies: 2 }]))).toBe(
      "Фотопечать: 5 фото (10×15 ×3, 30×45 мат ×2)",
    );
    expect(printQtyText(photo([{ copies: 2 }, { copies: 3 }]), t)).toBe("5 фото");
  });
});

describe("cart and languages", () => {
  const line = (quote: ShopPrintQuote, n = quote.items.length): CartLine => ({
    id: "l1",
    slug: "printare",
    title: "Printare documente",
    optionsText: "",
    image: null,
    quote,
    files: Array.from({ length: n }, (_, i) => ({ fileKey: `uploads/1762250000000-x-${i}.pdf`, fileName: `${i}.pdf`, pages: 3 })),
    addedAt: 1,
  });

  it("a stored print line survives the cart round trip; a malformed one is dropped", () => {
    const l = line(doc([{ pages: 3 }]));
    expect(parseCart(serializeCart([l]))).toEqual([{ ...l, lastTotal: null }]);
    const bad = { ...l, quote: { kind: "print", mode: "doc", items: [{ format: "A5", color: "bw", sides: "one", pages: 1, copies: 1 }] } };
    expect(parseCart(JSON.stringify({ v: 1, lines: [bad] }))).toEqual([]);
  });

  it("a stored cart keeps a magnet line and drops a magnet of a size that is not made", () => {
    const l = line(photo([{ copies: 2, magnet: true }]));
    expect(parseCart(serializeCart([l]))).toEqual([{ ...l, lastTotal: null }]);
    expect(parseCart(JSON.stringify({ v: 1, lines: [line(photo([{ size: "30x45", magnet: true }]))] }))).toEqual([]);
  });

  it("no quantity stepper; the quantity is the file count; a missing file is flagged", () => {
    const l = line(doc([{}, {}]));
    expect(canStepQuantity(l.quote)).toBe(false);
    expect(lineQuantity(l.quote)).toBe(2);
    expect(withQuantity(l.quote, 9)).toBe(l.quote);
    expect(lineMissingFile(l)).toBe(false);
    expect(lineMissingFile(line(doc([{}, {}]), 1))).toBe(true);
    expect(lineMissingFile(line(doc([{}]), 0))).toBe(true);
  });

  it("is named in every language without the catalog", () => {
    const names = SHOP_LANGS.map((lang) => describeQuoteLine(photo([{ copies: 2 }]), EMPTY_LINE_LABELS, shopT(lang)));
    expect(names.map((n) => n?.title)).toEqual(["Printare foto", "Фотопечать", "Photo printing"]);
    expect(names.map((n) => n?.optionsText)).toEqual(["10×15 · Lucioasă × 2", "10×15 · Глянцевая × 2", "10×15 · Glossy × 2"]);
    expect(describeQuoteLine(doc([{}]), EMPTY_LINE_LABELS, shopT("en"))?.slug).toBe("printare");
  });

  it("every print string exists in ro, ru and en and is translated", () => {
    const keys = SHOP_STRING_KEYS.filter((k) => k.startsWith("print"));
    expect(keys.length).toBeGreaterThan(30);
    for (const lang of SHOP_LANGS) {
      const t = shopT(lang);
      for (const k of keys) expect(t(k)).not.toBe(k);
    }
    const ro = shopT("ro");
    const ru = shopT("ru");
    for (const k of keys) expect(ru(k)).not.toBe(ro(k));
  });
});

describe("«Repetă comanda» of a print line", () => {
  const q = photo([{ copies: 2, magnet: true }, { size: "13x18" }, { size: "21x30" }]);
  const items = [
    { fileName: "a.jpg", fileKey: "shop-orders/1-a.jpg", total: 12 },
    { fileName: "b.jpg", fileKey: "shop-orders/1-b.jpg", total: 10 },
    { fileName: "c.jpg", fileKey: "shop-orders/1-c.jpg", total: 30 },
  ];
  const row = (k: string, name: string, metaStatus: string | null = null) => ({ fileUrl: k, fileName: name, paperType: null, sizeBytes: 10, metaStatus });

  it("keeps the files in item order whatever the row order", () => {
    const r = repeatPrintLine(q as Extract<typeof q, { mode: "photo" }>, items, [
      row("shop-orders/1-c.jpg", "c.jpg"),
      row("shop-orders/1-a.jpg", "a.jpg"),
      row("shop-orders/1-b.jpg", "b.jpg"),
    ])!;
    expect(r.files.map((f) => f.fileName)).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
    expect(r.quote).toEqual(q);
    expect(r.missingFiles).toEqual([]);
  });

  it("drops an item whose file is gone and names it; null when none is left", () => {
    const r = repeatPrintLine(q as Extract<typeof q, { mode: "photo" }>, items, [
      row("shop-orders/1-a.jpg", "a.jpg"),
      row("shop-orders/1-b.jpg", "b.jpg", "missing"),
      row("shop-orders/1-c.jpg", "c.jpg"),
    ])!;
    expect(r.quote.items.map((i) => (i as { size: string }).size)).toEqual(["10x15", "21x30"]);
    expect(r.missingFiles).toEqual(["b.jpg"]);
    expect(repeatPrintLine(q as Extract<typeof q, { mode: "photo" }>, items, [])).toBeNull();
  });
});
