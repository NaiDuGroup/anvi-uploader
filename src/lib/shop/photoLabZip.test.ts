import { describe, expect, it } from "vitest";
import { orderZipPaths, photoLabFolder, polaroidFiles, safeZipFileName, type ZipFileRow } from "./photoLabZip";

type Item = { size: string; finish: "glossy" | "matte"; copies: number; magnet?: true; card?: "portrait" | "landscape"; whole?: true };

const PAPER: Record<string, string> = { polaroid: "other:7.5x10" };

/** A stored photo line with its `File` rows (keys k0, k1…). */
function photoLine(items: Item[], names: string[] = items.map((_, i) => `IMG_${i}.jpg`), id = "L1") {
  const files: ZipFileRow[] = items.map((it, i) => ({
    orderLineId: id,
    fileUrl: `${id}-k${i}`,
    fileName: names[i]!,
    copies: it.copies,
    paperType: PAPER[it.size] ?? `other:${it.size}`,
  }));
  const shopLineData = {
    kind: "print",
    quote: { kind: "print", mode: "photo", items },
    printItems: files.map((f) => ({ fileName: f.fileName, fileKey: f.fileUrl, total: 1 })),
  };
  return { files, line: { id, shopLineData } };
}

const plain = (fileName: string, orderLineId = "P", copies = 5): ZipFileRow => ({ orderLineId, fileUrl: `x-${fileName}`, fileName, copies, paperType: "A4" });

describe("order ZIP: photos for the photo lab", () => {
  it("one folder per kind, size and finish; copies in the name", () => {
    const { files, line } = photoLine([
      { size: "10x15", finish: "glossy", copies: 1 },
      { size: "polaroid", finish: "matte", copies: 2 },
      { size: "10x15", finish: "matte", copies: 3, magnet: true },
      { size: "21x30", finish: "glossy", copies: 1 },
    ]);
    // The database gives the files in any order.
    expect(orderZipPaths([...files].reverse(), [line])).toEqual(
      [
        "Foto 10x15 lucios/IMG_0.jpg",
        "Foto polaroid 7.5x10 mat/2buc_IMG_1.jpg",
        "Magnet 10x15 mat/3buc_IMG_2.jpg",
        "Foto 21x30 lucios/IMG_3.jpg",
      ].reverse(),
    );
  });

  it("polaroids go on sheets of their kind and finish, as the customer chose; other photos do not", () => {
    const { files, line } = photoLine([
      { size: "polaroid", finish: "matte", copies: 2, magnet: true, card: "landscape", whole: true },
      { size: "10x15", finish: "glossy", copies: 1 },
      { size: "polaroid", finish: "glossy", copies: 1 },
    ]);
    expect(polaroidFiles([...files, plain("a.pdf")], [line])).toEqual([
      { folder: "Magnet polaroid 10x15 mat", look: { card: "landscape", whole: true } },
      null,
      { folder: "Foto polaroid 10x15 lucios", look: {} },
      null,
    ]);
    // The staff gave the file another size.
    expect(polaroidFiles([{ ...files[0]!, paperType: "other:10x15" }], [line])).toEqual([null]);
  });

  it("no collisions inside a folder, across lines or by letter case", () => {
    const g = (copies = 1): Item => ({ size: "10x15", finish: "glossy", copies });
    const a = photoLine([g(), g(), g(), g(2)], ["a.jpg", "A.JPG", "a_1.jpg", "a.jpg"]);
    const b = photoLine([g()], ["a.jpg"], "L2");
    const paths = orderZipPaths([...a.files, ...b.files], [a.line, b.line]);
    expect(paths).toEqual([
      "Foto 10x15 lucios/a.jpg",
      "Foto 10x15 lucios/A_1.JPG",
      "Foto 10x15 lucios/a_1_1.jpg",
      "Foto 10x15 lucios/2buc_a.jpg",
      "Foto 10x15 lucios/a_2.jpg",
    ]);
    expect(new Set(paths.map((p) => p.toLowerCase())).size).toBe(paths.length);
  });

  it("names cannot leave the folder", () => {
    const { files, line } = photoLine([{ size: "10x15", finish: "glossy", copies: 1 }], ["../../etc/pass:wd.jpg"]);
    expect(orderZipPaths(files, [line])).toEqual(["Foto 10x15 lucios/_.._etc_pass_wd.jpg"]);
    expect(safeZipFileName("..")).toBe("file");
    expect(safeZipFileName("C:\\x\\фото 1.jpg")).toBe("C_x_фото 1.jpg");
    expect(safeZipFileName(`${"a".repeat(300)}.jpeg`)).toMatch(/^a{145}\.jpeg$/);
  });

  it("other lines keep their names in the root, next to a photo line too", () => {
    const docs = [plain("a.pdf"), plain("a.pdf"), plain("noext"), plain("noext"), plain("a.pdf", "Q")];
    const before = ["a.pdf", "a_1.pdf", "noext", "noext_1", "a_2.pdf"];
    const docLine = { kind: "print", quote: { kind: "print", mode: "doc", items: [{ format: "A4", color: "bw", sides: "one", pages: 1, copies: 1 }] } };
    expect(orderZipPaths(docs, [{ id: "P", shopLineData: docLine }, { id: "Q", shopLineData: null }])).toEqual(before);
    const ph = photoLine([{ size: "10x15", finish: "glossy", copies: 1 }], ["a.pdf"]);
    expect(orderZipPaths([...ph.files, ...docs], [ph.line, { id: "P", shopLineData: { kind: "mug" } }])).toEqual(["Foto 10x15 lucios/a.pdf", ...before]);
  });

  it("a replaced file is found by name, then by its size; else it is put aside to check", () => {
    const { files, line } = photoLine([
      { size: "10x15", finish: "matte", copies: 1 },
      { size: "13x18", finish: "glossy", copies: 1, magnet: true },
    ]);
    files[0] = { ...files[0]!, fileUrl: "new", copies: 4 };
    files[1] = { ...files[1]!, fileUrl: "new2", fileName: "other.jpg" };
    expect(orderZipPaths(files, [line])).toEqual(["Foto 10x15 mat/4buc_IMG_0.jpg", "Magnet 13x18 lucios/other.jpg"]);
    // Both finishes of one size are left: the finish is not guessed.
    const two = photoLine([
      { size: "10x15", finish: "matte", copies: 1 },
      { size: "10x15", finish: "glossy", copies: 1 },
    ]);
    const swapped = two.files.map((f, i) => ({ ...f, fileUrl: `n${i}`, fileName: `n${i}.jpg` }));
    expect(orderZipPaths(swapped, [two.line])).toEqual(["De verificat 10x15/n0.jpg", "De verificat 10x15/n1.jpg"]);
    // A size changed by the staff.
    const s = photoLine([{ size: "10x15", finish: "matte", copies: 1 }]);
    expect(orderZipPaths([{ ...s.files[0]!, paperType: "other:13x18" }], [s.line])).toEqual(["Foto 13x18 mat/IMG_0.jpg"]);
  });

  it("folder names are Latin", () => {
    expect(photoLabFolder({ finish: "matte", magnet: true }, "other:7.5x10")).toBe("Magnet polaroid 7.5x10 mat");
    expect(photoLabFolder(null, null)).toBe("De verificat");
    // An order from before the polaroid size was confirmed.
    expect(photoLabFolder({ finish: "glossy" }, "other:8.8x10.7")).toBe("Foto polaroid 7.5x10 lucios");
  });
});
