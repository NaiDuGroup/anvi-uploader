import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { parsePayAgain } from "./supplierPaymentsHttp";

describe("parsePayAgain («оплатить ещё раз»)", () => {
  it("ids only, deduplicated; anything else → none", () => {
    expect(parsePayAgain(["a", "a", "b", 3, "", "x".repeat(65)])).toEqual(["a", "b"]);
    expect(parsePayAgain(undefined)).toEqual([]);
    expect(parsePayAgain("a")).toEqual([]);
    expect(parsePayAgain({ 0: "a" })).toEqual([]);
  });
});
