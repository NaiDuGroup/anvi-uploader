import { describe, expect, it } from "vitest";
import { debtSplitLine, getBookkeepingLabels } from "./labels";

const money = (n: number) => n.toFixed(2);

describe("«из них …» under one big «Нам должны» (A-4)", () => {
  it("names the current period, prior years and unsigned like «Сегодня»", () => {
    const D = getBookkeepingLabels("ru").debtSplit;
    expect(debtSplitLine(D, money, { current: 180118.2, prior: 12085.56, unsigned: 14983, startDay: "2026-01-01" })).toBe(
      "из них с 1 января 2026: 180118.20, прошлые годы: 12085.56, не подписаны клиентом: 14983.00",
    );
    expect(debtSplitLine(D, money, { current: 100, prior: 0, unsigned: 5, startDay: null })).toBe(
      "из них текущий долг: 100.00, не подписаны клиентом: 5.00",
    );
  });

  it("nothing apart from the current debt → no line; RO words", () => {
    expect(debtSplitLine(getBookkeepingLabels("ru").debtSplit, money, { current: 100, prior: 0, unsigned: 0, startDay: "2026-01-01" })).toBe("");
    expect(debtSplitLine(getBookkeepingLabels("ro").debtSplit, money, { current: 1, prior: 2, unsigned: 0, startDay: "2026-01-01" })).toBe(
      "dintre care din 1 ianuarie 2026: 1.00, anii trecuți: 2.00",
    );
    expect(getBookkeepingLabels("ru").debtSplit.allFirms("45 фирм")).toBe("всего 45 фирм — вместе с прошлыми годами и неподписанными");
  });
});
