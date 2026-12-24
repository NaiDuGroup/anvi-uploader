import { describe, expect, it } from "vitest";
import {
  isNewArrival,
  parseStockPickerSortMode,
  sortPickerItems,
  STOCK_PICKER_NEW_DAYS,
  type SortablePickerItem,
} from "./stockPickerSort";

type Item = SortablePickerItem & { id: string };

function item(id: string, ru: string, stockQuantity: number, firstReceivedAt: string | null | undefined): Item {
  return { id, itemNames: { ru, ro: ru, en: ru }, stockQuantity, firstReceivedAt };
}

const ids = (items: readonly Item[]): string[] => items.map((i) => i.id);

describe("sortPickerItems", () => {
  it("puts the newest first arrival on top", () => {
    const items = [
      item("old", "Кружка белая", 10, "2026-10-28T00:00:00.000Z"),
      item("new", "Кружка KUMBO", 5, "2026-12-20T00:00:00.000Z"),
      item("mid", "Блокнот ALBA", 3, "2026-11-17T00:00:00.000Z"),
    ];
    expect(ids(sortPickerItems(items, "newest", "ru"))).toEqual(["new", "mid", "old"]);
  });

  it("moves items without stock to the end, newest first among them too", () => {
    const items = [
      item("out-new", "Ручка", 0, "2026-12-22T00:00:00.000Z"),
      item("in-old", "Кружка", 4, "2026-10-01T00:00:00.000Z"),
      item("out-old", "Блокнот", -2, "2026-09-01T00:00:00.000Z"),
      item("in-new", "Термос", 1, "2026-12-01T00:00:00.000Z"),
    ];
    expect(ids(sortPickerItems(items, "newest", "ru"))).toEqual(["in-new", "in-old", "out-new", "out-old"]);
  });

  it("puts items without a date after dated ones of the same stock group", () => {
    const items = [
      item("none", "Альфа", 5, null),
      item("undef", "Бета", 5, undefined),
      item("dated", "Яблоко", 5, "2025-01-01T00:00:00.000Z"),
      item("bad", "Вега", 5, "not a date"),
    ];
    expect(ids(sortPickerItems(items, "newest", "ru"))).toEqual(["dated", "none", "undef", "bad"]);
  });

  it("orders equal dates by name and keeps the catalog order of one item's colours", () => {
    const at = "2026-11-17T00:00:00.000Z";
    const items = [
      item("leynax-red", "Блокнот LEYNAX", 2, at),
      item("alba", "Блокнот ALBA", 2, at),
      item("leynax-blue", "Блокнот LEYNAX", 2, at),
    ];
    expect(ids(sortPickerItems(items, "newest", "ru"))).toEqual(["alba", "leynax-red", "leynax-blue"]);
  });

  it("sorts by name in the UI language in «По названию», ignoring stock and dates", () => {
    const items = [
      { ...item("b", "Кружка", 0, "2026-12-20T00:00:00.000Z"), itemNames: { ru: "Кружка", ro: "Cană", en: "Mug" } },
      { ...item("a", "Блокнот", 5, "2026-01-01T00:00:00.000Z"), itemNames: { ru: "Блокнот", ro: "Agendă", en: "Notebook" } },
      { ...item("c", "Ручка 10", 5, null), itemNames: { ru: "Ручка 10", ro: "Pix 10", en: "Pen 10" } },
      { ...item("d", "Ручка 9", 5, null), itemNames: { ru: "Ручка 9", ro: "Pix 9", en: "Pen 9" } },
    ];
    expect(ids(sortPickerItems(items, "name", "ru"))).toEqual(["a", "b", "d", "c"]);
    expect(ids(sortPickerItems(items, "name", "en"))).toEqual(["b", "a", "d", "c"]);
  });

  it("does not change the input array", () => {
    const items = [item("a", "А", 1, "2026-01-01T00:00:00.000Z"), item("b", "Б", 1, "2026-02-01T00:00:00.000Z")];
    sortPickerItems(items, "newest", "ru");
    expect(ids(items)).toEqual(["a", "b"]);
  });
});

describe("isNewArrival", () => {
  const now = new Date("2026-12-24T12:00:00.000Z");
  const daysAgo = (d: number, extraMs = 0): string =>
    new Date(now.getTime() - d * 24 * 60 * 60 * 1000 - extraMs).toISOString();

  it("is new up to exactly 30 days, not a millisecond later", () => {
    expect(STOCK_PICKER_NEW_DAYS).toBe(30);
    expect(isNewArrival(item("x", "X", 1, daysAgo(0)), now)).toBe(true);
    expect(isNewArrival(item("x", "X", 1, daysAgo(30)), now)).toBe(true);
    expect(isNewArrival(item("x", "X", 1, daysAgo(30, 1)), now)).toBe(false);
    expect(isNewArrival(item("x", "X", 1, daysAgo(40)), now)).toBe(false);
  });

  it("is never new without stock or without a date", () => {
    expect(isNewArrival(item("x", "X", 0, daysAgo(1)), now)).toBe(false);
    expect(isNewArrival(item("x", "X", 3, null), now)).toBe(false);
    expect(isNewArrival(item("x", "X", 3, undefined), now)).toBe(false);
  });
});

describe("parseStockPickerSortMode", () => {
  it("defaults to newest first", () => {
    expect(parseStockPickerSortMode("name")).toBe("name");
    expect(parseStockPickerSortMode("newest")).toBe("newest");
    expect(parseStockPickerSortMode(null)).toBe("newest");
    expect(parseStockPickerSortMode("garbage")).toBe("newest");
  });
});
