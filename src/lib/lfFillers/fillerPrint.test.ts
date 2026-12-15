import { describe, expect, it } from "vitest";
import { confirmFillerPrint, fillerLayoutKey, resolvePrintItems, type PrintDesignRow } from "./fillerPrint";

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
    expect(resolvePrintItems("photo", [{ designId: "a", pieces: 1 }], [row("a")])).toMatchObject({ ok: false, error: "design_wrong_material" });
    expect(resolvePrintItems("photo", [{ designId: "p", pieces: 2 }], [row("p", "photo")])).toMatchObject({ ok: true });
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

describe("confirmFillerPrint: the same print sent twice at once", () => {
  it("the click that finds the other one's print already saved answers with it, not «already printed»", async () => {
    const printId = "p-1";
    const saved = {
      id: printId,
      pieces: 2,
      areaM2: 0.252,
      createdAt: new Date("2026-12-15T00:00:00Z"),
      createdByName: "op",
      items: [{ designId: "d1", title: "IT", pieces: 2, design: { onShelf: 2, stockLimit: 3 } }],
    };
    // The other click commits between this one's first look and its «same layout?» look.
    let looks = 0;
    const prisma = {
      lfFillerDesign: { findMany: async () => [{ id: "d1", title: "IT", materialKind: "canvas", widthCm: 30, heightCm: 42 }] },
      lfFillerPrint: {
        findUnique: async () => (looks++ === 0 ? null : saved),
        findFirst: async () => saved,
      },
      $transaction: async () => {
        throw new Error("must not count again");
      },
    } as unknown as Parameters<typeof confirmFillerPrint>[0];
    const r = await confirmFillerPrint(
      prisma,
      { printId, materialLabel: "Panza din bumbac", orderLineIds: ["l"], tileIds: ["l::1"], items: [{ designId: "d1", pieces: 2 }] },
      { id: "u", name: "op" },
    );
    expect(r).toMatchObject({ ok: true, result: { printId, alreadyCounted: true, pieces: 2 } });
  });
});
