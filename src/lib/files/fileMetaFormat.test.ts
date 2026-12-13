import { describe, expect, it } from "vitest";
import { isThermosLayoutFile } from "./fileMetaFormat";

describe("thermos print of the Studio", () => {
  it("is told by its name: only then the staff line says which end is the lid", () => {
    expect(isThermosLayoutFile("thermos-layout-1797000000000.png")).toBe(true);
    for (const n of ["mug-layout-1797000000000.png", "logo-thermos-layout.png", "thermos.png", "", null]) expect(isThermosLayoutFile(n)).toBe(false);
  });
});
