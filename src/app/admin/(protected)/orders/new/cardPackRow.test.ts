import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import {
  cardPackBackToFront,
  cardPackFromStored,
  cardPackFrontToBack,
  cardPackPieces,
  setCardPackAssembly,
  setCardPackCopies,
} from "@/lib/postcard/postcardPackDraft";
import { createAdminOrderSchema, updateAdminOrderSchema } from "@/lib/validations";
import { cardPackLineInput, cardPackRowSettings, packRowLineId, readCardPack, rowArchiveName, rowPdfName, sameLineFields, storedLineRun } from "./cardPackRow";

const zip = (name: string, paths: string[]): File =>
  new File([zipSync(Object.fromEntries(paths.map((p) => [p, strToU8(p)])))], name, { type: "application/zip" });

async function read(name: string, paths: string[]) {
  const r = await readCardPack([zip(name, paths)]);
  if (!r.ok) throw new Error(r.code);
  return r;
}

describe("readCardPack", () => {
  it("#11956 in small: the archive name, the folders and the shared backs make the row", async () => {
    const r = await read("5,5x8cm, 300g mat, 4 seturi de fiecare mapa, pe ambele parti.zip", [
      "5,5x8cm, 300g mat, 4 seturi 001/0 BACK la toate.jpg",
      "5,5x8cm, 300g mat, 4 seturi 001/1.jpg",
      "5,5x8cm, 300g mat, 4 seturi 002/0 BACK la toate.jpg",
      "5,5x8cm, 300g mat, 4 seturi 002/1.jpg",
      "5,5x8cm, 300g mat, 4 seturi 002/note.txt",
    ]);
    expect(r.title).toBe("5,5x8cm, 300g mat, 4 seturi de fiecare mapa, pe ambele parti");
    expect(r.skipped).toBe(1);
    expect(r.names.gsm).toBe(300);
    expect(r.draft.cards.map((c) => [c.group, c.copies])).toEqual([["001", 4], ["002", 4]]);
    expect(cardPackRowSettings(r)).toEqual({ presetId: "custom", trimWidthStr: "5.5", trimHeightStr: "8", purpose: "card", creaseLines: 0 });

    const progress: string[] = [];
    let n = 0;
    const line = await cardPackLineInput(
      r.draft,
      async (f) => ({ fileUrl: `uploads/${++n}-${f.name}` }),
      (done, total) => progress.push(`${done}/${total}`),
    );
    expect(progress).toEqual(["0/4", "1/4", "2/4", "3/4", "4/4"]);
    expect(line.files.map((f) => "fileName" in f && f.fileName)).toEqual([
      "001 - 1.jpg",
      "002 - 1.jpg",
      "001 - 0 BACK la toate.jpg",
      "002 - 0 BACK la toate.jpg",
    ]);
    const urls = new Set(line.files.map((f) => "fileUrl" in f && f.fileUrl));
    expect(urls.size).toBe(4);
    expect(line.pack.cards.every((c) => urls.has(c.front) && urls.has(c.back!))).toBe(true);
  });

  it("a crease and a plain sheet size are read; no size stays empty to be typed", async () => {
    expect((await read("A5 in final, 300g mat, cu begovka pe mijloc.zip", ["1.jpg"])).draft.names).toMatchObject({ creaseLines: 1 });
    expect(cardPackRowSettings(await read("A5 in final, 300g mat, cu begovka pe mijloc.zip", ["1.jpg"]))).toMatchObject({ presetId: "pc_a5", creaseLines: 1 });
    expect(cardPackRowSettings(await read("A3, 150g mat.zip", ["1.jpg"]))).toMatchObject({ presetId: "pc_a3", purpose: "other" });
    expect(cardPackRowSettings(await read("comanda.zip", ["1.jpg"]))).toMatchObject({ presetId: "custom", trimWidthStr: "", trimHeightStr: "" });
  });

  it("says why an archive cannot be opened", async () => {
    expect(await readCardPack([new File(["x"], "a.zip")])).toEqual({ ok: false, code: "badZip" });
    expect(await readCardPack([zip("a.zip", ["a.txt"])])).toEqual({ ok: false, code: "empty" });
  });
});

describe("a PDF of several pages", () => {
  const pdf = async (name: string, pages: number, sizeMm: [number, number] = [214, 301]): Promise<File> => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < pages; i++) doc.addPage([(sizeMm[0] * 72) / 25.4, (sizeMm[1] * 72) / 25.4]);
    return new File([new Uint8Array(await doc.save())], name, { type: "application/pdf" });
  };
  const readPdf = async (files: File[], fallback?: Parameters<typeof readCardPack>[1]) => {
    const r = await readCardPack(files, fallback);
    if (!r.ok) throw new Error(r.code);
    return r;
  };

  it("#11960: 13 designs in page order; size, weight and quantity from the order comment, the quantity to be checked", async () => {
    const r = await readPdf([await pdf("Calendar cats.pdf", 13)], {
      fallback: { notes: "Календарь вертикальный на а4, 7 штук, пружина сверху 200g mat" },
    });
    expect(r.title).toBe("Calendar cats");
    expect(r.draft.files.map((f) => f.name)).toEqual(Array.from({ length: 13 }, (_, i) => `Calendar cats - ${String(i + 1).padStart(2, "0")}.pdf`));
    expect(r.draft.cards.every((c) => c.back == null && c.copies === 7 && c.copiesGuessed && c.group === "")).toBe(true);
    expect(r.names).toMatchObject({ gsm: 200, fromNotes: true });
    expect(cardPackRowSettings(r)).toMatchObject({ presetId: "pc_a4", purpose: "other" });
    expect(r.paperText).toContain("mat");
    // The names win over the comment, the typed run over its number.
    const named = await readPdf([await pdf("calendar A5 300g.pdf", 3)], { fallback: { notes: "а4, 7 штук, 200g", copies: 5 } });
    expect(named.names).toMatchObject({ gsm: 300, fromNotes: false, size: { presetId: "pc_a5" } });
    expect(named.draft.cards.map((c) => c.copies)).toEqual([5, 5, 5]);
  });

  it("inside an archive and next to other files: every long PDF is a set, no page is lost", async () => {
    const bytes = async (n: number) => new Uint8Array(await (await pdf("x.pdf", n)).arrayBuffer());
    const archive = new File([zipSync({ "job/cats.pdf": await bytes(4), "job/dogs.pdf": await bytes(3), "job/one.pdf": await bytes(1) })], "job.zip");
    const r = await readPdf([archive]);
    expect(r.draft.cards.map((c) => c.group)).toEqual(["", ...Array(4).fill("cats"), ...Array(3).fill("dogs")]);
    // Two pages: a card, no set of its own.
    const two = await readPdf([await pdf("a.pdf", 2), await pdf("b.pdf", 2)]);
    expect(two.draft.files).toHaveLength(4);
    expect(new Set(two.draft.cards.map((c) => c.group))).toEqual(new Set([""]));
  });

  it("names a PDF it cannot take apart; a broken one in a pack is listed, not dropped", async () => {
    const doc = await PDFDocument.load(await (await pdf("x.pdf", 3)).arrayBuffer());
    doc.context.trailerInfo.Encrypt = doc.context.obj({ V: 1, R: 2 });
    const locked = new File([new Uint8Array(await doc.save({ useObjectStreams: false }))], "secret.pdf");
    expect(await readCardPack([locked, await pdf("a.pdf", 2)])).toEqual({ ok: false, code: "pdfLocked", files: ["secret.pdf"] });
    expect(await readCardPack([await pdf("book.pdf", 601)])).toEqual({ ok: false, code: "pdfTooLong", files: ["book.pdf"] });
    const broken = await readPdf([new File(["x"], "bad.pdf"), await pdf("a.pdf", 2)]);
    expect(broken.draft.files.map((f) => f.name)).toContain("bad.pdf");
  });

  it("the row of a PDF", () => {
    expect(rowPdfName({ existingFile: { fileName: "Calendar cats.PDF" } })).toBe("Calendar cats.PDF");
    expect(rowPdfName({ file: new File([], "a.jpg") })).toBeNull();
    expect(rowArchiveName({ file: new File([], "a.pdf") })).toBeNull();
  });

  it("a calendar keeps one number through every correction and comes back from the order", async () => {
    const r = await readPdf([await pdf("cats.pdf", 4)]);
    let d = setCardPackAssembly(r.draft, { binding: "spiral", edge: "top" });
    expect(d.cards.every((c) => c.copiesGuessed)).toBe(true);
    d = setCardPackCopies(d, { index: 2 }, 7);
    expect(d.cards.map((c) => [c.copies, c.copiesGuessed])).toEqual(Array(4).fill([7, undefined]));
    d = cardPackBackToFront(cardPackFrontToBack(d, 3), d.cards[3]!.front);
    expect(d.cards.map((c) => c.copies)).toEqual([7, 7, 7, 7]);
    let n = 0;
    const line = await cardPackLineInput(d, async () => ({ fileUrl: `uploads/${++n}` }));
    expect(line.pack.assembly).toEqual({ binding: "spiral", edge: "top" });
    const stored = line.files.map((f, i) => ({ id: `f${i}`, fileName: "fileName" in f ? f.fileName : "", fileUrl: "fileUrl" in f ? f.fileUrl : "" }));
    expect(cardPackFromStored(line.pack, stored).assembly).toEqual({ binding: "spiral", edge: "top" });
    expect(setCardPackAssembly(d, null)).not.toHaveProperty("assembly");
  });
});

describe("the order line", () => {
  const row = {
    productType: "postcard" as const,
    sheetPaperId: "11111111-1111-4111-8111-111111111111",
    cardSides: "two" as const,
    cardPresetId: "custom" as const,
    cardTrimWidthCm: 5.5,
    cardTrimHeightCm: 8,
    customerType: "retail" as const,
  };
  const options = { purpose: "card", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false };

  it("is taken by the server as created and as edited (stored files by id)", async () => {
    const r = await read("4 seturi de fiecare.zip", ["a/back.jpg", "a/1.jpg", "a/2.jpg", "b/back.jpg", "b/1.jpg"]);
    let n = 0;
    const line = await cardPackLineInput(r.draft, async () => ({ fileUrl: `uploads/${++n}` }));
    const quantity = cardPackPieces(r.draft);
    const created = createAdminOrderSchema.safeParse({
      phone: "069123456",
      lines: [{ ...row, quantity, postcard: { ...options, pack: line.pack }, files: line.files }],
    });
    expect(created.success ? null : created.error.issues).toBeNull();
    expect(created.data!.lines![0]!.postcard!.pack).toEqual(line.pack);

    const stored = line.files.map((f, i) => ({ id: `33333333-3333-4333-8333-${String(i).padStart(12, "0")}`, fileName: "fileName" in f ? f.fileName : "", fileUrl: "fileUrl" in f ? f.fileUrl : "" }));
    const again = await cardPackLineInput(cardPackFromStored(line.pack, stored), async () => {
      throw new Error("nothing to upload");
    });
    expect(again.pack).toEqual(line.pack);
    const edited = updateAdminOrderSchema.safeParse({
      phone: "069123456",
      lines: [{ ...row, orderLineId: "22222222-2222-4222-8222-222222222222", quantity, postcard: { ...options, pack: again.pack }, files: again.files }],
    });
    expect(edited.success ? null : edited.error.issues).toBeNull();
  });
});

describe("uploads", () => {
  it("a retry uploads only what the failed attempt did not", async () => {
    const r = await read("a.zip", ["1.jpg", "2.jpg", "3.jpg", "4.jpg"]);
    const sent: string[] = [];
    let down = true;
    const upload = async (f: File) => {
      if (f.name === "3.jpg" && down) throw new Error("down");
      sent.push(f.name);
      return { fileUrl: `uploads/${f.name}` };
    };
    await expect(cardPackLineInput(r.draft, upload)).rejects.toThrow("down");
    const before = [...sent];
    expect(before).toContain("1.jpg");
    down = false;
    const line = await cardPackLineInput(r.draft, upload);
    expect([...sent].sort()).toEqual(["1.jpg", "2.jpg", "3.jpg", "4.jpg"]);
    expect(line.files).toHaveLength(4);
    // Another upload function (the dry run for the submit id) knows nothing of it.
    const dry = await cardPackLineInput(r.draft, async (f) => ({ fileUrl: `picked:${f.name}` }));
    expect(dry.pack.cards[0]!.front).toBe("picked:1.jpg");
  }, 10_000);
});

describe("a pack row and the stored lines", () => {
  const rows = [
    { id: "a", sourceOrderLineId: "L1" },
    { id: "b", sourceOrderLineId: "L1" },
    { id: "c", sourceOrderLineId: "L2" },
    { id: "d", sourceOrderLineId: null },
    { id: "e", sourceOrderLineId: null },
  ];
  it("keeps its line only when no other row has it", () => {
    expect(["a", "b", "c", "d"].map((id) => packRowLineId(rows, id))).toEqual([null, null, "L2", null]);
  });
  it("is never saved together with other rows", () => {
    const ids = (start: number, pack?: string) => storedLineRun(rows, start, (r) => r.id === pack).map((r) => r.id);
    expect(ids(0)).toEqual(["a", "b"]);
    expect(ids(0, "a")).toEqual(["a"]);
    expect(ids(0, "b")).toEqual(["a"]);
    expect(ids(3)).toEqual(["d"]);
  });
  it("rows of one stored line stay together only while they say the same of it", () => {
    const line = (id: string, over: Record<string, unknown> = {}) => ({
      id,
      sourceOrderLineId: "L1",
      fields: { productType: "large_format_print", printWidthCm: 30, materialFamilyKey: "ORACAL MATT", manualLineTotalMdl: null, ...over },
    });
    const saved = (list: ReturnType<typeof line>[]): string[] => {
      const sent = new Set<string>();
      return list.flatMap((r, i) => {
        if (sent.has(r.id)) return [];
        const run = storedLineRun(list, i, (x) => sent.has(x.id), (x, y) => sameLineFields(x.fields, y.fields));
        run.forEach((x) => sent.add(x.id));
        return [run.map((x) => x.id).join(" ")];
      });
    };
    expect(saved([line("a"), line("b"), line("c")])).toEqual(["a b c"]);
    // Another size, material or price: a line of its own; the rows around it stay together.
    expect(saved([line("a"), line("b", { printWidthCm: 50 }), line("c")])).toEqual(["a c", "b"]);
    expect(saved([line("a"), line("b", { materialFamilyKey: "ORACAL GLOSS" })])).toEqual(["a", "b"]);
    expect(saved([line("a"), line("b", { manualLineTotalMdl: 382 })])).toEqual(["a", "b"]);
    // The line's own price stands on its first row.
    expect(saved([line("a", { manualLineTotalMdl: 300 }), line("b")])).toEqual(["a b"]);
    expect(saved([line("a", { sticker: { w: 1 } }), line("b", { sticker: { w: 1 } }), line("c", { sticker: { w: 2 } })])).toEqual(["a b", "c"]);
    expect(sameLineFields({ manualUnitPriceMdl: 8 }, { manualUnitPriceMdl: 15 }, ["manualUnitPriceMdl"])).toBe(true);
    expect(sameLineFields({ a: undefined }, { b: null })).toBe(true);
  });
});

describe("rowArchiveName", () => {
  it("finds an archive among picked, stored and reused files", () => {
    expect(rowArchiveName({ file: new File([], "A4.RAR") })).toBe("A4.RAR");
    expect(rowArchiveName({ existingFile: { fileName: "x.7z" } })).toBe("x.7z");
    expect(rowArchiveName({ reuse: { fileName: "x.zip" } })).toBe("x.zip");
    expect(rowArchiveName({ existingFile: { fileName: "x.pdf" } })).toBeNull();
    expect(rowArchiveName({})).toBeNull();
  });
});

describe("an archive of several sizes", () => {
  const jpg = async (w: number, h: number): Promise<Uint8Array> =>
    new Uint8Array(await sharp({ create: { width: w, height: h, channels: 3, background: "#456" } }).withMetadata({ density: 300 }).jpeg().toBuffer());
  const archive = async (entries: Record<string, [number, number]>, name = "Новая папка.zip") => {
    const out: Record<string, Uint8Array> = {};
    for (const [path, [w, h]] of Object.entries(entries)) out[path] = await jpg(w, h);
    return new File([zipSync(out)], name);
  };
  const covers = (n: number): Record<string, [number, number]> => ({
    [`Новая папка/Covers ${n} — копия/240x120.jpg`]: [2835, 1417],
    [`Новая папка/Covers ${n} — копия/151x118/151x118.jpg`]: [1783, 1394],
    [`Новая папка/Covers ${n} — копия/151x118/151x118 - inaly.jpg`]: [1783, 1394],
  });
  const readAll = async (files: File[]) => {
    const r = await readCardPack(files);
    if (!r.ok) throw new Error(r.code);
    return [r, ...r.others];
  };

  it("#12045: a row for each size, each with its own fields, the inlay options on where they are needed", async () => {
    const reads = await readAll([await archive({ ...covers(1), ...covers(2) })]);
    expect(reads.map((r) => r.title)).toEqual(["Новая папка · 24×12", "Новая папка · 15,1×11,8"]);
    expect(reads.map(cardPackRowSettings)).toMatchObject([
      { presetId: "custom", trimWidthStr: "24", trimHeightStr: "12" },
      { presetId: "custom", trimWidthStr: "15.1", trimHeightStr: "11.8" },
    ]);
    expect(reads.map((r) => [r.draft.cards.length, r.draft.cards.every((c) => c.back != null), r.draft.exactSize, r.draft.headUpBacks])).toEqual([
      [2, false, true, undefined],
      [2, true, true, true],
    ]);
    for (const r of reads) {
      expect(r.draft.names).toMatchObject({ sizesDiffer: false, inlay: true });
      expect(r.draft.names!.splitSizes).toHaveLength(2);
    }
  });

  it("the options go on only for the archive that has the inlay", async () => {
    const reads = await readAll([await archive(covers(1), "covers.zip"), await archive({ "85x55/1.jpg": [1004, 650] }, "cards.zip")]);
    expect(Object.fromEntries(reads.map((r) => [cardPackRowSettings(r).trimWidthStr, r.draft.exactSize]))).toEqual({ "8.5": undefined, "24": true, "15.1": true });
  });

  it("stays one pack with the warning when a file has no size, or its picture is another one", async () => {
    for (const extra of [{ "Новая папка/logo.jpg": [900, 900] }, { "Новая папка/100x50.jpg": [900, 900] }] as Record<string, [number, number]>[]) {
      const reads = await readAll([await archive({ ...covers(1), ...extra })]);
      expect(reads).toHaveLength(1);
      expect(reads[0]!.draft.names!.splitSizes).toBeUndefined();
    }
    const numbered = await readAll([await archive({ "a3.jpg": [1063, 591], "a4.jpg": [1063, 591] }, "9x5cm.zip")]);
    expect(numbered).toHaveLength(1);
    expect(numbered[0]!.draft.names).toMatchObject({ sizesDiffer: true });
  });
});
