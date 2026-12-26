import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { getPaperInvoiceLabels, paperErrorText } from "./paperInvoiceLabels";
import { ACCOUNTANT_READ_ONLY_ERROR } from "@/lib/accountantAccess";

describe("paper invoice texts (A-5 / B-11)", () => {
  it("the form and the server errors speak the interface language", () => {
    const ro = getPaperInvoiceLabels("ro");
    expect(ro.add.label).toBe("Adaugă o factură pe hârtie");
    expect(paperErrorText(ro, { error: "future_day", message: "Дата не может быть позже сегодняшнего дня" }, 400)).toBe(
      "Data nu poate fi după ziua de azi",
    );
    expect(paperErrorText(getPaperInvoiceLabels("ru"), { error: "duplicate", message: "x" }, 409)).toBe("Похоже, такая накладная уже есть");
    expect(paperErrorText(getPaperInvoiceLabels("en"), null, 500)).toBe("Could not save the invoice");
  });

  it("a 403 for the accountant keeps the Russian read-only text", () => {
    expect(paperErrorText(getPaperInvoiceLabels("ro"), { error: ACCOUNTANT_READ_ONLY_ERROR }, 403)).toBe(ACCOUNTANT_READ_ONLY_ERROR);
    expect(paperErrorText(getPaperInvoiceLabels("ru"), {}, 403)).toBe("Нет прав на это действие");
  });

  it("no Cyrillic left in the RO / EN tables", () => {
    for (const locale of ["ro", "en"] as const) {
      const L = getPaperInvoiceLabels(locale);
      const flat = JSON.stringify(L, (_k, v) => (typeof v === "function" ? (_k === "lock" ? v(["X"]) : v("X", "Y", "Z", "W")) : v));
      expect(flat).not.toMatch(/[А-Яа-яЁё]/);
    }
  });
});
