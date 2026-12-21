import { describe, expect, it } from "vitest";
import {
  IMAGE_TO_STORED,
  apply,
  mul,
  orientationMatrix,
  pdfRotationToOrientation,
  slotMatrix,
  visibleSize,
  grownAbout,
  wrapMirrors,
} from "./artworkPlacement";

const close = (a: [number, number], b: [number, number]) => {
  expect(a[0]).toBeCloseTo(b[0], 9);
  expect(a[1]).toBeCloseTo(b[1], 9);
};

describe("orientationMatrix (stored → seen, unit square, y down)", () => {
  // Where the stored picture's top-left corner is seen.
  it.each([
    [1, [0, 0]],
    [2, [1, 0]],
    [3, [1, 1]],
    [4, [0, 1]],
    [5, [0, 0]],
    [6, [1, 0]],
    [7, [1, 1]],
    [8, [0, 1]],
  ] as const)("orientation %i puts the stored top-left at %j", (o, seen) => {
    close(apply(orientationMatrix(o), 0, 0), [seen[0], seen[1]]);
  });

  it("6 = turn clockwise to view: the stored left edge becomes the top", () => {
    close(apply(orientationMatrix(6), 0, 0.5), [0.5, 0]);
  });

  it("5–8 swap the axes", () => {
    expect(visibleSize(300, 200, 6)).toEqual({ width: 200, height: 300 });
    expect(visibleSize(300, 200, 3)).toEqual({ width: 300, height: 200 });
  });
});

describe("pdfRotationToOrientation", () => {
  it("maps /Rotate (clockwise) to the EXIF code that shows the page the same way", () => {
    expect([0, 90, 180, 270, -90, 360, 450].map(pdfRotationToOrientation)).toEqual([1, 6, 3, 8, 8, 1, 6]);
  });
});

describe("slotMatrix (seen picture → slot on the page, y up)", () => {
  const rect = { x: 10, y: 20, width: 100, height: 50 };

  it("as is: top-left at the slot's top-left, bottom-right at its bottom-right", () => {
    const m = slotMatrix(rect, false);
    close(apply(m, 0, 0), [10, 70]);
    close(apply(m, 1, 1), [110, 20]);
  });

  it("turned counter-clockwise: the picture's top on the slot's left, its right on top", () => {
    const m = slotMatrix(rect, true);
    close(apply(m, 0, 0), [10, 20]); // top-left → bottom-left
    close(apply(m, 1, 0), [10, 70]); // top-right → top-left
    close(apply(m, 0, 1), [110, 20]); // bottom-left → bottom-right
  });
});

describe("an image XObject through the whole chain", () => {
  it("EXIF 6, not turned: the seen top-left lands at the slot's top-left", () => {
    // Seen top-left = stored bottom-left (turn clockwise to view) = image unit point (0, 0).
    const m = mul(slotMatrix({ x: 0, y: 0, width: 20, height: 30 }, false), mul(orientationMatrix(6), IMAGE_TO_STORED));
    close(apply(m, 0, 0), [0, 30]);
  });
});

describe("wrapMirrors", () => {
  it("8 mirror images around the face, reflected across the edges they touch", () => {
    const face = { x: 100, y: 100, width: 200, height: 100 };
    const mirrors = wrapMirrors(face);
    expect(mirrors).toHaveLength(8);
    const images = mirrors.map((m) => apply(m, 110, 190)); // near the face's top-left corner
    // Left: 10 inside the left edge shows 10 outside it.
    expect(images).toContainEqual([90, 190]);
    // Top-left corner: reflected across both edges.
    expect(images).toContainEqual([90, 210]);
    // Right: across X = 300.
    expect(images).toContainEqual([490, 190]);
  });
});

describe("grownAbout", () => {
  it("grows a rect by the margin on every side, about its centre", () => {
    const m = grownAbout({ x: 10, y: 20, width: 100, height: 50 }, 1);
    close(apply(m, 10, 20), [9, 19]);
    close(apply(m, 110, 70), [111, 71]);
  });
});
