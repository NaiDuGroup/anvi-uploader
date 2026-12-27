/** «Клиент заплатил»: an unlinked bank transfer of the buyer that looks like the invoice's payment. */
import { describe, expect, it } from "vitest";
import { pickBankPaidHint, type HintCredit } from "./bankPaidHint";

const DUCONT = "1012600000001";
const inv = { id: "fi-1", buyerIdno: DUCONT, amount: 597, issueDate: "2026-12-15" };
const credit = (over: Partial<HintCredit> = {}): HintCredit => ({ id: "bt-1", idno: DUCONT, amount: 597, day: "2026-12-22", ...over });

describe("pickBankPaidHint", () => {
  it("QA DUCONT EBP000646732: transfer 597 of 22.12 → warned", () => {
    expect(pickBankPaidHint(inv, [credit()])).toEqual({ bankTransactionId: "bt-1", amount: 597, day: "2026-12-22" });
  });

  it("amount within ±1% counts, beyond does not", () => {
    expect(pickBankPaidHint(inv, [credit({ amount: 602.9 })])).not.toBeNull();
    expect(pickBankPaidHint(inv, [credit({ amount: 604 })])).toBeNull();
  });

  it("another firm, more than 60 days away, no buyer / amount / day → no warning", () => {
    expect(pickBankPaidHint(inv, [credit({ idno: "1000000000000" })])).toBeNull();
    expect(pickBankPaidHint(inv, [credit({ day: "2027-02-14" })])).toBeNull();
    expect(pickBankPaidHint(inv, [credit({ day: "2026-10-15" })])).toBeNull();
    expect(pickBankPaidHint({ ...inv, buyerIdno: null }, [credit()])).toBeNull();
    expect(pickBankPaidHint({ ...inv, amount: null }, [credit()])).toBeNull();
    expect(pickBankPaidHint({ ...inv, issueDate: null }, [credit()])).toBeNull();
  });

  it("several fit: the closest amount, then the closest day", () => {
    const r = pickBankPaidHint(inv, [credit({ id: "far", day: "2027-01-30" }), credit({ id: "off", amount: 599 }), credit({ id: "near", day: "2026-12-16" })]);
    expect(r!.bankTransactionId).toBe("near");
  });
});
