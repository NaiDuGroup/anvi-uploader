import { describe, expect, it, vi } from "vitest";
import { photoPackLineIds } from "@/app/admin/(protected)/orders/new/adminOrderWizardHydrate";
import { isWalkInPhotoLine, movedPhotosRecord, walkInPhotoEditLines } from "./photoLineEdit";
import { dealerEditStructureLines } from "@/lib/orderCreate/dealerOrderModify";
import { walkInOrderPrice } from "./printRecord";

vi.mock("server-only", () => ({}));

const made = walkInOrderPrice(
  ["a", "b", "c"].map((n) => ({ fileName: `${n}.jpg`, fileUrl: `uploads/${n}.jpg`, copies: 1, color: "color" as const, paperType: "A4", print: { kind: "photo" as const, size: "10x15", finish: "matte" as const } })),
).lines[0]!;
const stored = { id: "L", productType: "paper_print", shopLineData: made.record as unknown, files: made.files.map((f, i) => ({ id: `f${i}`, fileUrl: f.fileUrl, fileName: f.fileName, paperType: f.paperType })) };
const line = (files: object[], more = {}) => ({ orderLineId: "L" as string | undefined, productType: "paper_print", files, ...more });
const sizes = (paper: (string | undefined)[]) => paper.map((paperType, i) => ({ fileId: `f${i}`, ...(paperType ? { paperType } : {}) }));

describe("walk-in photos in an order edit", () => {
  it("stay one position", () => {
    expect(isWalkInPhotoLine(stored)).toBe(true);
    const { lines, whole } = walkInPhotoEditLines([line(sizes([undefined, "other:10x15", undefined]))], [stored]);
    expect([lines.length, lines[0]!.files.length, whole.has(lines[0]!)]).toEqual([1, 3, true]);
  });
  it("part only by what changed; the first keeps the position", () => {
    const { lines } = walkInPhotoEditLines([line(sizes(["other:10x15", "other:13x18", "other:13x18"]))], [stored]);
    expect(lines.map((l) => [l.orderLineId, l.files.length])).toEqual([["L", 1], [undefined, 2]]);
    const magnet = walkInPhotoEditLines([line([{ fileId: "f0" }, { fileId: "f1", photoMagnet: { size: "10x15", finish: "matte" } }])], [stored]);
    expect(magnet.lines.length).toBe(2);
  });
  it("other lines are left alone", () => {
    for (const l of [line(sizes(["A4", "A4"]), { orderLineId: undefined }), line(sizes(["A4", "A4"]), { productType: "flyer" })]) {
      const { lines, whole } = walkInPhotoEditLines([l], [stored]);
      expect([lines[0] === l, whole.size]).toEqual([true, 0]);
    }
  });
  it("a position of many files without a record stays one", () => {
    const bare = { ...stored, shopLineData: null };
    const sent = (papers: (string | undefined)[]) => walkInPhotoEditLines([line(sizes(papers))], [bare]);
    expect([sent([undefined, undefined]).lines.map((l) => l.files.length), sent([undefined, undefined]).whole.size]).toEqual([[2], 1]);
    expect(sent(["A4", "A4", "other:13x18"]).lines.map((l) => l.files.length)).toEqual([2, 1]);
  });
  it("a dealer's edit keeps them together too", () => {
    const sent = dealerEditStructureLines({ orderLines: [stored] } as never, [line(sizes(["other:10x15", "other:10x15", "other:13x18"]))] as never);
    expect(sent.map((l) => [l.orderLineId, l.files.length])).toEqual([["L", 2], [undefined, 1]]);
  });
  it("the finish goes with the photos moved to a new position", () => {
    expect(movedPhotosRecord(["f2", "f1"], [stored])).toMatchObject({ walkIn: true, quote: { items: [{ finish: "matte" }, { finish: "matte" }] }, printItems: [{ fileKey: "uploads/c.jpg" }, { fileKey: "uploads/b.jpg" }] });
    expect([movedPhotosRecord(["f1", undefined], [stored]), movedPhotosRecord(["x"], [stored]), movedPhotosRecord([], [stored])]).toEqual([undefined, undefined, undefined]);
  });
});

describe("long photo lines in the wizard", () => {
  const paper = (id: string, n: number, paperType = "other:10x15") => ({ id, productType: "paper_print", files: Array.from({ length: n }, () => ({ color: "color", paperType })) });
  it("open as one row, short ones a row per file while they fit", () => {
    expect([...photoPackLineIds([paper("a", 120), paper("b", 3)], 50)]).toEqual(["a"]);
    expect([...photoPackLineIds(Array.from({ length: 8 }, (_, i) => paper(`l${i}`, 9)), 50)].length).toBe(8);
    const mixed = { ...paper("m", 20), files: [...paper("m", 19).files, { color: "bw", paperType: "A4" }] };
    expect(photoPackLineIds([mixed], 50).size).toBe(0);
  });
});
