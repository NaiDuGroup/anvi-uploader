import { describe, expect, it } from "vitest";
import { dropPendingPrint, readPendingPrints, savePendingPrint, type PendingFillerPrint } from "./fillerPending";

function memory(initial?: string) {
  let value: string | null = initial ?? null;
  return { getItem: () => value, setItem: (_k: string, v: string) => void (value = v) };
}
const print = (printId: string, pieces = 1, savedAt = new Date().toISOString()): PendingFillerPrint => ({
  kind: "oracal",
  savedAt,
  request: { printId, materialLabel: "ORACAL", orderLineIds: ["l"], tileIds: ["l::1"], items: [{ designId: "d", pieces }] },
});

describe("pending filler prints", () => {
  it("replaces a print downloaded again, drops a counted one", () => {
    const store = memory();
    savePendingPrint(print("a"), store);
    savePendingPrint(print("b"), store);
    savePendingPrint(print("a", 5), store);
    expect(readPendingPrints(store).map((p) => [p.request.printId, p.request.items[0]!.pieces])).toEqual([["a", 5], ["b", 1]]);
    expect(dropPendingPrint("a", store).map((p) => p.request.printId)).toEqual(["b"]);
  });

  it("forgets old records and survives broken or missing storage", () => {
    const store = memory(JSON.stringify([print("old", 1, "2020-01-01T00:00:00Z"), print("new"), { nonsense: 1 }]));
    expect(readPendingPrints(store).map((p) => p.request.printId)).toEqual(["new"]);
    expect(readPendingPrints(memory("{oops"))).toEqual([]);
    expect(readPendingPrints(null)).toEqual([]);
  });
});
