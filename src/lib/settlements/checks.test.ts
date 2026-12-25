import { describe, it, expect } from "vitest";
import {
  computeChecks,
  purchaseVatAnomaly,
  salesVatAnomaly,
  stableHash,
  type CheckSupplier,
  type ChecksInput,
} from "./checks";
import type { SettlementRow } from "./types";
import { buildCutover } from "./cutover";
import { getSettlementExtraLabels } from "./checkLabels";

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = day("2026-11-10");

function row(idno: string, extra: Partial<SettlementRow> = {}): SettlementRow {
  return {
    idno,
    name: `Party ${idno}`,
    category: "supplier",
    categorySource: "auto",
    autoCategory: "supplier",
    autoCategorySource: "auto",
    salesInvoiced: 0,
    receivedFromThem: 0,
    purchasesInvoiced: 0,
    paidToThem: 0,
    paidByCard: 0,
    paidByReceipt: 0, paidByCash: 0,
    salesNet: 0,
    purchaseNet: 0,
    openingBalance: 0,
    balance: 0,
    state: "settled",
    flags: [],
    salesInvoiceCount: 0,
    purchaseInvoiceCount: 0,
    lastActivity: null,
    debtSince: null,
    debtDays: null,
    openInvoiceCount: 0,
    overdue: 0,
    debtCurrent: 0,
    debtPrior: 0,
    debtUnsigned: 0,
    debtDuplicate: 0,
    lastPaymentInAt: null,
    lastPaymentOutAt: null,
    mutual: false,
    ...extra,
  };
}

function input(extra: Partial<ChecksInput> = {}): ChecksInput {
  return {
    now: NOW,
    rows: [],
    suppliers: new Map(),
    matchingRan: true,
    cards: { unattributedCount: 0, unattributedSum: 0 },
    lowConfidenceSales: [],
    vatSales: [],
    vatPurchases: [],
    ...extra,
  };
}

const sup = (s: Partial<CheckSupplier> & { idno: string }): Map<string, CheckSupplier> =>
  new Map([[s.idno, { payments: [], invoices: [], allocations: [], ...s }]]);

describe("stableHash", () => {
  it("ignores order and changes with content", () => {
    expect(stableHash(["a", "b"])).toBe(stableHash(["b", "a"]));
    expect(stableHash(["a", "b"])).not.toBe(stableHash(["a", "c"]));
  });
});

describe("computeChecks", () => {
  it("turns balance flags into signals with stable keys", () => {
    const rows = [
      row("1", {
        state: "they_owe",
        flags: [{ kind: "duplicate_sale", amount: 100, dates: ["2026-10-01T00:00:00.000Z", "2026-10-05T00:00:00.000Z"], documents: ["EBJ2", "EBJ1"] }],
      }),
      row("2", { state: "we_overpaid", flags: [{ kind: "supplier_overpaid", amount: 50, dates: [], documents: [] }] }),
    ];
    const a = computeChecks(input({ rows }));
    const b = computeChecks(input({ rows }));
    expect(a.map((s) => s.key)).toEqual(b.map((s) => s.key));
    expect(a.find((s) => s.type === "duplicate_sale")?.key).toBe("duplicate_sale:1:EBJ1,EBJ2");
    expect(a.find((s) => s.type === "supplier_overpaid")?.key).toBe("supplier_overpaid:2:50.00");
  });

  it("duplicate payment within 7 days, skipped for «Прочее»", () => {
    const suppliers = sup({
      idno: "3",
      payments: [
        { id: "p1", amount: 500, date: day("2026-10-01"), kind: "bank", document: "1" },
        { id: "p2", amount: 500, date: day("2026-10-05"), kind: "bank", document: "2" },
        { id: "p3", amount: 500, date: day("2026-11-01"), kind: "bank", document: "3" },
      ],
      invoices: [{ id: "i1", document: "EBF1", total: 500, issueDate: day("2026-09-30"), paidOnSpot: false }],
    });
    const s = computeChecks(input({ rows: [row("3")], suppliers }));
    const dup = s.filter((x) => x.type === "duplicate_payment");
    expect(dup).toHaveLength(1);
    expect(dup[0]!.key).toBe("duplicate_payment:3:p1,p2");
    expect(computeChecks(input({ rows: [row("3", { category: "other" })], suppliers })).some((x) => x.type === "duplicate_payment")).toBe(false);
  });

  it("unpaid supplier invoices only after matching and while we owe", () => {
    const suppliers = sup({
      idno: "4",
      invoices: [
        { id: "i1", document: "EBF1", total: 300, issueDate: day("2026-08-01"), paidOnSpot: false },
        { id: "i2", document: "EBF2", total: 200, issueDate: day("2026-11-05"), paidOnSpot: false },
        { id: "i3", document: "EBF3", total: 100, issueDate: day("2026-07-01"), paidOnSpot: true },
      ],
    });
    const owe = row("4", { state: "we_owe", purchaseNet: 500, balance: -500 });
    const s = computeChecks(input({ rows: [owe], suppliers })).find((x) => x.type === "supplier_unpaid");
    expect(s).toMatchObject({ amount: 300, count: 1, documents: ["EBF1"] });
    expect(s!.ageDays).toBe(101);
    expect(computeChecks(input({ rows: [owe], suppliers, matchingRan: false })).some((x) => x.type === "supplier_unpaid")).toBe(false);
    expect(computeChecks(input({ rows: [row("4", { state: "settled" })], suppliers })).some((x) => x.type === "supplier_unpaid")).toBe(false);
  });

  it("unpaid supplier invoices follow «Срок оплаты поставщикам»", () => {
    const suppliers = sup({
      idno: "4",
      invoices: [
        { id: "i1", document: "EBF1", total: 300, issueDate: day("2026-08-01"), paidOnSpot: false },
        { id: "i2", document: "EBF2", total: 200, issueDate: day("2026-11-05"), paidOnSpot: false },
      ],
    });
    const owe = row("4", { state: "we_owe", purchaseNet: 500, balance: -500 });
    const at = (supplierTermDays: number) =>
      computeChecks(input({ rows: [owe], suppliers, supplierTermDays })).find((x) => x.type === "supplier_unpaid");
    // 5 days old: due with a 3-day term, not with 5 (strictly more), the August one is due with 100.
    expect(at(3)).toMatchObject({ amount: 500, count: 2 });
    expect(at(5)).toMatchObject({ amount: 300, count: 1 });
    expect(at(100)).toMatchObject({ amount: 300, count: 1 });
    expect(at(101)).toBeUndefined();
  });

  it("payment without any link after 30 days", () => {
    const suppliers = sup({
      idno: "5",
      payments: [
        { id: "p1", amount: 100, date: day("2026-09-01"), kind: "bank", document: "11" },
        { id: "p2", amount: 100, date: day("2026-11-01"), kind: "bank", document: "12" },
        { id: "p3", amount: 70, date: day("2026-08-01"), kind: "card", document: "SHOP" },
      ],
      allocations: [{ paymentId: "p3", invoiceId: "i1", amount: 70, status: "suggested" }],
    });
    const s = computeChecks(input({ rows: [row("5")], suppliers })).find((x) => x.type === "payment_unmatched");
    expect(s).toMatchObject({ amount: 100, count: 1, documents: ["11"] });
  });

  it("B/f invoice also paid by bank transfer", () => {
    const suppliers = sup({
      idno: "6",
      payments: [{ id: "p1", amount: 250, date: day("2026-10-03"), kind: "bank", document: "77" }],
      invoices: [{ id: "i1", document: "EBF9", total: 250, issueDate: day("2026-10-01"), paidOnSpot: true }],
    });
    const s = computeChecks(input({ rows: [row("6")], suppliers })).filter((x) => x.type === "receipt_and_bank");
    expect(s).toHaveLength(1);
    expect(s[0]!.key).toBe("receipt_and_bank:i1:p1");
  });

  it("B/f signal skips a transfer confirmed against another invoice", () => {
    const suppliers = sup({
      idno: "6",
      payments: [{ id: "p1", amount: 250, date: day("2026-10-03"), kind: "bank", document: "77" }],
      invoices: [
        { id: "i1", document: "EBF9", total: 250, issueDate: day("2026-10-01"), paidOnSpot: true },
        { id: "i2", document: "EBF10", total: 250, issueDate: day("2026-10-02"), paidOnSpot: false },
      ],
      allocations: [{ paymentId: "p1", invoiceId: "i2", amount: 250, status: "confirmed" }],
    });
    expect(computeChecks(input({ rows: [row("6")], suppliers })).some((x) => x.type === "receipt_and_bank")).toBe(false);
  });

  it("card, low-confidence sales and VAT signals", () => {
    const s = computeChecks(
      input({
        cards: { unattributedCount: 3, unattributedSum: 120.5, merchantKeys: ["LINELLA", "NR1", "LINELLA"] },
        lowConfidenceSales: [
          { allocationId: "a1", idno: "7", name: "C", amount: 10, date: day("2026-10-01"), confidence: 40, document: "EBJ1" },
          { allocationId: "a2", idno: "7", name: "C", amount: 20, date: day("2026-10-02"), confidence: 50, document: "EBJ2" },
          { allocationId: "a3", idno: "7", name: "C", amount: 20, date: day("2026-10-02"), confidence: 82, document: "EBJ3" },
        ],
        vatSales: [{ document: "EBJ5", idno: "7", total: 120, vat: 30, date: day("2026-10-01") }],
        vatPurchases: [{ document: "EBF5", idno: "8", total: 120, vat: 20, totalExVat: 90, linesVat: null, date: null }],
      }),
    );
    expect(s.find((x) => x.type === "card_unattributed")?.key).toBe(`card_unattributed:${stableHash(["LINELLA", "NR1"])}`);
    expect(s.find((x) => x.type === "low_confidence_sales")).toMatchObject({ amount: 30, count: 2, confidence: 40 });
    expect(s.filter((x) => x.type === "vat_anomaly").map((x) => x.vatReason)).toEqual(["vat_over_rate", "sum_mismatch"]);
  });
});

describe("VAT anomaly rules", () => {
  it("sales", () => {
    expect(salesVatAnomaly({ document: "x", idno: null, total: 120, vat: 20, date: null })).toBeNull();
    expect(salesVatAnomaly({ document: "x", idno: null, total: 120, vat: 130, date: null })).toBe("vat_over_total");
    expect(salesVatAnomaly({ document: "x", idno: null, total: 120, vat: -1, date: null })).toBe("vat_negative");
  });
  it("purchases", () => {
    const base = { document: "x", idno: null, total: 120, vat: 20, date: null };
    expect(purchaseVatAnomaly({ ...base, totalExVat: 100, linesVat: 20 })).toBeNull();
    expect(purchaseVatAnomaly({ ...base, totalExVat: 100, linesVat: 25 })).toBe("lines_mismatch");
  });
});

describe("B/f receipts from the invoice XML (QA #6)", () => {
  const SALT = "1019600052466";
  const AURUS = "1009600036483";
  const cutover = buildCutover({ startDate: "2026-01-01", carryMonths: 3 });
  const r = (id: string, idno: string, issue: string, receipt: string, ref: string, total: number) => ({
    id,
    document: id,
    idno,
    total,
    issueDate: day(issue),
    receiptRef: ref,
    receiptDate: day(receipt),
  });

  it("flags a receipt dated well before the invoice and one receipt on two invoices; money untouched", () => {
    const signals = computeChecks(
      input({
        cutover,
        rows: [row(SALT, { name: "SALT EDGE", category: "customer" })],
        salesReceipts: [
          r("EBE000984611", SALT, "2026-01-29", "2025-12-25", "b/f 25.12.2025 (card)", 456),
          r("EBE000230856", SALT, "2025-12-26", "2025-12-25", "b/f 25.12.2025 (card)", 414),
          // A normal receipt a few days before the invoice: fine.
          r("EBG000000001", SALT, "2026-03-31", "2026-03-27", "b/f 0006 din 27.03.2026 (card)", 100),
          // Both before the start (AURUS-PROD 2025): not in the live books, no signal.
          r("EAY000580336", AURUS, "2025-06-19", "2025-06-19", "b/f din 19.06.2025 (card)", 1440),
          r("EAY000704580", AURUS, "2025-06-25", "2025-06-19", "b/f din 19.06.2025 (card)", 1440),
          // «numerar» without a date is no specific receipt.
          r("X1", SALT, "2026-02-01", "2026-02-01", "NUMERAR", 10),
          r("X2", SALT, "2026-02-03", "2026-02-03", "numerar", 20),
        ],
      }),
    );
    const early = signals.filter((x) => x.type === "receipt_early");
    const shared = signals.filter((x) => x.type === "receipt_shared");
    expect(early).toHaveLength(1);
    expect(early[0]).toMatchObject({ idno: SALT, amount: 456, documents: ["EBE000984611", "b/f 25.12.2025 (card)"], ageDays: 35 });
    expect(shared).toHaveLength(1);
    expect(shared[0]).toMatchObject({ idno: SALT, amount: 870, count: 2, documents: ["b/f 25.12.2025 (card)", "EBE000230856", "EBE000984611"] });
    // Plain Russian text.
    const X = getSettlementExtraLabels("ru").checks;
    const money = (n: number) => n.toFixed(2);
    const date = (d: string | null) => (d ? d.slice(0, 10) : "");
    expect(X.types.receipt_early).toBe("Чек раньше фактуры");
    expect(X.text(early[0]!, money, date)).toContain("на 35 дней раньше фактуры");
    expect(X.text(shared[0]!, money, date)).toContain("указан в 2 фактурах");
  });
});
