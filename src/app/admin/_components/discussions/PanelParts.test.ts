import { describe, expect, it } from "vitest";
import { firstNewId } from "./PanelParts";

const m = (id: string, at: string, orderLineId: string | null = null, isOwn = false) => ({ id, createdAt: at, orderLineId, isOwn });
const list = [m("a", "1", "l1"), m("mine", "3", null, true), m("b", "4", "l2"), m("c", "5", "l1")];

describe("where «Новое» goes", () => {
  it("above the first message newer than the last visit, never above an own one", () => {
    expect(firstNewId(list, { order: "1" })).toBe("b");
    expect(firstNewId(list, { order: "2" })).toBe("b");
    expect(firstNewId(list, { order: "5" })).toBeNull();
  });
  it("a line thread read on its own counts for its messages only", () => {
    expect(firstNewId(list, { order: null, lines: { l1: "5" } })).toBe("b");
    expect(firstNewId(list, { order: "1", lines: { l2: "4" } })).toBe("c");
  });
  it("never been here: no divider", () => {
    expect(firstNewId(list, { order: null, lines: {} })).toBeNull();
    expect(firstNewId(list, null)).toBeNull();
  });
});
