import { describe, expect, it } from "vitest";
import type { PayableSupplier } from "./payables";
import {
  ACTIVE_ORDER_STATUSES,
  canCancelLocally,
  documentNumberFor,
  effectiveStatus,
  FINAL_ORDER_STATUSES,
  isPaymentDateOk,
  nextDocumentSeq,
  orderStatusFromBank,
  planPaymentOrders,
  vatTail,
  type PlanInput,
} from "./supplierPayments";

const sup = (over: Partial<PayableSupplier> = {}): PayableSupplier => ({
  idno: "1010600007382",
  name: 'I.M. "TEX-PLAST GRUP" S.R.L.',
  owed: 1600,
  invoices: [
    { id: "i1", document: "EBF000580839", issueDate: "2026-02-19T00:00:00.000Z", total: 1000, left: 1000, toPay: 1000, days: 40, due: true },
    { id: "i2", document: "EBF000640800", issueDate: "2026-02-23T00:00:00.000Z", total: 500.5, left: 500.5, toPay: 500.5, days: 36, due: true },
  ],
  withoutInvoice: 0,
  oldestDays: 40,
  dueAmount: 1500,
  dueCount: 2,
  lastPaymentAt: null,
  bank: { iban: "MD88FT222450300000565498", bankName: "FinComBank", bic: "FTMDMD2X437" },
  ...over,
});

const base = (over: Partial<PlanInput> = {}): PlanInput => ({
  suppliers: [sup()],
  invoiceIds: ["i1", "i2"],
  inOrder: new Map(),
  activeBySupplier: new Map(),
  today: "2026-12-25",
  ...over,
});

describe("statuses", () => {
  it("bank states → ours", () => {
    expect(orderStatusFromBank("Initiated")).toBe("sent");
    expect(orderStatusFromBank("Validated")).toBe("sent");
    expect(orderStatusFromBank("RequiresAction")).toBe("waiting_signature");
    expect(orderStatusFromBank("RequiresConfirmation")).toBe("waiting_signature");
    expect(orderStatusFromBank("Processing")).toBe("processing");
    expect(orderStatusFromBank("ComplianceOnHold")).toBe("processing");
    expect(orderStatusFromBank("Succeeded")).toBe("succeeded");
    expect(orderStatusFromBank("Rejected")).toBe("rejected");
    expect(orderStatusFromBank("Failed")).toBe("failed");
    expect(orderStatusFromBank("Canceled")).toBe("canceled");
    expect(orderStatusFromBank("Expired")).toBe("expired");
    expect(orderStatusFromBank("Whatever")).toBeNull();
  });

  it("active (blocking) vs final", () => {
    expect([...ACTIVE_ORDER_STATUSES].sort()).toEqual(
      ["draft", "sending", "sent", "send_unknown", "waiting_signature", "processing", "succeeded"].sort(),
    );
    expect([...FINAL_ORDER_STATUSES].sort()).toEqual(["canceled", "expired", "failed", "failed_validation", "rejected", "succeeded"].sort());
  });

  it("a stuck «sending» reads as unknown; only unknown / stuck drafts may be cancelled locally", () => {
    const now = new Date("2026-12-25T12:00:00Z");
    const old = new Date("2026-12-25T11:00:00Z");
    expect(effectiveStatus({ status: "sending", createdAt: old, sentAt: old }, now)).toBe("send_unknown");
    expect(effectiveStatus({ status: "sending", createdAt: now, sentAt: now }, now)).toBe("sending");
    expect(canCancelLocally({ status: "send_unknown", createdAt: old, sentAt: old }, now)).toBe(true);
    expect(canCancelLocally({ status: "sending", createdAt: old, sentAt: old }, now)).toBe(true);
    expect(canCancelLocally({ status: "draft", createdAt: old, sentAt: null }, now)).toBe(true);
    expect(canCancelLocally({ status: "draft", createdAt: now, sentAt: null }, now)).toBe(false);
    for (const s of ["sent", "waiting_signature", "processing", "succeeded", "failed_validation"]) {
      expect(canCancelLocally({ status: s, createdAt: old, sentAt: old }, now), s).toBe(false);
    }
  });
});

describe("document numbers", () => {
  it("YYMMDD + 3-digit counter, digits only, ≤ 12", () => {
    expect(documentNumberFor("2026-12-25", 1)).toBe("261225001");
    expect(nextDocumentSeq(["261225001", "261225007", "261224099", "794"], "2026-12-25")).toBe(8);
    expect(nextDocumentSeq([], "2026-12-25")).toBe(1);
    expect(() => documentNumberFor("2026-12-25", 1000)).toThrow();
  });
});

describe("plan (server recomputation)", () => {
  it("one order per supplier, amount = Σ unpaid parts, BIC from the XML head office", () => {
    const plan = planPaymentOrders(base());
    expect(plan.rows).toHaveLength(1);
    const r = plan.rows[0]!;
    expect(r.amount).toBe(1500.5);
    expect(r.bic).toBe("FTMDMD2X");
    expect(r.bicSource).toBe("xml");
    expect(r.purpose).toBe("Plata pentru facturile EBF000580839 din 19.02.2026, EBF000640800 din 23.02.2026");
    expect(r.paymentType).toBe("NORMAL");
    expect(r.paymentDate).toBe("2026-12-25");
    expect(plan.blocked).toBe(false);
  });

  it("ignores amounts / IBAN / BIC / name sent by the browser", () => {
    const evil = {
      idno: "1010600007382",
      amount: 1,
      amountCents: 100,
      iban: "MD24AG000000022515244995",
      bic: "AGRNMD2X",
      beneficiaryName: "Somebody Else",
      purpose: "Plata",
    } as unknown as NonNullable<PlanInput["choices"]>[number];
    const r = planPaymentOrders(base({ choices: [evil] })).rows[0]!;
    expect(r.amount).toBe(1500.5);
    expect(r.iban).toBe("MD88FT222450300000565498");
    expect(r.bic).toBe("FTMDMD2X");
    expect(r.beneficiaryName).toBe('I.M. "TEX-PLAST GRUP" S.R.L.');
    expect(r.purpose).toBe("Plata");
  });

  it("an invoice already in an active order blocks the row (no second order for it)", () => {
    const inOrder = new Map([["i2", { orderId: "o1", status: "waiting_signature", documentNumber: "261224001" }]]);
    const plan = planPaymentOrders(base({ inOrder }));
    expect(plan.blocked).toBe(true);
    expect(plan.rows[0]!.warnings).toContainEqual({ code: "in_order", blocking: true, documents: ["EBF000640800"] });
  });

  it("owed less than selected: warning with both numbers; «по балансу» pays the balance", () => {
    const s = sup({ owed: 1200 });
    const plan = planPaymentOrders(base({ suppliers: [s] }));
    expect(plan.rows[0]!.warnings).toContainEqual({ code: "owed_less", blocking: false, owed: 1200, selected: 1500.5 });
    // Default: not more than the balance; «по фактурам» when chosen.
    expect(plan.rows[0]!.amount).toBe(1200);
    expect(plan.rows[0]!.amountMode).toBe("balance");
    const byInvoices = planPaymentOrders(base({ suppliers: [s], choices: [{ idno: s.idno, amountMode: "invoices" }] }));
    expect(byInvoices.rows[0]!.amount).toBe(1500.5);
    // Amounts already in active orders of this supplier lower what the balance allows.
    const withActive = planPaymentOrders(base({ suppliers: [sup()], activeBySupplier: new Map([["1010600007382", 1000]]) }));
    expect(withActive.rows[0]!.available).toBe(600);
  });

  it("amount = «к оплате» shown for the selected invoices, not the whole firm balance (PRINTERRA, QA #11)", () => {
    // Owed 4 444,75: the newest invoice takes 1 743,00, the oldest shows «2 701,75 из 5 048,75».
    const s = sup({
      owed: 4444.75,
      invoices: [
        { id: "old", document: "EBF000980637", issueDate: "2026-03-01T00:00:00.000Z", total: 5048.75, left: 5048.75, toPay: 2701.75, days: 60, due: true },
        { id: "new", document: "EBG000000001", issueDate: "2026-04-01T00:00:00.000Z", total: 1743, left: 1743, toPay: 1743, days: 30, due: false },
      ],
    });
    const only = planPaymentOrders(base({ suppliers: [s], invoiceIds: ["old"] })).rows[0]!;
    expect(only.amount).toBe(2701.75);
    expect(only.amountMode).toBe("balance");
    expect(only.warnings).toContainEqual({ code: "owed_less", blocking: false, owed: 2701.75, selected: 5048.75 });
    // Both selected: the whole balance.
    expect(planPaymentOrders(base({ suppliers: [s], invoiceIds: ["old", "new"] })).rows[0]!.amount).toBe(4444.75);
  });

  it("no IBAN / bad IBAN / unknown BIC / zero amount block the row", () => {
    const codes = (s: PayableSupplier) => planPaymentOrders(base({ suppliers: [s] })).rows[0]!.warnings.filter((w) => w.blocking).map((w) => w.code);
    expect(codes(sup({ bank: null }))).toEqual(["no_iban"]);
    expect(codes(sup({ bank: { iban: "MD88FT222450300000565499", bankName: null, bic: null } }))).toEqual(["iban_invalid"]);
    expect(codes(sup({ bank: { iban: "MD24ZZ000000022515244995", bankName: null, bic: null } }))).toEqual(
      expect.arrayContaining(["bic_unknown"]),
    );
    expect(codes(sup({ invoices: sup().invoices.map((i) => ({ ...i, left: 0 })) }))).toEqual(["amount_zero"]);
  });

  it("a manual BIC unblocks an unknown bank code", () => {
    const s = sup({ bank: { iban: "MD24ZZ000000022515244995", bankName: null, bic: null, manualBic: "ZZZZMD22" } });
    const r = planPaymentOrders(base({ suppliers: [s] })).rows[0]!;
    expect(r.bic).toBe("ZZZZMD22");
    expect(r.bicSource).toBe("manual");
  });

  it("payment date: today or later; the past blocks", () => {
    expect(isPaymentDateOk("2026-12-25", "2026-12-25")).toBe(true);
    expect(isPaymentDateOk("2026-12-24", "2026-12-25")).toBe(false);
    expect(isPaymentDateOk("2026-02-30", "2026-01-01")).toBe(false);
    const past = planPaymentOrders(base({ choices: [{ idno: "1010600007382", paymentDate: "2026-12-20" }] }));
    expect(past.blocked).toBe(true);
    expect(past.rows[0]!.warnings).toContainEqual({ code: "past_date", blocking: true });
    const later = planPaymentOrders(base({ choices: [{ idno: "1010600007382", paymentDate: "2026-12-28", paymentType: "URGENT" }] }));
    expect(later.rows[0]!.paymentDate).toBe("2026-12-28");
    expect(later.rows[0]!.paymentType).toBe("URGENT");
    expect(later.blocked).toBe(false);
  });

  it("purpose with characters the bank refuses blocks; Cyrillic names are transliterated", () => {
    const bad = planPaymentOrders(base({ choices: [{ idno: "1010600007382", purpose: "Оплата №5" }] }));
    expect(bad.rows[0]!.purposeProblems).toEqual(["bad_chars"]);
    expect(bad.rows[0]!.badChars).toEqual(["О", "п", "л", "а", "т", "№"]);
    expect(bad.blocked).toBe(true);
    const cyr = planPaymentOrders(base({ suppliers: [sup({ name: "ООО «Ромашка»" })] })).rows[0]!;
    expect(cyr.beneficiaryName).toBe('OOO "Romașka"');
    expect(cyr.warnings).toContainEqual({ code: "name_changed", blocking: false });
  });

  it("unknown invoice ids (no longer payable) block the whole plan", () => {
    const plan = planPaymentOrders(base({ invoiceIds: ["i1", "gone"] }));
    expect(plan.unknownInvoiceIds).toEqual(["gone"]);
    expect(plan.blocked).toBe(true);
  });

  it("VAT tail «TVA 20» when every invoice is 20 %", () => {
    expect(vatTail([20, 20.004])).toBe("TVA 20");
    expect(vatTail([20, 8])).toBeNull();
    expect(vatTail([0])).toBe("fara TVA");
    expect(vatTail([20, null])).toBeNull();
    const r = planPaymentOrders(base({ vatRates: new Map([["i1", 20], ["i2", 20]]) })).rows[0]!;
    expect(r.purpose.endsWith(" TVA 20")).toBe(true);
  });
});

describe("plan: supplier with our advance (balance not in our debt)", () => {
  // MENAJ LUX: EBP000774444 8 378,04 unpaid by links, the balance says «мы переплатили 3 303,00»
  // (20.07 payment 11 681,04 against the paper invoice AAX0546002 that is not in the system).
  const menaj = (over: Partial<PayableSupplier> = {}): PayableSupplier =>
    sup({
      idno: "1006600037216",
      name: 'S.C. "MENAJ LUX" S.R.L.',
      owed: 0,
      advance: 3303,
      invoices: [
        { id: "m1", document: "EBP000774444", issueDate: "2026-12-24T00:00:00.000Z", total: 8378.04, left: 8378.04, toPay: 8378.04, days: 1, due: false },
      ],
      dueAmount: 0,
      dueCount: 0,
      oldestDays: 1,
      bank: { iban: "MD96MO2224ASV22845237100", bankName: "OTP Bank", bic: null },
      ...over,
    });

  it("always «по фактурам»: amount = full unpaid sum, non-blocking «prepaid» warning with the advance", () => {
    const plan = planPaymentOrders(base({ suppliers: [menaj()], invoiceIds: ["m1"] }));
    const r = plan.rows[0]!;
    expect(r.prepaid).toBe(true);
    expect(r.amount).toBe(8378.04);
    expect(r.invoicesAmount).toBe(8378.04);
    expect(r.amountMode).toBe("invoices");
    expect(r.available).toBe(0);
    expect(r.iban).toBe("MD96MO2224ASV22845237100");
    expect(r.warnings).toContainEqual({ code: "prepaid", blocking: false, advance: 3303 });
    expect(r.warnings.map((w) => w.code)).not.toContain("owed_less");
    expect(r.warnings.map((w) => w.code)).not.toContain("amount_zero");
    expect(r.blocked).toBe(false);
    expect(plan.blocked).toBe(false);
    expect(plan.total).toBe(8378.04);
  });

  it("«по балансу» from the browser is ignored (it would be 0)", () => {
    const r = planPaymentOrders(
      base({ suppliers: [menaj()], invoiceIds: ["m1"], choices: [{ idno: "1006600037216", amountMode: "balance", amount: 1 } as never] }),
    ).rows[0]!;
    expect(r.amountMode).toBe("invoices");
    expect(r.amount).toBe(8378.04);
  });

  it("a partly linked invoice pays its unpaid part; zero balance → advance 0", () => {
    const s = menaj({
      advance: 0,
      invoices: [{ id: "m1", document: "EBP000774444", issueDate: "2026-12-24T00:00:00.000Z", total: 8378.04, left: 378.04, toPay: 378.04, days: 1, due: false }],
    });
    const r = planPaymentOrders(base({ suppliers: [s], invoiceIds: ["m1"] })).rows[0]!;
    expect(r.amount).toBe(378.04);
    expect(r.warnings).toContainEqual({ code: "prepaid", blocking: false, advance: 0 });
  });

  it("blocking rules unchanged: in an active order / no IBAN / past date block", () => {
    const inOrder = new Map([["m1", { orderId: "o1", status: "waiting_signature", documentNumber: "261225001" }]]);
    const busy = planPaymentOrders(base({ suppliers: [menaj()], invoiceIds: ["m1"], inOrder }));
    expect(busy.blocked).toBe(true);
    expect(busy.rows[0]!.warnings).toContainEqual({ code: "in_order", blocking: true, documents: ["EBP000774444"] });
    const noIban = planPaymentOrders(base({ suppliers: [menaj({ bank: null })], invoiceIds: ["m1"] }));
    expect(noIban.rows[0]!.warnings.filter((w) => w.blocking).map((w) => w.code)).toEqual(["no_iban"]);
    const past = planPaymentOrders(base({ suppliers: [menaj()], invoiceIds: ["m1"], choices: [{ idno: "1006600037216", paymentDate: "2026-12-20" }] }));
    expect(past.blocked).toBe(true);
  });

  it("mixed with a normal supplier: the normal row keeps its balance rules, no «prepaid» warning", () => {
    const plan = planPaymentOrders(base({ suppliers: [sup({ owed: 1200 }), menaj()], invoiceIds: ["i1", "i2", "m1"] }));
    const normal = plan.rows.find((r) => r.idno === "1010600007382")!;
    const pre = plan.rows.find((r) => r.idno === "1006600037216")!;
    expect(normal.prepaid).toBe(false);
    expect(normal.amount).toBe(1200);
    expect(normal.amountMode).toBe("balance");
    expect(normal.warnings.map((w) => w.code)).not.toContain("prepaid");
    expect(pre.amount).toBe(8378.04);
    expect(plan.total).toBe(9578.04);
  });
});

describe("plan: invoice closed by our advance (supplier in our debt)", () => {
  // CASA MOROSAN: balance 13 994,00; EBP000678623 is covered by the 17.02 payment of 7 164,65
  // without a document, EBP000713635 shows «13 994,00 из 14 443,10».
  const casa = (over: Partial<PayableSupplier> = {}): PayableSupplier =>
    sup({
      idno: "1017600052185",
      name: "CASA MOROSAN S.R.L.",
      owed: 13994,
      invoices: [
        { id: "c1", document: "EBP000678623", issueDate: "2026-12-22T00:00:00.000Z", total: 6715.55, left: 6715.55, toPay: 0, days: 3, due: false, coveredByAdvance: true },
        { id: "c2", document: "EBP000713635", issueDate: "2026-12-23T00:00:00.000Z", total: 14443.1, left: 14443.1, toPay: 13994, days: 2, due: false },
      ],
      dueAmount: 0,
      dueCount: 0,
      oldestDays: 2,
      bank: { iban: "MD19AG000000022515924062", bankName: "Moldova Agroindbank", bic: "AGRNMD2X" },
      ...over,
    });

  it("one row «по фактурам» for both: 21 158,65, non-blocking «covered» warning with the advance", () => {
    const plan = planPaymentOrders(
      base({ suppliers: [casa()], invoiceIds: ["c1", "c2"], vatRates: new Map([["c1", 20], ["c2", 20]]) }),
    );
    expect(plan.rows).toHaveLength(1);
    const r = plan.rows[0]!;
    expect(r.covered).toBe(true);
    expect(r.prepaid).toBe(false);
    expect(r.amount).toBe(21158.65);
    expect(r.invoicesAmount).toBe(21158.65);
    expect(r.amountMode).toBe("invoices");
    expect(r.iban).toBe("MD19AG000000022515924062");
    expect(r.warnings).toContainEqual({ code: "covered", blocking: false, advance: 7164.65, documents: ["EBP000678623"] });
    expect(r.warnings.map((w) => w.code)).not.toContain("owed_less");
    expect(r.blocked).toBe(false);
    expect(plan.blocked).toBe(false);
    expect(plan.total).toBe(21158.65);
    expect(r.purpose).toBe("Plata pentru facturile EBP000678623 din 22.12.2026, EBP000713635 din 23.12.2026 TVA 20");
  });

  it("«по балансу» from the browser is not accepted for that row", () => {
    const r = planPaymentOrders(
      base({ suppliers: [casa()], invoiceIds: ["c1", "c2"], choices: [{ idno: "1017600052185", amountMode: "balance" }] }),
    ).rows[0]!;
    expect(r.amountMode).toBe("invoices");
    expect(r.amount).toBe(21158.65);
  });

  it("the covered invoice alone pays its unpaid part", () => {
    const r = planPaymentOrders(base({ suppliers: [casa()], invoiceIds: ["c1"] })).rows[0]!;
    expect(r.amount).toBe(6715.55);
    expect(r.warnings).toContainEqual({ code: "covered", blocking: false, advance: 6715.55, documents: ["EBP000678623"] });
  });

  it("normal invoices only: unchanged (by the balance, «owed_less», no «covered»)", () => {
    const r = planPaymentOrders(base({ suppliers: [casa()], invoiceIds: ["c2"] })).rows[0]!;
    expect(r.covered).toBe(false);
    expect(r.amountMode).toBe("balance");
    expect(r.amount).toBe(13994);
    expect(r.warnings).toContainEqual({ code: "owed_less", blocking: false, owed: 13994, selected: 14443.1 });
    expect(r.warnings.map((w) => w.code)).not.toContain("covered");
    const byInvoices = planPaymentOrders(
      base({ suppliers: [casa()], invoiceIds: ["c2"], choices: [{ idno: "1017600052185", amountMode: "invoices" }] }),
    ).rows[0]!;
    expect(byInvoices.amount).toBe(14443.1);
  });

  it("blocking rules unchanged: a covered invoice already in an order blocks the row", () => {
    const inOrder = new Map([["c1", { orderId: "o1", status: "waiting_signature", documentNumber: "261225001" }]]);
    const plan = planPaymentOrders(base({ suppliers: [casa()], invoiceIds: ["c1", "c2"], inOrder }));
    expect(plan.blocked).toBe(true);
    expect(plan.rows[0]!.warnings).toContainEqual({ code: "in_order", blocking: true, documents: ["EBP000678623"] });
    const noIban = planPaymentOrders(base({ suppliers: [casa({ bank: null })], invoiceIds: ["c1", "c2"] }));
    expect(noIban.rows[0]!.warnings.filter((w) => w.blocking).map((w) => w.code)).toEqual(["no_iban"]);
  });
});

describe("plan: invoice «похоже, уже оплачена» (A-1)", () => {
  // VITOIL EBE000484651 5 000,03 ↔ our transfer 06.01.2026 5 000,00 citing it, suggested, not confirmed.
  const seemsPaid = {
    allocationIds: ["s1"],
    paymentId: "tx1",
    paymentDate: "2026-01-06T00:00:00.000Z",
    paymentAmount: 5000,
    paymentKind: "bank" as const,
    paymentDocument: "330",
    amount: 5000,
    confidence: 80,
    reason: "Номер EBE000484651 указан в назначении платежа",
    more: 0,
  };
  const vitoil = sup({
    owed: 1000,
    invoices: [
      { id: "v1", document: "EBE000484651", issueDate: "2026-01-05T00:00:00.000Z", total: 5000.03, left: 5000.03, toPay: 0, days: 354, due: false, coveredByAdvance: true, seemsPaid },
      { id: "v2", document: "EBP000100200", issueDate: "2026-12-01T00:00:00.000Z", total: 1000, left: 1000, toPay: 1000, days: 24, due: false },
    ],
  });

  it("blocks the order unless the person chose «оплатить ещё раз» for that invoice", () => {
    const plan = planPaymentOrders(base({ suppliers: [vitoil], invoiceIds: ["v1", "v2"] }));
    expect(plan.blocked).toBe(true);
    expect(plan.rows[0]!.warnings).toContainEqual({ code: "seems_paid", blocking: true, documents: ["EBE000484651"] });
  });

  it("«оплатить ещё раз» for that invoice: a reminder only, the order can be created", () => {
    const plan = planPaymentOrders(base({ suppliers: [vitoil], invoiceIds: ["v1", "v2"], payAgain: new Set(["v1"]) }));
    const r = plan.rows[0]!;
    expect(r.warnings.map((w) => w.code)).not.toContain("seems_paid");
    expect(r.warnings).toContainEqual({ code: "seems_paid_again", blocking: false, documents: ["EBE000484651"] });
    expect(r.blocked).toBe(false);
    expect(plan.blocked).toBe(false);
  });

  it("«оплатить ещё раз» is per invoice: another id does not unlock it", () => {
    const plan = planPaymentOrders(base({ suppliers: [vitoil], invoiceIds: ["v1", "v2"], payAgain: new Set(["v2", "other"]) }));
    expect(plan.rows[0]!.warnings.find((w) => w.code === "seems_paid")?.documents).toEqual(["EBE000484651"]);
    expect(plan.blocked).toBe(true);
  });

  it("other invoices of the supplier are not affected", () => {
    const plan = planPaymentOrders(base({ suppliers: [vitoil], invoiceIds: ["v2"] }));
    expect(plan.rows[0]!.warnings.map((w) => w.code)).not.toContain("seems_paid");
    expect(plan.blocked).toBe(false);
  });
});
