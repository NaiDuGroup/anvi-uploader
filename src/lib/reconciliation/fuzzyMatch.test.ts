import { describe, it, expect } from "vitest";
import {
  companyNamesMatch,
  feeShortfallCents,
  feeToleranceCents,
  findPaymentCombinations,
  foreignComboVerdict,
  formatLei,
  isMoldovanIdno,
  nameSearchWords,
  normalizeCompanyName,
  unambiguousCombos,
  windowPayments,
  type ComboInvoice,
  type ComboPayment,
  fuzzyReasonText,
} from "./fuzzyMatch";

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const pay = (id: string, lei: number, date: string): ComboPayment => ({
  id,
  amountCents: Math.round(lei * 100),
  bookingDate: day(date),
});
const inv = (id: string, lei: number, date: string): ComboInvoice => ({
  id,
  targetCents: Math.round(lei * 100),
  totalCents: Math.round(lei * 100),
  issueDate: day(date),
});

describe("isMoldovanIdno", () => {
  it("13 digits only", () => {
    expect(isMoldovanIdno("1019600052466")).toBe(true);
    expect(isMoldovanIdno(" 1019600052466 ")).toBe(true);
    expect(isMoldovanIdno("63128")).toBe(false);
    expect(isMoldovanIdno("DE80501900006000353700")).toBe(false);
    expect(isMoldovanIdno(null)).toBe(false);
    expect(isMoldovanIdno("")).toBe(false);
  });
});

describe("normalizeCompanyName", () => {
  it("strips the IBAN, the legal form and the case", () => {
    expect(normalizeCompanyName("DE80501900006000353700 WP Logistik GmbH")).toBe("WPLOGISTIK");
    expect(normalizeCompanyName("WP LOGISTIK gMBH")).toBe("WPLOGISTIK");
    expect(normalizeCompanyName("WP Logistik G.m.b.H.")).toBe("WPLOGISTIK");
  });

  it("handles Moldovan forms, quotes and diacritics", () => {
    expect(normalizeCompanyName('"SALT EDGE" S.R.L.')).toBe("SALTEDGE");
    expect(normalizeCompanyName("SALT EDGE S.R. L.")).toBe("SALTEDGE");
    expect(normalizeCompanyName('Î.I. "STRUC ALINA"')).toBe("STRUCALINA");
    expect(normalizeCompanyName("Ştefan Prim SRL")).toBe("STEFANPRIM");
    expect(normalizeCompanyName("Acme Ltd.")).toBe("ACME");
    expect(normalizeCompanyName("Acme LLC")).toBe("ACME");
  });

  it("drops digits glued into words (account / invoice numbers)", () => {
    expect(normalizeCompanyName("MD24AG000000022512345678 ALFA 2000 SRL")).toBe("ALFA");
  });

  it("empty input", () => {
    expect(normalizeCompanyName(null)).toBe("");
    expect(normalizeCompanyName("S.R.L.")).toBe("");
  });
});

describe("companyNamesMatch", () => {
  it("same company behind IBAN and legal-form noise", () => {
    expect(companyNamesMatch("DE80501900006000353700 WP Logistik GmbH", "WP LOGISTIK gMBH")).toBe(true);
  });

  it("bank truncation (prefix of at least 6 letters)", () => {
    expect(companyNamesMatch("WP LOGISTIK INTERNATIO", "WP Logistik International GmbH")).toBe(true);
  });

  it("different companies, and too-short names", () => {
    expect(companyNamesMatch("WP Logistik GmbH", "WP Transport GmbH")).toBe(false);
    expect(companyNamesMatch("ABC", "ABC SRL")).toBe(false);
    expect(companyNamesMatch("ABCD GmbH", "ABCDE SRL")).toBe(false);
  });

  it("search words: longest identifying words", () => {
    expect(nameSearchWords("DE80501900006000353700 WP Logistik GmbH")).toEqual(["LOGISTIK"]);
  });
});

describe("fee tolerance: max(1 % of the invoice, 150 lei) under, ≤ 1 ban over", () => {
  it("tolerance size", () => {
    expect(feeToleranceCents(1_919_500)).toBe(19_195); // 1 % of 19 195,00 = 191,95
    expect(feeToleranceCents(1_240_000)).toBe(15_000); // 1 % = 124 → floor 150 lei
  });

  it("just inside / just outside (big invoice: 1 %)", () => {
    expect(feeShortfallCents(1_900_305, 1_919_500)).toBe(19_195); // short 191,95
    expect(feeShortfallCents(1_900_304, 1_919_500)).toBeNull(); // short 191,96
  });

  it("just inside / just outside (small invoice: 150 lei)", () => {
    expect(feeShortfallCents(1_225_000, 1_240_000)).toBe(15_000);
    expect(feeShortfallCents(1_224_999, 1_240_000)).toBeNull();
  });

  it("over the invoice: 1 ban allowed, 2 bani not", () => {
    expect(feeShortfallCents(1_240_001, 1_240_000)).toBe(0);
    expect(feeShortfallCents(1_240_002, 1_240_000)).toBeNull();
  });

  it("WP Logistik shortfalls", () => {
    expect(feeShortfallCents(901_350 + 1_012_405, 1_919_500)).toBe(5_745);
    expect(feeShortfallCents(1_235_160, 1_240_000)).toBe(4_840);
  });

  it("Russian amount format", () => {
    expect(formatLei(5_745)).toBe("57,45");
    expect(formatLei(1_913_755)).toBe("19 137,55");
  });
});

describe("findPaymentCombinations — WP Logistik", () => {
  const payments = [
    pay("adv", 9013.5, "2026-11-26"),
    pay("final", 10124.05, "2026-12-09"),
    pay("p130", 12351.6, "2026-12-09"),
  ];
  const invoices = [inv("EBP000110680", 19195, "2026-12-07"), inv("EBP000110837", 12400, "2026-12-07")];

  it("advance + final payment → 110680, short 57,45; one payment → 110837, short 48,40", () => {
    const all = findPaymentCombinations({ payments, invoices, mode: "fee" });
    expect(all).toEqual([
      { invoiceId: "EBP000110680", paymentIds: ["adv", "final"], sumCents: 1_913_755, shortfallCents: 5_745 },
      { invoiceId: "EBP000110837", paymentIds: ["p130"], sumCents: 1_235_160, shortfallCents: 4_840 },
    ]);
  });

  it("mustInclude keeps only combinations with that payment", () => {
    const forAdv = findPaymentCombinations({ payments, invoices, mode: "fee", mustInclude: "adv" });
    expect(forAdv.map((c) => c.invoiceId)).toEqual(["EBP000110680"]);
    const forP130 = findPaymentCombinations({ payments, invoices, mode: "fee", mustInclude: "p130" });
    expect(forP130.map((c) => c.invoiceId)).toEqual(["EBP000110837"]);
  });

  it("exact mode finds nothing for the short foreign transfers", () => {
    expect(findPaymentCombinations({ payments, invoices, mode: "exact" })).toEqual([]);
  });

  it("reasons and confidences stay below the auto-apply threshold", () => {
    const [pair, single] = findPaymentCombinations({ payments, invoices, mode: "fee" });
    const a = foreignComboVerdict(pair);
    expect(a.reason.code).toBe("foreign_name_combo_fee");
    expect(a.reason.label).toBe(
      "Иностранный плательщик: совпало название. Два платежа вместе дают сумму фактуры, сумма меньше на 57,45 (комиссия банка)",
    );
    expect(a.confidence).toBeLessThan(60);
    const b = foreignComboVerdict(single);
    expect(b.reason.code).toBe("foreign_name_fee");
    expect(b.reason.label).toBe("Иностранный плательщик: совпало название, сумма меньше на 48,40 (комиссия банка)");
    // RO / EN texts for the same reason (QA #15).
    expect(fuzzyReasonText(b.reason, "ro")).toBe("Plătitor străin: coincide numele, suma e mai mică cu 48,40 (comision bancar)");
    expect(fuzzyReasonText(b.reason, "ru")).toBe(b.reason.label);
    expect(b.confidence).toBeLessThan(60);
  });
});

describe("combination search bounds", () => {
  it("window: 30 days before to 90 days after the invoice", () => {
    const invoice = inv("I", 300, "2026-06-01");
    const inside = [pay("a", 100, "2026-05-02"), pay("b", 200, "2026-08-30")];
    expect(findPaymentCombinations({ payments: inside, invoices: [invoice], mode: "exact" })).toHaveLength(1);
    const tooEarly = [pay("a", 100, "2026-05-01"), pay("b", 200, "2026-06-10")];
    expect(findPaymentCombinations({ payments: tooEarly, invoices: [invoice], mode: "exact" })).toEqual([]);
    const tooLate = [pay("a", 100, "2026-06-10"), pay("b", 200, "2026-08-31")];
    expect(findPaymentCombinations({ payments: tooLate, invoices: [invoice], mode: "exact" })).toEqual([]);
  });

  it("at most 3 payments in a combination", () => {
    const payments = [1, 2, 3, 4].map((n) => pay(`p${n}`, 100, "2026-06-0" + n));
    const invoices = [inv("I3", 300, "2026-06-01"), inv("I4", 400, "2026-06-01")];
    const found = findPaymentCombinations({ payments, invoices, mode: "exact" });
    expect(found.every((c) => c.invoiceId === "I3")).toBe(true);
    expect(found).toHaveLength(4); // C(4,3)
  });

  it("at most 12 payments per invoice, the closest to its date", () => {
    // 20 payments of 1 leu; the 12 closest to the invoice are 01..12 June.
    const payments = Array.from({ length: 20 }, (_, i) =>
      pay(`p${i + 1}`, 1, `2026-06-${String(i + 1).padStart(2, "0")}`),
    );
    const kept = windowPayments(payments, day("2026-06-01"));
    expect(kept.map((p) => p.id)).toEqual(Array.from({ length: 12 }, (_, i) => `p${i + 1}`));
    const found = findPaymentCombinations({
      payments,
      invoices: [inv("I", 3, "2026-06-01")],
      mode: "exact",
    });
    expect(found).toHaveLength(220); // C(12,3), none with p13..p20
    expect(found.some((c) => c.paymentIds.includes("p13"))).toBe(false);
  });

  it("mustInclude survives the cap", () => {
    const payments = Array.from({ length: 20 }, (_, i) =>
      pay(`p${i + 1}`, 1, `2026-06-${String(i + 1).padStart(2, "0")}`),
    );
    const kept = windowPayments(payments, day("2026-06-01"), 12, "p20");
    expect(kept).toHaveLength(12);
    expect(kept.some((p) => p.id === "p20")).toBe(true);
  });
});

describe("exact IDNO combinations", () => {
  it("two payments that add up exactly → one unambiguous combination", () => {
    const payments = [pay("a", 1000, "2026-03-01"), pay("b", 1500, "2026-03-20")];
    const invoices = [inv("I", 2500, "2026-03-05")];
    const all = findPaymentCombinations({ payments, invoices, mode: "exact", minSize: 2 });
    expect(all).toEqual([{ invoiceId: "I", paymentIds: ["a", "b"], sumCents: 250_000, shortfallCents: 0 }]);
    expect(unambiguousCombos(all)).toEqual(all);
  });

  it("a payment in two readings is ambiguous", () => {
    const payments = [pay("a", 1000, "2026-03-01"), pay("b", 1500, "2026-03-20"), pay("c", 1500, "2026-03-21")];
    const invoices = [inv("I", 2500, "2026-03-05")];
    const all = findPaymentCombinations({ payments, invoices, mode: "exact", minSize: 2 });
    expect(all).toHaveLength(2);
    expect(unambiguousCombos(all)).toEqual([]);
  });

  it("a near amount is never fee-tolerant in exact mode (Moldovan IDNO payer)", () => {
    const payments = [pay("a", 1000, "2026-03-01"), pay("b", 1450, "2026-03-20")];
    const invoices = [inv("I", 2500, "2026-03-05")];
    expect(findPaymentCombinations({ payments, invoices, mode: "exact", minSize: 2 })).toEqual([]);
    // The same sum would pass the foreign fee tolerance (50 lei short of 150).
    expect(findPaymentCombinations({ payments, invoices, mode: "fee", minSize: 2 })).toHaveLength(1);
  });
});
