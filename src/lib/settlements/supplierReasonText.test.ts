import { describe, expect, it } from "vitest";
import { supplierReasonText } from "./supplierReasonText";
import { statementNameText } from "@/lib/maibApi/statementName";

describe("supplier suggestion reasons in RO / EN (A-5 / B-11)", () => {
  it("keeps Russian as stored", () => {
    const r = "Номер EBE000484651 указан в назначении платежа; сумма совпадает";
    expect(supplierReasonText(r, "ru")).toBe(r);
  });

  it("translates every stored template part by part", () => {
    expect(supplierReasonText("Номер EBE000484651 указан в назначении платежа; сумма совпадает", "ro")).toBe(
      "Numărul EBE000484651 e indicat în destinația plății; suma coincide",
    );
    expect(supplierReasonText("Сумма совпадает с фактурой EBN000025614, единственной в окне −10…+60 дней", "ro")).toBe(
      "Suma coincide cu factura EBN000025614, singura în intervalul −10…+60 zile",
    );
    expect(supplierReasonText("По очереди: самая ранняя неоплаченная фактура 12/45", "ro")).toBe(
      "La rând: cea mai veche factură neachitată, 12/45",
    );
    expect(supplierReasonText("Платёж равен сумме 2 фактур: EBA1, EBA2", "en")).toBe("The payment equals 2 invoices: EBA1, EBA2");
    expect(
      supplierReasonText("Номер EBD0003528… (обрезан) указан в назначении → EBD000352804; сумма совпадает; дата «din» совпадает с датой фактуры", "ro"),
    ).toBe("Numărul EBD0003528… (trunchiat) e indicat în destinație → EBD000352804; suma coincide; data «din» coincide cu data facturii");
    expect(supplierReasonText("Номер EBD0003… (обрезан) подходит к 2 фактурам; выбрана EBD000352804 по сумме", "ro")).toBe(
      "Numărul EBD0003… (trunchiat) se potrivește cu 2 facturi; aleasă EBD000352804 după sumă",
    );
    expect(supplierReasonText("Связано вручную", "ro")).toBe("Legat manual");
    expect(supplierReasonText("что-то новое", "ro")).toBe("что-то новое");
  });

  it("maib API statement name in RO / EN", () => {
    expect(statementNameText("maib API · карта 22585325901 · 17.12–24.12.2026", "ro")).toBe("maib API · card 22585325901 · 17.12–24.12.2026");
    expect(statementNameText("maib API · история · 2258 · 01.01–31.01.2026", "en")).toBe("maib API · history · 2258 · 01.01–31.01.2026");
    expect(statementNameText("maib API · карта 2258 · 1.12", "ru")).toBe("maib API · карта 2258 · 1.12");
    expect(statementNameText("extras карта.xlsx", "ro")).toBe("extras карта.xlsx");
  });
});
