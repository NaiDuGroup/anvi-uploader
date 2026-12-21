import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { cardPackFromStored, cardPackPieces } from "@/lib/postcard/postcardPackDraft";
import { createAdminOrderSchema, updateAdminOrderSchema } from "@/lib/validations";
import { cardPackLineInput, cardPackRowSettings, packRowLineId, readCardPack, rowArchiveName, storedLineRun } from "./cardPackRow";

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
