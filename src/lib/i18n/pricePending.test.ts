import { describe, expect, it } from "vitest";
import { en } from "./en";
import { ro } from "./ro";
import { ru } from "./ru";

describe("client card tile «Неоплаченных заказов»: total with the unpriced split", () => {
  it.each([
    ["ru", ru, "2, из них без цены: 1"],
    ["ro", ro, "2, dintre care fără preț: 1"],
    ["en", en, "2, without a price: 1"],
  ] as const)("%s", (_lang, t, text) => {
    expect(t.pricePending.unpaidSplit(2, 1)).toBe(text);
  });
});
