import { describe, expect, it, vi } from "vitest";
import { canDraw3d } from "./webgl";

type Canvas = Pick<HTMLCanvasElement, "getContext">;
const canvas = (getContext: (kind: string) => unknown) => () => ({ getContext }) as unknown as Canvas;

describe("canDraw3d", () => {
  it("needs a WebGL 2 context and gives the test one back", () => {
    const loseContext = vi.fn();
    const asked: string[] = [];
    expect(canDraw3d(canvas((k) => (asked.push(k), { getExtension: () => ({ loseContext }) })))).toBe(true);
    expect(asked).toEqual(["webgl2"]);
    expect(loseContext).toHaveBeenCalledOnce();
  });
  it("is false when the browser gives none or throws", () => {
    expect(canDraw3d(canvas(() => null))).toBe(false);
    expect(canDraw3d(canvas(() => { throw new Error("blocked"); }))).toBe(false);
  });
});
