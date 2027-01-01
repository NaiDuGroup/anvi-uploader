import { describe, expect, it } from "vitest";
import { MAX_ORDER_LINES } from "@/lib/adminOrderCreateHelpers";
import { defaultLinePlace } from "@/lib/photoLab/linePlace";
import { planLabLine } from "@/lib/photoLab/labFiles";
import { isWalkInPrintRecord, photoRecordAfterEdit } from "@/lib/shop/photoLineRecord";
import { createOrderSchema } from "@/lib/validations";
import { paperLineLabelRu } from "@/lib/workshopBoard/paperLineLabel";
import { walkInCropDecision, walkInExact } from "./photoCropFiles";
import { canBePhoto, DEFAULT_PRINT_SETTINGS, isMisplacedPicture, isPicture, kindOf, patchPhoto, resolveFile, toPhotos, typedPhotoSize, uploadName, type FormFile, type PrintSettings } from "./printForm";
import { listedPhotoSize, normalizeWalkInFile, WALK_IN_MAX_FILES, WALK_IN_MAX_LINES, walkInFileKind, walkInLines, walkInPrice, type WalkInPrintChoice, type WalkInPrintFile } from "./printPrice";
import { lostChoiceNote, notesWith, walkInOrderPrice } from "./printRecord";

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
  it("a TIFF document costs its pages; as a photo only one page has a price", () => {
    const tif = (print: WalkInPrintChoice, pageCount?: number, more = {}) => priceOf(file("a.TIF", print, { pageCount, ...more }));
    expect([tif(doc(), 3), tif(doc("two"), 4), tif(doc()), tif(photo("10x15"), 1), tif(photo("10x15"), 3), tif(photo("10x15"))]).toEqual([15, 20, null, 6, null, null]);
    expect(tif(doc(), 1, { bytes: 200 * 1024 * 1024 })).toBeNull();
  });
  it("the stored key says what the file is, not the name next to it", () => {
    const f = file("scan.jpg", doc(), { storedName: "scan.pdf", color: "bw" });
    expect([walkInFileKind(f), priceOf(f), priceOf({ ...f, pageCount: 100 }), priceOf({ ...f, print: photo("10x15"), paperType: "other:10x15" })]).toEqual(["pdf", null, 200, null]);
    expect(walkInFileKind({ fileName: "a.jpg", storedName: "a" })).toBe("other");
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
  it("three hundred files, in as many positions as an order has", () => expect([WALK_IN_MAX_FILES, WALK_IN_MAX_LINES]).toEqual([300, MAX_ORDER_LINES]));
  it("photos of one size, finish and look share a position; documents and files without a price have their own", () => {
    const files = [
      file("a.jpg", photo("10x15")),
      file("d.pdf", doc(), { pageCount: 1 }),
      file("b.jpg", photo("10x15"), { copies: 5 }),
      file("c.jpg", photo("10x15", { finish: "matte" })),
      file("m.jpg", photo("10x15", { magnet: true })),
      file("d2.pdf", doc(), { pageCount: 1 }),
      file("p.jpg", photo("polaroid")),
      file("q.jpg", photo("polaroid", { whole: true })),
      file("x.jpg", photo(null), { paperType: "other:50x70" }),
      file("y.jpg", photo(null), { paperType: "other:50x70" }),
      file("e.jpg", photo(null), { paperType: "other:15x10" }),
    ];
    expect(walkInLines(files)).toEqual([[0, 2, 10], [1], [3], [4], [5], [6], [7], [8], [9]]);
  });
});

describe("the form", () => {
  const jpg: FormFile = { section: "photo", file: { name: "a.jpg", type: "image/jpeg" } };
  const pdf: FormFile = { section: "doc", file: { name: "a.pdf", type: "application/pdf" }, pageCount: 3 };
  const link: FormFile = { section: "doc", file: { name: "https://x.md" }, linkUrl: "https://x.md" };
  const shared = (more: Partial<PrintSettings> = {}): PrintSettings => ({ ...DEFAULT_PRINT_SETTINGS, ...more });
  it("«Фотопечать» starts as 10×15 photos, «Печать документов» as A4", () => {
    expect([jpg, pdf, link].map((f) => kindOf(f))).toEqual(["photo", "doc", "doc"]);
    expect(resolveFile(jpg, shared(), "same")).toMatchObject({ paperType: "other:10x15", color: "color", print: { kind: "photo", size: "10x15", finish: "glossy" } });
    expect(resolveFile(pdf, shared(), "same")).toMatchObject({ paperType: "A4", color: "bw", pageCount: 3, print: { kind: "doc", sides: "one" } });
  });
  it("the part of the page decides; a PDF is never a photo", () => {
    expect([{ ...jpg, section: "doc" as const }, { ...pdf, section: "photo" as const }, { ...link, section: "photo" as const }].map(kindOf)).toEqual(["doc", "doc", "photo"]);
  });
  it("a typed photo size leaves the polaroid; a listed one leaves the typed", () => {
    const polaroid = patchPhoto(shared().photo, { size: "polaroid" });
    const typed = typedPhotoSize(polaroid, { width: "50", height: "70" });
    expect(resolveFile(jpg, shared({ photo: typed }), "same")).toMatchObject({ paperType: "other:50x70", polaroid: false, print: { kind: "photo", size: null } });
    expect(patchPhoto(typed, { size: "13x18" }).custom).toBeNull();
  });
  it("a picture without a known extension is sent under one the server knows", () => {
    const named = (name: string, type?: string) => uploadName({ name, type });
    expect([named("foto.jfif", "image/jpeg"), named("foto.JFIF"), named("1000012345", "image/jpeg"), named("IMG.1", "image/heic"), named("1000012346", "application/pdf")]).toEqual(["foto.jpg", "foto.jpg", "1000012345.jpg", "IMG.1.heic", "1000012346.pdf"]);
    expect([named("a.PNG", "image/png"), named("a.pdf", "image/jpeg"), named("a.docx"), named("a.jp2", "image/jp2"), named("a.svg", "image/svg+xml")]).toEqual(["a.PNG", "a.pdf", "a.docx", "a.jp2", "a.svg"]);
    // A picture of a kind the server does not know: a photo, never framed here, without a price on both sides.
    const jp2: FormFile = { section: "photo", file: { name: "a.jp2", type: "image/jp2" } };
    expect([isPicture("a.jp2"), isPicture("a.tif"), canBePhoto(jp2), priceOf(resolveFile(jp2, shared(), "same"))]).toEqual([false, true, true, null]);
    expect(priceOf(resolveFile({ section: "photo", file: { name: named("foto.jfif", "image/jpeg"), type: "image/jpeg" } }, shared(), "same"))).toBe(6);
  });
  it("pictures among the documents become photos in as many copies; scans and documents stay", () => {
    const stray: FormFile = { ...jpg, section: "doc" };
    const tif: FormFile = { section: "doc", file: { name: "scan.tif", type: "image/tiff" } };
    expect([stray, tif, pdf, link, jpg].map(isMisplacedPicture)).toEqual([true, false, false, false, false]);
    const own = { ...stray, own: shared({ docCopies: 7 }) };
    const moved = toPhotos([stray, own, tif, pdf], shared({ docCopies: 4 }));
    expect(moved.files.map(kindOf)).toEqual(["photo", "photo", "doc", "doc"]);
    expect([moved.shared.photoCopies, moved.files[1]!.own!.photoCopies]).toEqual([4, 7]);
    // Photos are there already: their copies stay.
    expect(toPhotos([stray, jpg], shared({ docCopies: 4, photoCopies: 2 })).shared.photoCopies).toBe(2);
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
    const place = (i: number) => defaultLinePlace({ productType: "paper_print", shopLineData: lines[i]!.record, files: [lines[i]!.files[0]!] });
    expect([place(0), place(1)]).toEqual(["lab", "workshop"]);
    const f = lines[0]!.files[0]!;
    const plan = planLabLine({ shopLineData: lines[0]!.record, labFinish: null, files: [{ id: "1", fileUrl: f.fileUrl, fileName: f.fileName, copies: 3, paperType: f.paperType ?? null }] });
    expect(plan.files[0]!.folder).toBe("10x15 mat");
    expect(paperLineLabelRu("A4", lines[1]!.record)).toBe("A4 · двусторонняя");
  });
  it("300 photos of one kind are one position: its price per copy times all copies is the sum", () => {
    const files = Array.from({ length: 300 }, (_, i) => file(`p${i}.jpg`, photo("10x15"), { copies: (i % 3) + 1 }));
    const { lines, total } = walkInOrderPrice(files);
    expect([lines.length, lines[0]!.files.length, lines[0]!.unitPriceMdl, total]).toEqual([1, 300, 6, 3600]);
    expect(lines[0]!.record).toMatchObject({ walkIn: true, total: 3600 });
    expect((lines[0]!.record as { printItems: { fileKey: string }[] }).printItems.map((r) => r.fileKey)).toEqual(files.map((f) => f.fileUrl));
    const plan = planLabLine({ shopLineData: lines[0]!.record, labFinish: null, files: lines[0]!.files.map((f, i) => ({ id: String(i), fileUrl: f.fileUrl, fileName: f.fileName, copies: f.copies, paperType: f.paperType ?? null })) });
    expect([plan.files.length, new Set(plan.files.map((f) => f.folder)).size]).toEqual([300, 1]);
  });
  it("what has no price leaves no record, and its choice goes to the note", () => {
    const { lines, total, note } = walkInOrderPrice([file("b.docx", doc("two")), file("c.docx", doc()), file("https://x.md/p", photo("10x15", { finish: "matte" }), { link: true })]);
    expect([total, lines.every((l) => l.record === null)]).toEqual([null, true]);
    expect(note).toBe("Двусторонняя печать: b.docx\nФото · 10×15 · матовая: https://x.md/p");
  });
  it("the record follows a staff edit at the staff's price, and a size off the list keeps only what was ordered", () => {
    const { lines } = walkInOrderPrice([file("a.jpg", photo("10x15", { finish: "matte" })), file("b.pdf", doc("two"), { pageCount: 4, color: "bw" })]);
    const after = (i: number, patch: object, unit: number | null) =>
      photoRecordAfterEdit({ stored: lines[i]!.record, isPaper: true, files: [{ ...lines[i]!.files[0]!, ...patch }], site: false, manualUnitPriceMdl: unit });
    expect(after(0, { copies: 5, paperType: "other:13x18" }, 9)).toMatchObject({ total: 45, walkIn: true, quote: { items: [{ size: "13x18", finish: "matte", copies: 5 }] } });
    expect(after(1, { copies: 2, color: "color" }, null)).toMatchObject({ total: 40, walkIn: true, quote: { items: [{ sides: "two", color: "color", copies: 2, pages: 4 }] } });
    expect([after(0, { paperType: "A4" }, 6), after(1, { paperType: "A5" }, 6)]).toEqual([
      { kind: "print_off_list", walkIn: true, total: 0, parked: [{ fileName: "a.jpg", fileKey: expect.any(String), item: expect.objectContaining({ size: "10x15", finish: "matte" }) }] },
      null,
    ]);
    expect(isWalkInPrintRecord(lines[0]!.record)).toBe(true);
  });
  it("a document made a photo magnet has the magnet's record; a magnet put on paper stays a photo", () => {
    const { lines } = walkInOrderPrice([file("b.jpg", doc("two"), { color: "bw" }), file("m.jpg", photo("10x15", { magnet: true, finish: "matte" }))]);
    const edit = (i: number, patch: object) => photoRecordAfterEdit({ stored: lines[i]!.record, isPaper: true, files: [{ ...lines[i]!.files[0]!, paperType: "other:10x15", ...patch }], site: false, manualUnitPriceMdl: 35 });
    const made = edit(0, { photoMagnet: { size: "10x15", finish: "matte" }, copies: 2 });
    expect(made).toMatchObject({ walkIn: true, total: 70, quote: { mode: "photo", items: [{ size: "10x15", finish: "matte", copies: 2, magnet: true }] } });
    expect(defaultLinePlace({ productType: "paper_print", shopLineData: made, files: [{ paperType: "other:10x15" }] })).toBe("lab");
    // A plain photo size says nothing of the finish: no record, as for any staff line.
    expect(edit(0, {})).toBeNull();
    const paper = edit(1, { photoMagnet: null }) as { quote: { items: object[] } };
    expect(paper.quote.items).toEqual([{ size: "10x15", finish: "matte", copies: 1 }]);
  });
  it("a dealer's order: the records without lei, until the studio names a price", () => {
    const { lines, total } = walkInOrderPrice([file("a.jpg", photo("10x15")), file("b.pdf", doc(), { pageCount: 2 })], { studioPrices: true });
    expect([total, ...lines.map((l) => l.unitPriceMdl)]).toEqual([null, null, null]);
    expect(lines[0]!.record).toMatchObject({ walkIn: true, total: null, unitPrice: null, printItems: [{ total: null }], quote: { mode: "photo" } });
    for (const l of lines) {
      const edit = (unit: number | null) => photoRecordAfterEdit({ stored: l.record, isPaper: true, files: [{ ...l.files[0]!, copies: 2 }], site: false, manualUnitPriceMdl: unit });
      expect(edit(null)).toMatchObject({ total: null, quote: { items: [{ copies: 2 }] } });
      expect(edit(4)).toMatchObject({ total: 8 });
    }
  });
  it("both sides and the finish go to the notes with the record, once", () => {
    const { lines } = walkInOrderPrice([file("b.pdf", doc("two"), { pageCount: 4 }), file("a.jpg", photo("10x15", { finish: "matte" })), file("c.pdf", doc(), { pageCount: 4 })]);
    const lost = (i: number, paperType: string, next: null | undefined | Record<string, unknown> = null) => lostChoiceNote(lines[i]!.record, [{ ...lines[i]!.files[0]!, paperType }], next);
    expect([lost(0, "A5"), lost(1, "other:12x17"), lost(1, "A4"), lost(2, "A5"), lost(0, "A4", {})]).toEqual(["Двусторонняя печать: b.pdf", "Фото · матовая: a.jpg", null, null, null]);
    expect(notesWith("до пятницы", [lost(0, "A5"), null])).toBe("до пятницы\nДвусторонняя печать: b.pdf");
    expect([notesWith("Двусторонняя печать: b.pdf", [lost(0, "A5")]), notesWith(null, [null])]).toEqual(["Двусторонняя печать: b.pdf", null]);
  });
});

describe("the body", () => {
  const parse = (print: unknown) => createOrderSchema.safeParse({ phone: "+37369000000", files: [{ fileName: "a.jpg", fileUrl: "uploads/a.jpg", copies: 1, color: "color", ...(print === undefined ? {} : { print }) }] }).success;
  it("takes a choice, none (an old page), and nothing that is not on the list", () => {
    expect([undefined, photo("10x15"), photo(null), photo("10x15", { magnet: true }), doc("two")].map(parse)).toEqual([true, true, true, true, true]);
    expect([photo("1x1"), photo("30x45", { magnet: true }), photo(null, { magnet: true }), { kind: "doc" }, { kind: "x" }].map(parse)).toEqual([false, false, false, false, false]);
  });
});
