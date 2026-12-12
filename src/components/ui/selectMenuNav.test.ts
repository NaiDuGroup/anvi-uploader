import { describe, expect, it } from "vitest";
import { moveActiveIndex, nextEnabledIndex, typeaheadIndex, type SelectNavOption } from "./selectMenuNav";

const opts = (...labels: string[]): SelectNavOption[] => labels.map((label) => ({ label }));

describe("moveActiveIndex", () => {
  const list: SelectNavOption[] = [{ label: "a", disabled: true }, { label: "b" }, { label: "c", disabled: true }, { label: "d" }];

  it("skips disabled options and stops at the ends", () => {
    expect(moveActiveIndex(list, 1, "next")).toBe(3);
    expect(moveActiveIndex(list, 3, "next")).toBe(3);
    expect(moveActiveIndex(list, 3, "prev")).toBe(1);
    expect(moveActiveIndex(list, 1, "prev")).toBe(1);
    expect(moveActiveIndex(list, 3, "first")).toBe(1);
    expect(moveActiveIndex(list, 1, "last")).toBe(3);
  });

  it("starts from either end when nothing is highlighted", () => {
    expect(moveActiveIndex(list, -1, "next")).toBe(1);
    expect(moveActiveIndex(list, -1, "prev")).toBe(3);
  });

  it("pages by ten and lands on an enabled option", () => {
    const long = opts(...Array.from({ length: 25 }, (_, i) => String(i)));
    expect(moveActiveIndex(long, 2, "pageDown")).toBe(12);
    expect(moveActiveIndex(long, 20, "pageDown")).toBe(24);
    expect(moveActiveIndex(long, 5, "pageUp")).toBe(0);
    long[12]!.disabled = true;
    expect(moveActiveIndex(long, 2, "pageDown")).toBe(11);
  });

  it("handles an empty list", () => {
    expect(moveActiveIndex([], -1, "next")).toBe(-1);
    expect(nextEnabledIndex([], 0, 1)).toBe(-1);
  });
});

describe("typeaheadIndex", () => {
  const list = opts("Alb-negru", "Color", "Carton", "Față", "Față-verso");

  it("walks through options with the same first letter", () => {
    expect(typeaheadIndex(list, 0, "c")).toBe(1);
    expect(typeaheadIndex(list, 1, "cc")).toBe(2);
    expect(typeaheadIndex(list, 2, "ccc")).toBe(1);
  });

  it("narrows by several letters from the current option", () => {
    expect(typeaheadIndex(list, 1, "ca")).toBe(2);
    expect(typeaheadIndex(list, 3, "fata")).toBe(3);
    expect(typeaheadIndex(list, 3, "fata-")).toBe(4);
  });

  it("ignores case and diacritics, skips disabled, reports no match", () => {
    expect(typeaheadIndex(list, 0, "FAȚ")).toBe(3);
    expect(typeaheadIndex([{ label: "Da", disabled: true }, { label: "Dublu" }], -1, "d")).toBe(1);
    expect(typeaheadIndex(list, 0, "z")).toBe(-1);
    expect(typeaheadIndex(opts("10×15", "13×18"), 0, "13")).toBe(1);
  });
});
