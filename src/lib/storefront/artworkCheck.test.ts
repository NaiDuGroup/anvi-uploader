import { describe, expect, it } from "vitest";
import { hasWhiteBackground, shapeFarFrom, whiteBoxShows } from "./artworkCheck";

/** A w × h picture from a function of x, y. */
const pic = (w: number, h: number, at: (x: number, y: number) => [number, number, number, number]): number[] =>
  Array.from({ length: w * h }, (_, i) => at(i % w, Math.floor(i / w))).flat();
const BAND = { widthCm: 17, heightCm: 2.5 };

describe("own file on a coloured product", () => {
  it("sees an opaque white background, not a transparent or a coloured one", () => {
    const logo = (bg: [number, number, number, number]) => pic(40, 20, (x, y) => (x > 10 && x < 30 && y > 5 && y < 15 ? [20, 30, 60, 255] : bg));
    expect(hasWhiteBackground(logo([255, 255, 255, 255]), 40, 20)).toBe(true);
    expect(hasWhiteBackground(logo([246, 245, 240, 255]), 40, 20)).toBe(true);
    expect(hasWhiteBackground(logo([255, 255, 255, 0]), 40, 20)).toBe(false);
    expect(hasWhiteBackground(logo([179, 22, 27, 255]), 40, 20)).toBe(false);
    // A transparent logo inside a white frame.
    expect(hasWhiteBackground(pic(40, 20, (x, y) => (x < 1 || y < 1 || x > 38 || y > 18 ? [255, 255, 255, 255] : [0, 0, 0, 0])), 40, 20)).toBe(false);
    // A photo with a white sky only on top.
    expect(hasWhiteBackground(pic(40, 20, (_, y) => (y < 6 ? [255, 255, 255, 255] : [90, 120, 60, 255])), 40, 20)).toBe(false);
  });

  it("warns on red, gold and black, not on white", () => {
    for (const hex of ["#b3161b", "#b8985a", "#1b1b1f"]) expect(whiteBoxShows(true, hex)).toBe(true);
    expect(whiteBoxShows(true, "#ffffff")).toBe(false);
    expect(whiteBoxShows(false, "#1b1b1f")).toBe(false);
    expect(whiteBoxShows(undefined, "#1b1b1f")).toBe(false);
    expect(whiteBoxShows(true, null)).toBe(false);
  });

  it("points out proportions far from the band", () => {
    expect(shapeFarFrom({ width: 2008, height: 295 }, BAND)).toBe(false);
    expect(shapeFarFrom({ width: 3000, height: 500 }, BAND)).toBe(false);
    expect(shapeFarFrom({ width: 1000, height: 1000 }, BAND)).toBe(true);
    expect(shapeFarFrom({ width: 295, height: 2008 }, BAND)).toBe(true);
    expect(shapeFarFrom({ width: 4000, height: 200 }, BAND)).toBe(true);
    expect(shapeFarFrom(null, BAND)).toBe(false);
  });
});
