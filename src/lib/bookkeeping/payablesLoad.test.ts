/**
 * `payablesFromContexts`: suppliers we owe vs suppliers with our advance whose
 * invoices are still unpaid by confirmed links (MENAJ LUX: a payment counted
 * against a paper invoice that is not in the system).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/invoice/companyProfile", () => ({ getOrCreateCompanyProfile: vi.fn() }));
vi.mock("@/lib/reconciliation/credits", () => ({ loadRefunds: vi.fn() }));

import { buildSupplierContexts, type SupplierAllocationRow, type SupplierSources } from "@/lib/settlements/supplierMatchLoad";
import type { SettlementRow } from "@/lib/settlements/types";
import type { Cutover } from "@/lib/settlements/cutover";
import { payablesFromContexts } from "./payablesLoad";
import { summarizePayables } from "./payables";

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = new Date("2026-12-25T10:00:00.000Z");

function purchase(id: string, idno: string, total: number, date: string) {
  return {
    id,
    seria: "EBP",
    number: id,
    supplierIdno: idno,
    supplierName: `S${idno}`,
    totalAmount: total,
    issueDate: day(date),
    receiptSettledAt: null,
    receiptRef: null,
    receiptMethod: null,
  };
}
function debit(id: string, idno: string, amount: number, date: string) {
  return { id, amount, bookingDate: day(date), counterpartyIdno: idno, counterpartyName: `S${idno}`, txTypeCode: "1", documentNumber: id, purpose: null };
}
function alloc(id: string, paymentId: string, invoiceId: string, amount: number): SupplierAllocationRow {
  return { id, paymentId, invoiceId, amount, status: "confirmed", confidence: 100, reason: null, createdById: null, confirmedById: null, confirmedAt: null, createdAt: day("2026-10-01") };
}
function row(idno: string, balance: number, state: string): SettlementRow {
  return { idno, name: `Firm ${idno}`, category: null, state, balance, salesInvoiceCount: 0, purchaseInvoiceCount: 1, lastPaymentOutAt: null } as unknown as SettlementRow;
}

const CUTOVER: Cutover = { start: "2026-07-01", windowStart: "2026-04-01", carryMonths: 3, manualStarts: new Map() };

describe("payablesFromContexts", () => {
  const src = {
    purchases: [
      // We owe: OWE has one open invoice.
      purchase("OWE1", "OWE", 1000, "2026-11-01"),
      // MENAJ: new invoice unpaid by links; the 20.07 payment is bigger (paper invoice not in the system).
      purchase("MENAJ1", "MENAJ", 8378.04, "2026-12-24"),
      // ZERO: settled by an unlinked payment of the same amount.
      purchase("ZERO1", "ZERO", 500, "2026-11-10"),
      // PAID: overpaid, every invoice linked → not listed.
      purchase("PAID1", "PAID", 300, "2026-11-10"),
      // OLD: overpaid, only an invoice older than the carry-over window → not listed.
      purchase("OLD1", "OLD", 700, "2026-01-10"),
      // CARRY: overpaid, an unpaid invoice in the carry-over window (before the start) → not listed:
      // it is netted in the automatic opening balance (only the debt list shows «до учёта»).
      purchase("CARRY1", "CARRY", 650, "2026-05-10"),
      // OWE also has a carry-over invoice: the debt list keeps it (chip «до учёта»).
      purchase("OWE0", "OWE", 400, "2026-05-15"),
    ],
    debits: [
      debit("P_MENAJ", "MENAJ", 11681.04, "2026-07-20"),
      debit("P_ZERO", "ZERO", 500, "2026-11-20"),
      debit("P_PAID", "PAID", 400, "2026-11-20"),
      debit("P_OLD", "OLD", 900, "2026-08-01"),
    ],
    cards: [],
    refundedByTx: new Map(),
    categories: new Map(),
    ownIdno: null,
  } as unknown as SupplierSources;
  const ctxs = buildSupplierContexts(src, [alloc("a1", "P_PAID", "PAID1", 300)]);
  const rows = [
    row("OWE", -1400, "we_owe"),
    row("MENAJ", 3303, "we_overpaid"),
    row("ZERO", 0, "settled"),
    row("PAID", 100, "we_overpaid"),
    row("OLD", 200, "we_overpaid"),
    row("CARRY", 50, "we_overpaid"),
  ];

  it("suppliers with an advance / zero balance and open invoices go to «prepaid», not into the debt list or totals", () => {
    const built = payablesFromContexts({ rows, ctxs, cutover: CUTOVER, termDays: 30, now: NOW });
    expect(built.suppliers.map((s) => s.idno)).toEqual(["OWE"]);
    expect(built.suppliers[0]!.invoices.map((i) => [i.document, Boolean(i.beforeStart)])).toEqual([
      ["EBPOWE0", true],
      ["EBPOWE1", false],
    ]);
    expect(built.prepaid.map((s) => s.idno).sort()).toEqual(["MENAJ", "ZERO"]);
    const menaj = built.prepaid.find((s) => s.idno === "MENAJ")!;
    expect(menaj.advance).toBe(3303);
    expect(menaj.owed).toBe(0);
    expect(menaj.invoices.map((i) => [i.document, i.toPay, i.due])).toEqual([["EBPMENAJ1", 8378.04, false]]);
    expect(built.prepaid.find((s) => s.idno === "ZERO")!.advance).toBe(0);
    // Overpaid count/total as before (MENAJ, PAID, OLD, CARRY); the main totals hold only OWE.
    expect(built.overpaid).toEqual({ total: 3653, count: 4 });
    expect(summarizePayables(built.suppliers, built.overpaid)).toMatchObject({ owed: 1400, owedCount: 1, overpaid: 3653, overpaidCount: 4 });
  });

  it("an invoice in an active payment order is marked (not selectable again)", () => {
    const inOrder = new Map([["MENAJ1", { orderId: "o1", status: "waiting_signature", documentNumber: "261225001" }]]);
    const built = payablesFromContexts({ rows, ctxs, cutover: CUTOVER, termDays: 30, now: NOW, inOrder });
    expect(built.prepaid.find((s) => s.idno === "MENAJ")!.invoices[0]!.order?.orderId).toBe("o1");
  });
});

describe("payablesFromContexts: invoices closed by our advance (supplier in our debt)", () => {
  // CASA MOROSAN: two invoices without links, an unlinked payment 7 164,65 → balance −13 994,00.
  // CASA also has a partly linked invoice and one in the carry-over window: neither is «covered».
  const src = {
    purchases: [
      purchase("C1", "CASA", 6715.55, "2026-12-22"),
      purchase("C2", "CASA", 14443.1, "2026-12-23"),
      purchase("C0", "CASA", 800, "2026-10-01"),
      purchase("CW", "CASA", 300, "2026-05-01"),
    ],
    debits: [debit("P_CASA", "CASA", 7164.65, "2026-02-17"), debit("P_LINK", "CASA", 500, "2026-10-05")],
    cards: [],
    refundedByTx: new Map(),
    categories: new Map(),
    ownIdno: null,
  } as unknown as SupplierSources;
  const ctxs = buildSupplierContexts(src, [alloc("l1", "P_LINK", "C0", 500)]);

  it("lists the covered invoice (toPay 0) next to the one behind the debt; totals unchanged", () => {
    const built = payablesFromContexts({ rows: [row("CASA", -13994, "we_owe")], ctxs, cutover: CUTOVER, termDays: 30, now: NOW });
    const casa = built.suppliers[0]!;
    expect(casa.invoices.map((i) => [i.document, i.toPay, i.left, Boolean(i.coveredByAdvance)])).toEqual([
      ["EBPC1", 0, 6715.55, true],
      ["EBPC2", 13994, 14443.1, false],
    ]);
    expect(casa.withoutInvoice).toBe(0);
    expect(built.prepaid).toEqual([]);
    expect(summarizePayables(built.suppliers, built.overpaid)).toMatchObject({ owed: 13994, owedCount: 1, due: 0, dueCount: 0 });
  });
});
