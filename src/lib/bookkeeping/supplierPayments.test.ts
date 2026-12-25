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
