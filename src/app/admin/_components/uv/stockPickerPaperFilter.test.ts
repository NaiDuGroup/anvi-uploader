import { describe, expect, it } from "vitest";
import { filterByPaperKind, pickerPaperChips } from "./stockPickerPaperFilter";

const nb = (id: string, paperKind?: "ruled" | "squared" | "dated") => ({ id, paperKind });

describe("pickerPaperChips", () => {
  it("lists «Все» then Клетка · Линейка · Датированные with counts", () => {
    const items = [nb("a", "ruled"), nb("b", "squared"), nb("c", "ruled"), nb("d", "dated")];
    expect(pickerPaperChips(items)).toEqual([
      { kind: null, count: 4 },
      { kind: "squared", count: 1 },
      { kind: "ruled", count: 2 },
      { kind: "dated", count: 1 },
    ]);
  });

  it("hides kinds without items", () => {
    expect(pickerPaperChips([nb("a", "ruled"), nb("b", "dated")]).map((c) => c.kind)).toEqual([null, "ruled", "dated"]);
  });

  it("shows nothing when there is only one kind (or none)", () => {
    expect(pickerPaperChips([nb("a", "ruled"), nb("b", "ruled")])).toEqual([]);
    expect(pickerPaperChips([nb("a"), nb("b")])).toEqual([]);
    expect(pickerPaperChips([])).toEqual([]);
  });
});

describe("filterByPaperKind", () => {
  const items = [nb("a", "ruled"), nb("b", "squared"), nb("c", "dated"), nb("d", "squared")];

  it("keeps every item for «Все»", () => {
    expect(filterByPaperKind(items, null).map((i) => i.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("keeps only the chosen paper kind, in order", () => {
    expect(filterByPaperKind(items, "squared").map((i) => i.id)).toEqual(["b", "d"]);
    expect(filterByPaperKind(items, "dated").map((i) => i.id)).toEqual(["c"]);
  });
});
