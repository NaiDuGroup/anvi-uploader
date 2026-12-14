import { describe, expect, it } from "vitest";
import { lfFillersEn } from "./en";
import { lfFillersRo } from "./ro";
import { lfFillersRu } from "./ru";

describe("«Для остатков» texts", () => {
  it("count pieces in every language", () => {
    expect([1, 2, 5, 11, 21].map((n) => lfFillersRu.counted(n))).toEqual([
      "Посчитано: 1 изделие", "Посчитано: 2 изделия", "Посчитано: 5 изделий", "Посчитано: 11 изделий", "Посчитано: 21 изделие",
    ]);
    expect([1, 5, 20, 101].map((n) => lfFillersRo.counted(n))).toEqual([
      "Numărat: 1 produs", "Numărat: 5 produse", "Numărat: 20 de produse", "Numărat: 101 produse",
    ]);
    expect([1, 2].map((n) => lfFillersEn.counted(n))).toEqual(["Counted: 1 piece", "Counted: 2 pieces"]);
  });
});
