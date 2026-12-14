import { describe, expect, it } from "vitest";
import { fillerLayoutKey, resolvePrintItems, type PrintDesignRow } from "./fillerPrint";

const row = (id: string, materialKind = "oracal"): PrintDesignRow => ({ id, title: `T-${id}`, materialKind, widthCm: 20, heightCm: 10 });

describe("resolvePrintItems", () => {
  it("merges repeated designs and takes title, size and area from the database", () => {
    const res = resolvePrintItems("oracal", [{ designId: "b", pieces: 1 }, { designId: "a", pieces: 2 }, { designId: "b", pieces: 3 }], [row("a"), row("b")]);
    expect(res).toEqual({
      ok: true,
      items: [
        { designId: "a", title: "T-a", widthCm: 20, heightCm: 10, pieces: 2, areaM2: 0.04 },
        { designId: "b", title: "T-b", widthCm: 20, heightCm: 10, pieces: 4, areaM2: 0.08 },
      ],
    });
  });

  it("refuses nothing, broken counts, unknown designs and the other material", () => {
    expect(resolvePrintItems("oracal", [], [])).toMatchObject({ ok: false, error: "invalid" });
    for (const pieces of [0, -1, 1.5, NaN]) {
      expect(resolvePrintItems("oracal", [{ designId: "a", pieces }], [row("a")])).toMatchObject({ ok: false, error: "invalid" });
    }
    expect(resolvePrintItems("oracal", [{ designId: "x", pieces: 1 }], [row("a")])).toMatchObject({ ok: false, error: "design_not_found" });
    expect(resolvePrintItems("canvas", [{ designId: "a", pieces: 1 }], [row("a")])).toMatchObject({
      ok: false, error: "design_wrong_material", title: "T-a",
    });
  });
});

describe("fillerLayoutKey", () => {
  it("is the same for one layout in any order, different for another", () => {
    const key = fillerLayoutKey(["l1", "l2"], ["l1::1", "l2::1"]);
    expect(fillerLayoutKey(["l2", "l1", "l1"], ["l2::1", "l1::1"])).toBe(key);
    expect(fillerLayoutKey(["l1", "l2"], ["l1::1", "l2::1", "l2::2"])).not.toBe(key);
    expect(fillerLayoutKey(["l1"], ["cutframe::0"])).not.toBe(fillerLayoutKey(["l2"], ["cutframe::0"]));
  });
});
