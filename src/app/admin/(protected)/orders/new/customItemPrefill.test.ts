import { describe, expect, it } from "vitest";
import { customItemPrefills, type CustomItemPrefillRow } from "./customItemPrefill";

const row = (over: Partial<CustomItemPrefillRow> = {}): CustomItemPrefillRow => ({
  id: "r1",
  custom: true,
  fileName: "термос_черный.jpg",
  customItem: null,
  ...over,
});
const none = new Map<string, string | null>();

describe("customItemPrefills (name of a «Другое изделие» row from its file)", () => {
  it("fills when the type was just picked", () => {
    const before = customItemPrefills([row({ custom: false })], none);
    expect(before.fill.size).toBe(0);
    expect(customItemPrefills([row()], before.seen).fill.get("r1")).toEqual({ name: "термос черный", comment: "" });
  });

  it("fills when the file comes after the type, keeping a typed comment", () => {
    const customItem = { name: "", comment: "матовый" };
    const before = customItemPrefills([row({ fileName: null, customItem })], none);
    expect(before.fill.size).toBe(0);
    expect(customItemPrefills([row({ customItem })], before.seen).fill.get("r1")).toEqual({
      name: "термос черный",
      comment: "матовый",
    });
  });

  it("never replaces a typed name, also when the file is replaced", () => {
    const customItem = { name: "Подушка", comment: "" };
    const first = customItemPrefills([row({ customItem })], none);
    expect(first.fill.size).toBe(0);
    expect(customItemPrefills([row({ customItem, fileName: "b.jpg" })], first.seen).fill.size).toBe(0);
  });

  it("a name the user cleared stays empty while the file is the same", () => {
    const first = customItemPrefills([row()], none);
    expect(customItemPrefills([row({ customItem: { name: "", comment: "" } })], first.seen).fill.size).toBe(0);
  });
});
