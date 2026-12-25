/**
 * «Бумажная накладная» in the supplier balance: a paper row loaded like any live purchase
 * turns our advance into «закрыто» / debt, a cash / card one closes itself, and the
 * «Проверить» list flags a paper invoice that repeats an e-Factura.
 */
import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { computeSettlements, type SettlementInput } from "@/lib/settlements/balance";
import { toSettlementPurchase, type PurchaseRow } from "@/lib/settlements/load";
import { computeChecks, type CheckSupplier } from "@/lib/settlements/checks";

const SUPPLIER = "1003600099999";
const day = (s: string) => new Date(`${s}T12:00:00.000Z`);

function paperRow(over: Partial<PurchaseRow> = {}): PurchaseRow {
  return {
    id: "paper-1",
    seria: "AAX",
    number: "0546002",
    supplierIdno: SUPPLIER,
    supplierName: "MENAJ LUX SRL",
    totalAmount: new Prisma.Decimal("11681.04"),
    issueDate: day("2026-07-09"),
    receiptRef: null,
    receiptMethod: null,
    receiptSettledAt: null,
    cashPaidAt: null,
    cashSource: null,
    cashNote: null,
    totalExVat: new Prisma.Decimal("9734.20"),
    vatAmount: new Prisma.Decimal("1946.84"),
    source: "paper",
    reviewedAt: day("2026-12-26"),
    ...over,
  };
}

function input(purchases: PurchaseRow[], paid: number): SettlementInput {
  return {
    ownIdno: "1023600000396",
    operationalIdnos: new Set(),
    sales: new Map(),
    salesInvoices: [],
    credits: [],
    purchases: purchases.map(toSettlementPurchase),
    debits: paid
      ? [
          {
            id: "tx1",
            amount: paid,
            bookingDate: day("2026-07-10"),
            counterpartyIdno: SUPPLIER,
            counterpartyName: "MENAJ LUX SRL",
            txTypeCode: "1",
            documentNumber: "101",
          },
        ]
      : [],
    refundedByTx: new Map(),
    // A known supplier (MENAJ LUX has e-Factura invoices too): without any invoice a lone
    // transfer would be «не разобрано».
    categories: new Map([[SUPPLIER, { category: "supplier" as const, name: null }]]),
    now: day("2026-12-26"),
  };
}

const row = (i: SettlementInput) => computeSettlements(i).rows.find((r) => r.idno === SUPPLIER)!;

describe("paper invoice in the supplier balance", () => {
  it("a bank payment without an invoice is our advance; the paper invoice closes it", () => {
    expect(row(input([], 11681.04))).toMatchObject({ state: "we_overpaid", balance: 11681.04 });
    expect(row(input([paperRow()], 11681.04))).toMatchObject({ state: "settled", balance: 0 });
  });

  it("an unpaid paper invoice is our debt", () => {
    expect(row(input([paperRow()], 0))).toMatchObject({ state: "we_owe", balance: -11681.04 });
    expect(row(input([paperRow()], 5000))).toMatchObject({ state: "we_owe", balance: -6681.04 });
  });

  it("paid in cash or by the company card it is no debt", () => {
    const cash = paperRow({ cashPaidAt: day("2026-07-09"), cashSource: "till" });
    expect(row(input([cash], 0))).toMatchObject({ balance: 0 });
    const card = paperRow({ receiptMethod: "card", receiptSettledAt: day("2026-07-09"), receiptRef: "Оплачено картой фирмы" });
    expect(row(input([card], 0))).toMatchObject({ balance: 0 });
  });
});

describe("check «Бумажная накладная похожа на e-Factura»", () => {
  const base = {
    now: day("2026-12-26"),
    rows: [],
    matchingRan: true,
    cards: { unattributedCount: 0, unattributedSum: 0 },
    lowConfidenceSales: [],
    vatSales: [],
    vatPurchases: [],
  };
  const supplier = (efDate: string, efTotal: number): CheckSupplier => ({
    idno: SUPPLIER,
    payments: [],
    allocations: [],
    invoices: [
      { id: "paper-1", document: "AAX0546002", total: 11681.04, issueDate: day("2026-07-09"), paidOnSpot: false, source: "paper" },
      { id: "ef-1", document: "EAA000111222", total: efTotal, issueDate: day(efDate), paidOnSpot: false, source: "efactura" },
    ],
  });

  it("flags a paper invoice with an e-Factura of the same total within 10 days", () => {
    const signals = computeChecks({ ...base, suppliers: new Map([[SUPPLIER, supplier("2026-07-15", 11681.05)]]) });
    expect(signals.filter((s) => s.type === "paper_like_efactura")).toEqual([
      expect.objectContaining({
        key: `paper_like_efactura:${SUPPLIER}:paper-1`,
        documents: ["AAX0546002", "EAA000111222"],
        amount: 11681.04,
        side: "purchase",
      }),
    ]);
  });

  it("stays quiet when the dates are further apart or the totals differ", () => {
    const far = computeChecks({ ...base, suppliers: new Map([[SUPPLIER, supplier("2026-07-25", 11681.04)]]) });
    const other = computeChecks({ ...base, suppliers: new Map([[SUPPLIER, supplier("2026-07-10", 11000)]]) });
    expect(far.some((s) => s.type === "paper_like_efactura")).toBe(false);
    expect(other.some((s) => s.type === "paper_like_efactura")).toBe(false);
  });
});
