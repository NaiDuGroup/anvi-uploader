import { describe, expect, it } from "vitest";
import { fileColor, paperText, uploadSummary } from "./paperUpload";
import { walkInExact } from "./photoCropFiles";

const photo = { file: { name: "a.jpg", type: "image/jpeg" } };
const heic = { file: { name: "IMG_1.HEIC", type: "" } };
const pdf = { file: { name: "a.pdf", type: "application/pdf" } };
const link = { file: { name: "https://x.md/a.jpg", type: "" }, linkUrl: "https://x.md/a.jpg" };

describe("format", () => {
  it("names a size", () => {
    expect(["A4", "other:10x15", "other"].map(paperText)).toEqual(["A4", "10×15", null]);
  });
});

describe("colour", () => {
  it("nobody chose: pictures in colour, documents and links black and white", () => {
    expect([photo, heic, pdf, link].map((f) => fileColor(f, null, "same"))).toEqual(["color", "color", "bw", "bw"]);
  });
  it("what was chosen by hand wins, for all or for one file", () => {
    expect(fileColor(photo, "bw", "same")).toBe("bw");
    expect(fileColor(pdf, "color", "same")).toBe("color");
    expect(fileColor(photo, "bw", "perFile")).toBe("bw");
    expect(fileColor({ ...photo, color: "color" }, "bw", "perFile")).toBe("color");
    expect(fileColor({ ...photo, color: "bw" }, null, "same")).toBe("color");
  });
});

it("the summary puts files printed the same way together and adds up their price", () => {
  const f = (name: string, label: string, total: number | null, copies = 1) => ({ name, label, copies, total });
  expect(uploadSummary([f("1.jpg", "10×15", 6), f("a.pdf", "A4", null), f("2.jpg", "10×15", 6), f("3.jpg", "10×15", 12, 2), f("b.pdf", "A4", 4)])).toEqual([
    { label: "10×15", copies: 1, names: ["1.jpg", "2.jpg"], total: 12 },
    { label: "A4", copies: 1, names: ["a.pdf"], total: null },
    { label: "10×15", copies: 2, names: ["3.jpg"], total: 12 },
    { label: "A4", copies: 1, names: ["b.pdf"], total: 4 },
  ]);
});

it("only an opened picture that matches its paper is made to size without a question", () => {
  const px = { width: 1800, height: 1200 };
  expect(walkInExact({ px, paperType: "other:10x15" })).toBe(true);
  expect(walkInExact({ px, paperType: "A4" })).toBe(false);
  expect(walkInExact({ px, paperType: "other" })).toBe(false);
  for (const none of [null, undefined, "reading"] as const) expect(walkInExact({ px: none, paperType: "other:10x15" })).toBe(false);
});
