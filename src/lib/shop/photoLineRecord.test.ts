import { describe, expect, it } from "vitest";
import { existingAdminOrderFilePatchSchema, fileSchema, wizardFileSchema } from "@/lib/validations";
import { getDictionary } from "@/lib/i18n";
import { lineInWords } from "@/lib/orderHistoryChanges";
import { lineSpecKey } from "@/lib/orderLines/lineSpecKey";
import { paperLineLabelRu } from "@/lib/workshopBoard/paperLineLabel";
import { toCabinetOrderLineView } from "@/lib/cabinetOrderLineView";
import { toDealerEditLine } from "@/lib/dealerOrderEditView";
import { isShopPrintQuote } from "@/lib/storefront/printPrices";
import {
  hasPhotoMagnets,
  isMagnetLine,
  magnetLineTotalMdl,
  photoMagnetsOfFiles,
  photoRecordAfterEdit,
  type PhotoRecordFile,
} from "./photoLineRecord";

const M = (size: string, finish: "glossy" | "matte" = "matte") => ({ size, finish });
const file = (name: string, paperType: string, copies: number, photoMagnet?: PhotoRecordFile["photoMagnet"]): PhotoRecordFile => ({
  fileName: name,
  fileUrl: `uploads/${name}`,
  paperType,
  copies,
  ...(photoMagnet !== undefined ? { photoMagnet } : {}),
});
type Rec = { title: string; optionsText: string; total: number; quantity: number; unitPrice: number; note?: string; quote: { items: Record<string, unknown>[] }; printItems: { fileName: string; fileKey: string; total: number }[] };
const run = (p: Partial<Parameters<typeof photoRecordAfterEdit>[0]> & { files: PhotoRecordFile[] }) =>
  photoRecordAfterEdit({ stored: null, isPaper: true, site: false, ...p }) as Rec | null | undefined;

const studio = run({ files: [file("a.jpg", "other:10x15", 3, M("10x15"))] })!;
/** A site line: two photos on paper and a magnet, sold at 47 lei. */
const site = {
  kind: "print",
  title: "Fotografii și magneți foto",
  note: "Comentariu",
  quantity: 3,
  unitPrice: 15.67,
  total: 47,
  quote: { kind: "print", mode: "photo", items: [{ size: "10x15", finish: "matte", copies: 1 }, { size: "10x15", finish: "glossy", copies: 1 }, { size: "10x15", finish: "matte", copies: 1, magnet: true }] },
  printItems: ["p1.jpg", "p2.jpg", "m.jpg"].map((n) => ({ fileName: n, fileKey: `uploads/${n}`, total: n === "m.jpg" ? 35 : 6 })),
};
const siteFiles = [file("p1.jpg", "other:10x15", 1), file("p2.jpg", "other:10x15", 1), file("m.jpg", "other:10x15", 1)];

describe("photoRecordAfterEdit: studio and dealer lines", () => {
  it("a new magnet line gets a full record at the list price", () => {
    expect(isShopPrintQuote(studio.quote)).toBe(true);
    expect(studio).toMatchObject({ kind: "print", title: "Magneți foto", quantity: 3, unitPrice: 35, total: 105 });
    expect(studio.printItems).toEqual([{ fileName: "a.jpg", fileKey: "uploads/a.jpg", total: 105 }]);
  });
  it("polaroid: the card and the whole photo are stored, read back and dropped with the size", () => {
    const look = { card: "landscape" as const, whole: true as const };
    const f = file("p.jpg", "other:7.5x10", 2, { ...M("polaroid"), ...look });
    const rec = run({ files: [f] })!;
    expect(rec.quote.items).toEqual([{ size: "polaroid", finish: "matte", copies: 2, magnet: true, ...look }]);
    expect(photoMagnetsOfFiles(rec, [f])).toEqual([{ size: "polaroid", finish: "matte", ...look }]);
    expect(wizardFileSchema.parse({ fileName: "p.jpg", fileUrl: "uploads/p.jpg", copies: 2, color: "color", photoMagnet: { ...M("polaroid"), ...look } }).photoMagnet).toEqual({ ...M("polaroid"), ...look });
    expect(run({ stored: rec, files: [file("p.jpg", "other:10x15", 2)] })!.quote.items).toEqual([{ size: "10x15", finish: "matte", copies: 2, magnet: true }]);
    // A site order: the look changes, the price stays as sold.
    const sold = { ...rec, total: 60, printItems: [{ fileName: "p.jpg", fileKey: "uploads/p.jpg", total: 60 }] };
    const next = run({ stored: sold, site: true, files: [file("p.jpg", "other:7.5x10", 2, M("polaroid"))] })!;
    expect(next.quote.items).toEqual([{ size: "polaroid", finish: "matte", copies: 2, magnet: true }]);
    expect(next.total).toBe(60);
  });
  it("paper lines never get or lose a record", () => {
    expect(run({ files: [file("a.pdf", "A4", 2)] })).toBeUndefined();
    expect(run({ files: [file("a.jpg", "other:10x15", 2, null)] })).toBeUndefined();
    expect(run({ stored: { kind: "sheetShop", quote: {} }, files: [file("a.pdf", "A4", 2)] })).toBeUndefined();
    expect(run({ stored: null, isPaper: false, files: [file("a.pdf", "dtf", 2)] })).toBeUndefined();
  });
  it("copies, size and finish follow the edit; nothing said keeps the magnet at the size of the row", () => {
    const next = run({ stored: studio, files: [file("a.jpg", "other:13x18", 5, M("13x18", "glossy"))] })!;
    expect(next.quote.items).toEqual([{ size: "13x18", finish: "glossy", copies: 5, magnet: true }]);
    expect(next.total).toBe(300);
    expect(run({ stored: studio, files: [file("a.jpg", "other:15x21", 2)] })!.quote.items).toEqual([{ size: "15x21", finish: "matte", copies: 2, magnet: true }]);
  });
  it("back on paper, a size that is no magnet, another product, no files: the record is cleared", () => {
    expect(run({ stored: studio, files: [file("a.jpg", "A4", 3, null)] })).toBeNull();
    expect(run({ stored: studio, files: [file("a.jpg", "other:10x15", 3, null)] })).toBeNull();
    expect(run({ stored: studio, files: [file("a.jpg", "A4", 3)] })).toBeNull();
    expect(run({ stored: studio, isPaper: false, files: [file("a.jpg", "other:10x15", 3, M("10x15"))] })).toBeNull();
    expect(run({ stored: studio, files: [] })).toBeNull();
  });
  it("a staff price per piece is the price of the record", () => {
    expect(run({ files: [file("a.jpg", "other:10x15", 4, M("10x15"))], manualUnitPriceMdl: 27.5 })).toMatchObject({ unitPrice: 27.5, total: 110 });
  });
});

describe("photoRecordAfterEdit: lines of the site", () => {
  it("nothing changed: the price it was sold at and every other field stay", () => {
    expect(run({ stored: site, site: true, files: siteFiles })).toEqual(site);
  });
  it("a file replaced under the same options only renames the item", () => {
    const next = run({ stored: { ...site, printItems: site.printItems.map((r) => (r.fileName === "m.jpg" ? { ...r, fileKey: "uploads/new.jpg" } : r)) }, site: true, files: [...siteFiles.slice(0, 2), file("new.jpg", "other:10x15", 1)] })!;
    expect(next.total).toBe(47);
    expect(next.printItems[2]).toEqual({ fileName: "new.jpg", fileKey: "uploads/new.jpg", total: 35 });
  });
  it("copies and a removed file: photos keep their finish, texts and list price follow", () => {
    const next = run({ stored: site, site: true, files: [siteFiles[1]!, { ...siteFiles[2]!, copies: 4 }] })!;
    expect(next.quote.items).toEqual([
      { size: "10x15", finish: "glossy", copies: 1 },
      { size: "10x15", finish: "matte", copies: 4, magnet: true },
    ]);
    expect(next).toMatchObject({ note: "Comentariu", quantity: 5, total: 146, optionsText: "10×15 · Lucioasă × 1; Magnet · 10×15 · Mată × 4" });
  });
  it("the magnet removed: the photos stay a photo line; all of it another product: cleared", () => {
    expect(run({ stored: site, site: true, files: siteFiles.slice(0, 2) })).toMatchObject({ title: "Printare foto", total: 12 });
    expect(run({ stored: site, site: true, isPaper: false, files: siteFiles })).toBeNull();
  });
  it("photo lines without magnets are never touched", () => {
    const photos = { ...site, quote: { ...site.quote, items: site.quote.items.slice(0, 2) }, printItems: site.printItems.slice(0, 2) };
    expect(run({ stored: photos, site: true, files: [{ ...siteFiles[0]!, copies: 9 }] })).toBeUndefined();
  });
  it("a paper file the staff added to the line is not in the record", () => {
    expect(run({ stored: site, site: true, files: [...siteFiles, file("extra.pdf", "A4", 1, null)] })!.quote.items).toHaveLength(3);
  });
});

describe("reading magnets of stored files", () => {
  it("by key, whatever the order of the rows", () => {
    expect(photoMagnetsOfFiles(site, [siteFiles[2]!, siteFiles[0]!])).toEqual([M("10x15"), null]);
    expect([hasPhotoMagnets(site), isMagnetLine(site), isMagnetLine(studio), hasPhotoMagnets({ kind: "studio" })]).toEqual([true, false, true, false]);
  });
  it("price only when every file is a magnet", () => {
    expect(magnetLineTotalMdl([{ copies: 2, photoMagnet: M("30x42") }])).toBe(400);
    expect(magnetLineTotalMdl([{ copies: 2, photoMagnet: M("30x42") }, { copies: 1 }])).toBeNull();
    expect(magnetLineTotalMdl([])).toBeNull();
  });
});

describe("wizard file schema", () => {
  const f = { fileName: "a.jpg", fileUrl: "uploads/a.jpg", copies: 1, color: "bw" as const, paperType: "A4" };
  it("the magnet decides the paper size and the colour", () => {
    expect(wizardFileSchema.parse({ ...f, photoMagnet: M("13x18") })).toMatchObject({ paperType: "other:13x18", color: "color" });
    expect(existingAdminOrderFilePatchSchema.parse({ fileId: "11111111-1111-4111-8111-111111111111", photoMagnet: M("polaroid") })).toMatchObject({ paperType: "other:7.5x10", color: "color" });
    expect(wizardFileSchema.parse(f)).toEqual(f);
  });
  it("only magnet sizes and known finishes; the public upload drops the field", () => {
    expect(wizardFileSchema.safeParse({ ...f, photoMagnet: M("30x45") }).success).toBe(false);
    expect(wizardFileSchema.safeParse({ ...f, photoMagnet: { size: "10x15", finish: "satin" } }).success).toBe(false);
    expect(fileSchema.parse({ ...f, photoMagnet: M("10x15") })).toEqual(f);
  });
});

describe("where a magnet line shows", () => {
  it("the history calls the line a photo magnet in every language", () => {
    const line = { name: "Фотомагниты · 10×15 см · мат", type: "paper_print" };
    expect(lineInWords(line, getDictionary("ru"))).toBe("Фотомагнит, 10×15 см · мат");
    expect(lineInWords(line, getDictionary("ro"))).toMatch(/^Magnet foto, 10×15 cm · /);
    expect(lineInWords(line, getDictionary("en"))).toMatch(/^Photo magnet, 10×15 cm · /);
    expect(lineInWords({ name: "A4", type: "paper_print" }, getDictionary("ru"))).toBe("Печать на бумаге, A4");
  });
  it("board and history name size and finish", () => {
    expect(paperLineLabelRu("other:10x15", studio)).toBe("Фотомагниты · 10×15 см · мат");
    expect(paperLineLabelRu("A4", null)).toBe("A4");
  });
  it("a studio price for paper does not survive on a magnet, paper keys stay as they were", () => {
    const key = (photoMagnet?: PhotoRecordFile["photoMagnet"]) =>
      lineSpecKey({ productType: "paper_print", files: [{ paperType: "other:10x15", color: "color", pageCount: null, photoMagnet }] }).spec;
    expect(key()).toBe("paper:other:10x15|color|1");
    expect(key(null)).toBe(key());
    expect(new Set([key(), key(M("10x15")), key(M("10x15", "glossy"))]).size).toBe(3);
  });
  it("the cabinet gets size, finish and count only, never prices, keys or the record", () => {
    const empty = { mugProductSnapshot: null, notebookProductSnapshot: null, penProductSnapshot: null, largeFormatLineData: null, businessCardLineData: null, dtfLineData: null, uvLineData: null, sublimationLineData: null };
    const view = toCabinetOrderLineView({ id: "l", productType: "paper_print", ...empty, shopLineData: studio }, { orderPriced: true });
    expect(view.photoItems).toEqual([{ size: "10x15", finish: "matte", copies: 3, magnet: true }]);
    const edit = toDealerEditLine({
      id: "l", sortOrder: 0, productType: "paper_print", stockVariantId: null, largeFormatMaterialId: null, sheetPaperId: null,
      mugLayoutData: null, notebookLayoutData: null, penLayoutData: null, ...empty, shopLineData: studio,
      files: [{ id: "f", fileName: "a.jpg", fileUrl: "uploads/a.jpg", copies: 3, color: "color", paperType: "other:10x15", pageCount: null }],
    });
    expect(edit.files[0]!.photoMagnet).toEqual(M("10x15"));
    for (const json of [JSON.stringify(view), JSON.stringify(edit)]) expect(json).not.toMatch(/uploads\/|shopLineData|printItems|"total"|unitPrice/);
  });
});
