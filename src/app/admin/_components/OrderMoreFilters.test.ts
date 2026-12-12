import { describe, expect, it } from "vitest";
import { ru } from "@/lib/i18n/ru";
import { ORDER_TYPE_FILTER_VALUES, type OrderTypeFilterValue } from "@/lib/orderExtraFilterParams";
import { orderTypeFilterLabel, TYPE_MENU_ORDER } from "./OrderMoreFilters";

describe("«Ещё фильтры» → «Тип» menu", () => {
  /** Types the filter accepts but the menu leaves out on purpose (none today). */
  const LEFT_OUT: readonly OrderTypeFilterValue[] = [];

  it("offers every filterable type once", () => {
    expect([...TYPE_MENU_ORDER, ...LEFT_OUT].sort()).toEqual([...ORDER_TYPE_FILTER_VALUES].sort());
  });

  it("names «Другое изделие»; every label is set and different", () => {
    expect(orderTypeFilterLabel("custom_item", ru)).toBe("Другое изделие");
    const labels = TYPE_MENU_ORDER.map((v) => orderTypeFilterLabel(v, ru));
    expect(labels.every(Boolean)).toBe(true);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
