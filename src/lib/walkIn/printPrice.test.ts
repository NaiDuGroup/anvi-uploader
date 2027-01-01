import { describe, expect, it } from "vitest";
import { MAX_ORDER_LINES } from "@/lib/adminOrderCreateHelpers";
import { defaultLinePlace } from "@/lib/photoLab/linePlace";
import { planLabLine } from "@/lib/photoLab/labFiles";
import { isWalkInPrintRecord, photoRecordAfterEdit } from "@/lib/shop/photoLineRecord";
import { createOrderSchema } from "@/lib/validations";
import { paperLineLabelRu } from "@/lib/workshopBoard/paperLineLabel";
import { walkInCropDecision, walkInExact } from "./photoCropFiles";
import { DEFAULT_PRINT_SETTINGS, kindOf, patchPhoto, resolveFile, typedPhotoSize, type FormFile, type PrintSettings } from "./printForm";
import { listedPhotoSize, normalizeWalkInFile, WALK_IN_MAX_FILES, walkInPrice, type WalkInPrintChoice, type WalkInPrintFile } from "./printPrice";
import { walkInOrderPrice } from "./printRecord";

const photo = (size: string | null, more: Partial<Extract<WalkInPrintChoice, { kind: "photo" }>> = {}): WalkInPrintChoice => ({ kind: "photo", size, finish: "glossy", ...more });
const doc = (sides: "one" | "two" = "one"): WalkInPrintChoice => ({ kind: "doc", sides });
const file = (fileName: string, print: WalkInPrintChoice | undefined, more: Partial<WalkInPrintFile> = {}) => ({ fileName, fileUrl: `uploads/1700000000000-abcdefgh-${fileName}`, copies: 1, color: "color" as const, paperType: "A4", print, ...more });
const priceOf = (f: WalkInPrintFile) => walkInPrice([f]).total;

describe("price of a file", () => {
  it("an A4 picture costs what it was chosen as", () => {
    expect(priceOf(file("a.jpg", photo("21x30")))).toBe(30);
    expect(priceOf(file("a.jpg", doc()))).toBe(5);
    expect(priceOf(file("a.jpg", doc(), { color: "bw" }))).toBe(2);
    expect(priceOf(file("a.jpg", undefined))).toBeNull();
  });
  it("photos by size, magnets, polaroids, copies", () => {
    expect(priceOf(file("a.jpg", photo("10x15"), { copies: 7 }))).toBe(42);
    expect(priceOf(file("a.HEIC", photo("polaroid")))).toBe(8);
    expect(priceOf(file("a.jpg", photo("10x15", { magnet: true }), { copies: 2 }))).toBe(70);
  });
  it("documents by pages, sides and copies; an odd last page is one-sided", () => {
    const pdf = (sides: "one" | "two", more = {}) => priceOf(file("a.pdf", doc(sides), { color: "bw", pageCount: 5, ...more }));
    expect(pdf("one")).toBe(10);
    expect(pdf("two")).toBe(10);
    expect(pdf("two", { pageCount: 4, color: "color", paperType: "A3", copies: 2 })).toBe(80);
  });
  it("the list has no price: other sizes, links, Word, pages not counted, a PDF the server cannot read, too many copies", () => {
    for (const paperType of ["A5", "A6", "A2", "A0", "other", "other:21x29.7", "other:10x15"]) expect(priceOf(file("a.jpg", doc(), { paperType }))).toBeNull();
    expect(priceOf(file("https://x.md/a.jpg", doc(), { link: true }))).toBeNull();
    expect(priceOf(file("https://x.md/a.jpg", photo("10x15"), { link: true }))).toBeNull();
    expect(priceOf(file("a.docx", doc(), { pageCount: 3 }))).toBeNull();
    expect(priceOf(file("a.pdf", doc()))).toBeNull();
    expect(priceOf(file("a.pdf", doc(), { pageCount: 1, bytes: 200 * 1024 * 1024 }))).toBeNull();
    expect(priceOf(file("a.pdf", photo("10x15"), { pageCount: 1 }))).toBeNull();
    expect(priceOf(file("a.jpg", photo("10x15"), { copies: 1001 }))).toBeNull();
    expect(priceOf(file("a.jpg", photo("10x15"), { copies: 1.5 }))).toBeNull();
    expect(priceOf(file("a.jpg", photo(null), { paperType: "other:50x70" }))).toBeNull();
  });
  it("a typed size of the list is that size, whichever way round", () => {
    expect([listedPhotoSize("other:15x10"), listedPhotoSize("other:7,5x10"), listedPhotoSize("A4")]).toEqual(["10x15", null, null]);
    expect(normalizeWalkInFile(file("a.jpg", photo(null), { paperType: "other:15x10", color: "bw" }))).toMatchObject({ paperType: "other:10x15", color: "color", print: { size: "10x15" } });
  });
  it("one file without a price: the order has none, the others are added up", () => {
    const p = walkInPrice([file("a.jpg", photo("10x15"), { copies: 3 }), file("b.docx", doc()), file("c.pdf", doc(), { pageCount: 2, color: "bw" })]);
    expect(p).toEqual({ items: [18, null, 4], subtotal: 22, unpriced: 1, total: null });
    expect(walkInPrice([]).total).toBeNull();
  });
  it("as many files as an order has positions", () => expect(WALK_IN_MAX_FILES).toBe(MAX_ORDER_LINES));
});

describe("the form", () => {
  const jpg: FormFile = { file: { name: "a.jpg", type: "image/jpeg" } };
  const pdf: FormFile = { file: { name: "a.pdf", type: "application/pdf" }, pageCount: 3 };
  const link: FormFile = { file: { name: "https://x.md" }, linkUrl: "https://x.md" };
  const shared = (more: Partial<PrintSettings> = {}): PrintSettings => ({ ...DEFAULT_PRINT_SETTINGS, ...more });
  it("starts pictures as 10×15 photos, the rest as A4 documents", () => {
    expect([jpg, pdf, link].map((f) => kindOf(f, shared(), "same"))).toEqual(["photo", "doc", "doc"]);
    expect(resolveFile(jpg, shared(), "same")).toMatchObject({ paperType: "other:10x15", color: "color", print: { kind: "photo", size: "10x15", finish: "glossy" } });
    expect(resolveFile(pdf, shared(), "same")).toMatchObject({ paperType: "A4", color: "bw", pageCount: 3, print: { kind: "doc", sides: "one" } });
  });
  it("a PDF is never a photo; a file's own choice holds only among different settings", () => {
    const s = shared({ kind: "photo" });
    expect([jpg, pdf, link].map((f) => kindOf(f, s, "same"))).toEqual(["photo", "doc", "photo"]);
    const own = { ...jpg, own: shared({ kind: "doc" }) };
    expect([kindOf(own, s, "same"), kindOf(own, s, "perFile"), kindOf(own, shared(), "same")]).toEqual(["photo", "doc", "doc"]);
  });
  it("a typed photo size leaves the magnet and the polaroid; a listed one leaves the typed", () => {
    const polaroid = patchPhoto(shared().photo, { size: "polaroid", magnet: true });
    const typed = typedPhotoSize(polaroid, { width: "50", height: "70" });
    expect(resolveFile(jpg, shared({ photo: typed }), "same")).toMatchObject({ paperType: "other:50x70", polaroid: false, print: { kind: "photo", size: null } });
    expect(typed.choice.photo.magnet).toBeUndefined();
    expect(patchPhoto(typed, { size: "13x18" }).custom).toBeNull();
  });
  it("a polaroid is not framed here", () => {
    const px = { width: 3000, height: 1000 };
    const f = resolveFile(jpg, shared({ photo: patchPhoto(shared().photo, { size: "polaroid" }) }), "same");
    expect(f).toMatchObject({ polaroid: true, paperType: "other:7.5x10" });
    expect([walkInCropDecision({ ...f, px }), walkInExact({ ...f, px })]).toEqual([null, false]);
    expect(walkInCropDecision({ ...f, polaroid: false, px })).not.toBeNull();
  });
});

describe("the order", () => {
  it("a photo goes to the lab with its finish; a document stays in the workshop and says it is duplex", () => {
    const { lines, total, note } = walkInOrderPrice([file("a.jpg", photo("10x15", { finish: "matte" }), { copies: 3 }), file("b.pdf", doc("two"), { pageCount: 4, color: "bw" })]);
    expect([total, note]).toEqual([26, null]);
    expect(lines.map((l) => l.unitPriceMdl)).toEqual([6, 8]);
    const place = (i: number) => defaultLinePlace({ productType: "paper_print", shopLineData: lines[i]!.record, files: [lines[i]!.file] });
    expect([place(0), place(1)]).toEqual(["lab", "workshop"]);
    const f = lines[0]!.file;
    const plan = planLabLine({ shopLineData: lines[0]!.record, labFinish: null, files: [{ id: "1", fileUrl: f.fileUrl, fileName: f.fileName, copies: 3, paperType: f.paperType ?? null }] });
    expect(plan.files[0]!.folder).toBe("10x15 mat");
    expect(paperLineLabelRu("A4", lines[1]!.record)).toBe("A4 · двусторонняя");
  });
  it("what has no price leaves no record, and its choice goes to the note", () => {
    const { lines, total, note } = walkInOrderPrice([file("b.docx", doc("two")), file("c.docx", doc()), file("https://x.md/p", photo("10x15", { finish: "matte" }), { link: true })]);
    expect([total, lines.every((l) => l.record === null)]).toEqual([null, true]);
    expect(note).toBe("Двусторонняя печать: b.docx\nФото · 10×15 · матовая: https://x.md/p");
  });
  it("the record follows a staff edit at the staff's price, and goes when the list has no such print", () => {
    const { lines } = walkInOrderPrice([file("a.jpg", photo("10x15", { finish: "matte" })), file("b.pdf", doc("two"), { pageCount: 4, color: "bw" })]);
    const after = (i: number, patch: object, unit: number | null) =>
      photoRecordAfterEdit({ stored: lines[i]!.record, isPaper: true, files: [{ ...lines[i]!.file, ...patch }], site: false, manualUnitPriceMdl: unit });
    expect(after(0, { copies: 5, paperType: "other:13x18" }, 9)).toMatchObject({ total: 45, walkIn: true, quote: { items: [{ size: "13x18", finish: "matte", copies: 5 }] } });
    expect(after(1, { copies: 2, color: "color" }, null)).toMatchObject({ total: 40, walkIn: true, quote: { items: [{ sides: "two", color: "color", copies: 2, pages: 4 }] } });
    expect([after(0, { paperType: "A4" }, 6), after(1, { paperType: "A5" }, 6)]).toEqual([null, null]);
    expect(isWalkInPrintRecord(lines[0]!.record)).toBe(true);
  });
});

describe("the body", () => {
  const parse = (print: unknown) => createOrderSchema.safeParse({ phone: "+37369000000", files: [{ fileName: "a.jpg", fileUrl: "uploads/a.jpg", copies: 1, color: "color", ...(print === undefined ? {} : { print }) }] }).success;
  it("takes a choice, none (an old page), and nothing that is not on the list", () => {
    expect([undefined, photo("10x15"), photo(null), photo("10x15", { magnet: true }), doc("two")].map(parse)).toEqual([true, true, true, true, true]);
    expect([photo("1x1"), photo("30x45", { magnet: true }), photo(null, { magnet: true }), { kind: "doc" }, { kind: "x" }].map(parse)).toEqual([false, false, false, false, false]);
  });
});
