import { describe, expect, it } from "vitest";
import { paperOfType } from "@/lib/photoCrop/paper";
import { fileColor, paperText, PHOTO_PAPERS, uploadSummary } from "./paperUpload";
import { walkInExact } from "./photoCropFiles";

const photo = { file: { name: "a.jpg", type: "image/jpeg" } };
const heic = { file: { name: "IMG_1.HEIC", type: "" } };
const pdf = { file: { name: "a.pdf", type: "application/pdf" } };
const link = { file: { name: "https://x.md/a.jpg", type: "" }, linkUrl: "https://x.md/a.jpg" };

describe("format list", () => {
  it("has the photo sizes, stored like typed ones, without the polaroid and what is A4 already", () => {
    expect(PHOTO_PAPERS).toContain("other:10x15");
    expect(PHOTO_PAPERS).not.toContain("other:21x30");
    expect(PHOTO_PAPERS).not.toContain("other:7.5x10");
    expect(new Set(PHOTO_PAPERS).size).toBe(PHOTO_PAPERS.length);
    for (const p of PHOTO_PAPERS) expect(paperOfType(p)).not.toBeNull();
  });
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
    expect(fileColor({ ...photo, color: "bw" }, null, "same")).toBe("bw");
  });
});

it("the summary puts files printed the same way together", () => {
  const f = (name: string, paperType: string, copies = 1, color: "bw" | "color" = "color") => ({ file: { name }, paperType, copies, color });
  expect(uploadSummary([f("1.jpg", "other:10x15"), f("a.pdf", "A4", 1, "bw"), f("2.jpg", "other:10x15"), f("3.jpg", "other:10x15", 2)])).toEqual([
    { paperType: "other:10x15", color: "color", copies: 1, names: ["1.jpg", "2.jpg"] },
    { paperType: "A4", color: "bw", copies: 1, names: ["a.pdf"] },
    { paperType: "other:10x15", color: "color", copies: 2, names: ["3.jpg"] },
  ]);
});

it("only an opened picture that matches its paper is made to size without a question", () => {
  const px = { width: 1800, height: 1200 };
  expect(walkInExact({ px, paperType: "other:10x15" })).toBe(true);
  expect(walkInExact({ px, paperType: "A4" })).toBe(false);
  expect(walkInExact({ px, paperType: "other" })).toBe(false);
  for (const none of [null, undefined, "reading"] as const) expect(walkInExact({ px: none, paperType: "other:10x15" })).toBe(false);
});
