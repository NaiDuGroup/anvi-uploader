import { describe, expect, it } from "vitest";
import { facingSide } from "./pillowFacing";

describe("facingSide", () => {
  it("the side turned to the viewer, any number of turns", () => {
    expect(facingSide(null, 0.2)).toBe("front");
    expect(facingSide("front", Math.PI)).toBe("back");
    expect(facingSide("back", 2 * Math.PI - 0.2)).toBe("front");
    expect(facingSide("front", -3 * Math.PI)).toBe("back");
  });
  it("does not flicker on the edge", () => {
    const edge = Math.PI / 2;
    expect([edge - 0.05, edge + 0.05].map((a) => facingSide("front", a))).toEqual(["front", "front"]);
    expect([edge - 0.05, edge + 0.05].map((a) => facingSide("back", a))).toEqual(["back", "back"]);
  });
});
