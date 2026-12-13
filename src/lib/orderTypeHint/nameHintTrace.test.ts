import { describe, expect, it } from "vitest";
import { ro } from "@/lib/i18n/ro";
import { ru } from "@/lib/i18n/ru";
import { describeHistoryEntry, type HistoryEntry } from "@/lib/orderHistoryFormat";
import { NAME_HINTS_LEFT_ACTION, nameHintFindings, newNameHintFindings, parseNameHintFindings, type NameHintLine } from "./nameHintTrace";

const line = (name: string, over: Partial<NameHintLine> = {}): NameHintLine => ({
  productType: "paper_print",
  quantity: 1,
  fileNames: [name],
  inGiftSet: false,
  ...over,
});

const entry = (findings: unknown): HistoryEntry => ({
  id: "1",
  action: NAME_HINTS_LEFT_ACTION,
  field: null,
  oldValue: null,
  newValue: null,
  metadata: { findings },
  createdAt: "2026-12-13T10:00:00Z",
  userName: "Vera",
  userRole: "admin",
});

describe("name hints left in a saved order", () => {
  it("finds the quantity and the type, and nothing on lines that follow the name", () => {
    expect(
      nameHintFindings(
        [
          line("Vizitka 48 buc.jpg"),
          line("Vizitka 48 buc.jpg", { productType: "business_card", quantity: 48 }),
          line("A4 37 buc.jpg", { quantity: 37 }),
          line("poza.jpg"),
        ],
        null,
      ),
    ).toEqual([
      { kind: "quantity", file: "Vizitka 48 buc.jpg", named: 48 },
      { kind: "type", file: "Vizitka 48 buc.jpg", target: "business_card" },
    ]);
  });

  it("an edit tells only what it brought in", () => {
    const before = nameHintFindings([line("Vizitka 48 buc.jpg")], null);
    expect(newNameHintFindings(before, before)).toEqual([]);
    const after = nameHintFindings([line("Vizitka 48 buc.jpg"), line("A4 5 buc.jpg")], null);
    expect(newNameHintFindings(before, after)).toEqual([{ kind: "quantity", file: "A4 5 buc.jpg", named: 5 }]);
  });

  it("reads as a sentence with the files under it", () => {
    const many = Array.from({ length: 7 }, (_, i) => line(`A4 p${i} 5 buc.jpg`));
    const findings = nameHintFindings([line("Vizitka 48 buc.jpg"), ...many], null);
    const d = describeHistoryEntry(entry(findings), ru);
    expect(d.text).toBe(
      "оставил(а) 1 шт, хотя в имени файла указано больше; оставил(а) «Печать на бумаге», хотя похоже на другой тип",
    );
    expect(d.details[0]).toBe("В имени файла 48 шт, в заказе 1: Vizitka 48 buc.jpg");
    expect(d.details[5]).toBe("и ещё 3");
    expect(d.details[6]).toBe("Похоже на «Визитки»: Vizitka 48 buc.jpg");
    expect(d.details).toHaveLength(7);
  });

  it("ignores malformed metadata", () => {
    expect(parseNameHintFindings({ findings: [null, { kind: "quantity", file: "a" }, { kind: "x", file: "a" }] })).toEqual([]);
    expect(describeHistoryEntry(entry("x"), ro).text).toBe(ro.orderHistory.edited);
  });
});
