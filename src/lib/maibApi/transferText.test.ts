import { describe, expect, it } from "vitest";
import {
  beneficiaryName,
  BENEFICIARY_NAME_MAX,
  checkTransferText,
  cutText,
  disallowedChars,
  invoicePurpose,
  PURPOSE_MAX,
  toTransferText,
} from "./transferText";

describe("transliteration into the bank's character set", () => {
  it("Russian / Cyrillic → Latin (Romanian style)", () => {
    expect(toTransferText("Оплата по счёту")).toBe("Oplata po sciiotu");
    expect(toTransferText("Щука Шишкин Цех Чай Юла Яма Ёж")).toBe("Șciuka Șișkin Țeh Ciai Iula Iama Ioj");
    expect(toTransferText("съезд объём")).toBe("sezd obiom");
  });

  it("quotes, dashes, № and other symbols", () => {
    expect(toTransferText("I.M. «TEX-PLAST GRUP» S.R.L.")).toBe('I.M. "TEX-PLAST GRUP" S.R.L.');
    expect(toTransferText("Factura № 12 — avans 50% + TVA")).toBe("Factura nr. 12 - avans 50 la suta TVA");
    expect(toTransferText("O’Brien_Co @ 2026!")).toBe("O'Brien-Co 2026.");
    expect(toTransferText("A&B (test); x/y: 'z'")).toBe("A&B (test); x/y: 'z'");
  });

  it("Romanian letters stay; cedilla forms become comma-below; other diacritics lose the mark", () => {
    expect(toTransferText("Ăă Ââ Îî Șș Țț")).toBe("Ăă Ââ Îî Șș Țț");
    expect(toTransferText("Ştefan Ţară")).toBe("Ștefan Țară");
    expect(toTransferText("Café Müller")).toBe("Cafe Muller");
    expect(toTransferText("emoji 😀 ok")).toBe("emoji ok");
  });

  it("result contains only allowed characters", () => {
    const messy = "ООО «Ромашка» №5 — 100% ✓ ~ ^ $ € \t\n end";
    const out = toTransferText(messy);
    expect(disallowedChars(out)).toEqual([]);
  });
});

describe("checks", () => {
  it("finds bad characters, empty text and length", () => {
    expect(disallowedChars("Plata № 5 «x»")).toEqual(["№", "«", "»"]);
    expect(checkTransferText("ok", 10)).toEqual([]);
    expect(checkTransferText("  ", 10)).toEqual(["empty"]);
    expect(checkTransferText("x".repeat(421), PURPOSE_MAX)).toEqual(["too_long"]);
    expect(checkTransferText("x".repeat(420), PURPOSE_MAX)).toEqual([]);
    expect(checkTransferText("Оплата", PURPOSE_MAX)).toEqual(["bad_chars"]);
  });

  it("names are cut to 146 (150 with the bank's «(R) » prefix)", () => {
    expect(BENEFICIARY_NAME_MAX).toBe(146);
    const long = `SRL ${"Foarte lung nume ".repeat(20)}`;
    expect(Array.from(beneficiaryName(long)).length).toBeLessThanOrEqual(146);
    expect(beneficiaryName("ООО «Полиграф»")).toBe('OOO "Poligraf"');
    expect(cutText("abc def", 5)).toBe("abc");
  });
});

describe("purpose text", () => {
  it("Romanian, Latin, invoice numbers with dates", () => {
    expect(invoicePurpose([{ document: "EBF000580839", issueDate: "2026-02-19T00:00:00.000Z" }])).toBe(
      "Plata pentru factura EBF000580839 din 19.02.2026",
    );
    expect(
      invoicePurpose(
        [
          { document: "EBF000580839", issueDate: "2026-02-19T00:00:00.000Z" },
          { document: "EBF000640800", issueDate: "2026-02-23T00:00:00.000Z" },
        ],
        "TVA 20",
      ),
    ).toBe("Plata pentru facturile EBF000580839 din 19.02.2026, EBF000640800 din 23.02.2026 TVA 20");
  });

  it("never longer than 420: the tail says how many are left out", () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ document: `EBF0005808${String(i).padStart(2, "0")}`, issueDate: "2026-02-19" }));
    const text = invoicePurpose(many, "TVA 20");
    expect(Array.from(text).length).toBeLessThanOrEqual(PURPOSE_MAX);
    expect(text).toMatch(/si inca \d+ facturi TVA 20$/);
    expect(disallowedChars(text)).toEqual([]);
  });
});
