import { describe, expect, it } from "vitest";
import { mugFacingRotation, mugHandlePeekAngle, mugStillTurn, mugThetaWithHandle } from "./mugFocus";

/** x of the handle tip (handle at −Z, reach from the axis `d`) after turning to face θ (camera on +Z). */
const handleX = (theta: number, d: number) => -d * Math.sin(mugFacingRotation(theta, 0));

describe("«Față» keeps the handle in sight", () => {
  it("BUKS (Ø 8.8, classic handle) and a standard Ø 8.2 mug: the handle shows ≥ 0.6 cm past the wall", () => {
    for (const r of [4.4, 4.1]) {
      const reach = 3.85;
      const peek = mugHandlePeekAngle(r, reach);
      const front = mugThetaWithHandle(0, peek);
      expect(handleX(front, r + reach) - r).toBeGreaterThan(0.6);
      // Straight on the handle would hide behind the body.
      expect(Math.abs(handleX(0, r + reach))).toBeLessThan(r);
    }
  });
  it("leaves views where the handle already shows (Stânga / Dreapta) and handle-less mugs alone", () => {
    const peek = mugHandlePeekAngle(4.4, 3.85);
    expect(mugThetaWithHandle(-1.6, peek)).toBe(-1.6);
    expect(mugThetaWithHandle(1.6, peek)).toBe(1.6);
    expect(mugThetaWithHandle(-0.1, peek)).toBeCloseTo(-peek);
    expect(mugThetaWithHandle(0.2, 0)).toBe(0.2);
    expect(mugHandlePeekAngle(4.4, 0)).toBe(0);
  });
});

describe("mugStillTurn (template thumbnails)", () => {
  const peek = 0.75;
  // A 21 cm print round an 8.2 cm mug.
  const arc = 21 / 4.1;

  it("shows the handle and brings a design in the middle towards the viewer, never under the handle", () => {
    const { face, slide } = mugStillTurn(0, peek, arc);
    expect(face).toBeCloseTo(peek);
    expect(slide).toBeGreaterThan(0.3);
    expect(slide).toBeLessThan(peek);
    // The print's end stays clear of the handle (at π).
    expect(arc / 2 + slide).toBeLessThan(Math.PI - 0.15);
  });

  it("mirrors to the other side and leaves a design that already shows the handle alone", () => {
    expect(mugStillTurn(-0.1, peek, arc).slide).toBeLessThan(0);
    expect(mugStillTurn(1, peek, arc)).toEqual({ face: 1, slide: 0 });
  });

  it("a print all the way round is not moved; no handle: faced straight on", () => {
    expect(mugStillTurn(0, peek, 2 * Math.PI).slide).toBeCloseTo(0);
    expect(mugStillTurn(0, 0, arc)).toEqual({ face: 0, slide: 0 });
  });
});
