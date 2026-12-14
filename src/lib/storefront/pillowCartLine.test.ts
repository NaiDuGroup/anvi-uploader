import { describe, expect, it } from "vitest";
import { cartFilesText, pillowLinePicture, pillowLosesDesign, type PillowEditLine } from "./pillowCartLine";

const key = (n: string) => ({ fileKey: `uploads/${n}` });
const studio: PillowEditLine = { image: "data:design", files: [key("front"), key("back")], design: { studio: {} } };
const SAMPLE = "/pillows/satin-1.webp";

describe("cart picture of a pillow with own files", () => {
  it("is the customer's front on the cushion", () => {
    expect(pillowLinePicture({ ...key("own"), thumb: "data:thumb" }, "data:drawn", null, SAMPLE)).toBe("data:drawn");
  });
  it("is the plain picture when it could not be drawn", () => {
    expect(pillowLinePicture({ ...key("own"), thumb: "data:thumb" }, null, studio, SAMPLE)).toBe("data:thumb");
  });
  it("a Studio front kept with an own back keeps the design's picture", () => {
    expect(pillowLinePicture(key("front"), null, studio, SAMPLE)).toBe("data:design");
  });
  it("another front never shows the old design; our sample only when there is nothing else", () => {
    expect(pillowLinePicture(key("own"), null, studio, SAMPLE)).toBe(SAMPLE);
  });
});

describe("«design will be lost» warning", () => {
  it("when a side of a Studio design is added or taken off on the product page", () => {
    expect(pillowLosesDesign(studio, [key("front")], false)).toBe(true);
    expect(pillowLosesDesign({ ...studio, files: [key("front")] }, [key("front"), key("own-back")], false)).toBe(true);
  });
  it("not for untouched files, another front, an own-file line or a new line", () => {
    expect(pillowLosesDesign(studio, studio.files, true)).toBe(false);
    expect(pillowLosesDesign(studio, [key("own")], false)).toBe(false);
    expect(pillowLosesDesign(studio, [], false)).toBe(false);
    expect(pillowLosesDesign({ ...studio, design: null }, [key("front")], false)).toBe(false);
    expect(pillowLosesDesign(null, [key("own")], false)).toBe(false);
  });
});

describe("files of a cart line", () => {
  const line = (n: number, editor?: string) => ({ files: Array.from({ length: n }, (_, i) => ({ fileName: `${i}.png` })), design: editor ? { editor } : null });
  it("two print files of one Studio pillow are «your design»", () => {
    expect(cartFilesText(line(2, "pillow"), true)).toBe("designAttached");
    expect(cartFilesText(line(1, "pillow"), true)).toBe("designAttached");
    expect(cartFilesText(line(2, "card"), true)).toBe("designAttached");
    expect(cartFilesText(line(1, "mug"), true)).toBe("designAttached");
  });
  it("own files are named or counted", () => {
    expect(cartFilesText(line(0), false)).toBe("noFile");
    expect(cartFilesText(line(1), false)).toBe("fileAttached");
    expect(cartFilesText(line(2), false)).toBe("filesAttached");
    expect(cartFilesText(line(2, "pillow"), false)).toBe("filesAttached");
  });
});
