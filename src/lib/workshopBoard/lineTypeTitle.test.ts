import { describe, expect, it } from "vitest";
import { ru } from "@/lib/i18n/ru";
import { boardLineTypeTitle } from "./lineTypeTitle";
import type { LineFacts } from "./types";

const uv = (over: Record<string, unknown>): LineFacts =>
  ({ kind: "uv", data: { source: "stock", quantity: 1, zones: [], ...over } }) as unknown as LineFacts;

describe("boardLineTypeTitle («Весь заказ»)", () => {
  it("UV-DTF notebook and mug say so, like the order card heading", () => {
    const nb = { kind: "notebook", data: { sku: "LEYNAX", transfer: true, quantity: 1 } } as unknown as LineFacts;
    expect(boardLineTypeTitle("notebook", nb, ru)).toEqual({ key: "notebook", label: "Блокнот · UV-DTF" });
    expect(boardLineTypeTitle("uv_print", uv({ transfer: true, categoryCode: "mugs" }), ru)).toEqual({
      key: "mug",
      label: "Кружка · UV-DTF",
    });
    expect(boardLineTypeTitle("uv_print", uv({ transfer: true, source: "stickers" }), ru)?.key).toBe("uv_dtf");
  });

  it("other lines keep their type label", () => {
    const nb = { kind: "notebook", data: { sku: "NB", quantity: 1 } } as unknown as LineFacts;
    expect(boardLineTypeTitle("notebook", nb, ru)).toEqual({ key: "notebook", label: "Блокнот" });
    expect(boardLineTypeTitle("uv_print", uv({ categoryCode: "mugs" }), ru)?.key).toBe("uv_print");
    expect(boardLineTypeTitle("notebook", null, ru)?.label).toBe("Блокнот");
    expect(boardLineTypeTitle("bogus", null, ru)).toBeNull();
  });
});
