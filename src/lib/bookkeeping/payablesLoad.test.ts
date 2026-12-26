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
import { isCitedReason, payablesFromContexts } from "./payablesLoad";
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

describe("payablesFromContexts: «похоже, уже оплачена» (A-1, VITOIL EBE000484651)", () => {
  // V1 5 000,03 cited by our 5 000,00 transfer (amount not exact → never auto-confirmed);
  // V2 2 000,00 matched only by an equal amount → not «уже оплачена».
  const cited = { ...debit("P_V", "VIT", 5000, "2026-01-06"), purpose: "Plata p/u marfa conform e-factura Nr.EBP000484651 din 05-01-2026" };
  const src = {
    purchases: [purchase("000484651", "VIT", 5000.03, "2026-01-05"), purchase("000777001", "VIT", 2000, "2026-11-01")],
    debits: [cited, debit("P_X", "VIT", 2000, "2026-11-03")],
    cards: [],
    refundedByTx: new Map(),
    categories: new Map(),
    ownIdno: null,
  } as unknown as SupplierSources;
  const rows = [row("VIT", -0.03, "we_owe")];

  it("no suggestion stored yet: the cited payment marks the invoice, an amount-only match does not", () => {
    const built = payablesFromContexts({ rows, ctxs: buildSupplierContexts(src, []), cutover: null, termDays: 30, now: NOW });
    const vit = built.suppliers[0]!;
    const v1 = vit.invoices.find((i) => i.document === "EBP000484651")!;
    expect(v1.coveredByAdvance).toBe(true);
    expect(v1.seemsPaid).toMatchObject({ allocationIds: [], paymentId: "P_V", paymentAmount: 5000, amount: 5000, more: 0 });
    expect(v1.seemsPaid!.paymentDate).toBe("2026-01-06T00:00:00.000Z");
    const v2 = vit.invoices.find((i) => i.document === "EBP000777001")!;
    expect(v2.seemsPaid).toBeUndefined();
    // Debt totals stay as they are.
    expect(summarizePayables(built.suppliers, built.overpaid)).toMatchObject({ owed: 0.03, owedCount: 1 });
  });

  it("a stored suggestion wins (its links can be confirmed / rejected from the row)", () => {
    const sug: SupplierAllocationRow = { ...alloc("s1", "P_V", "000484651", 5000), status: "suggested", confidence: 80, reason: "Номер указан" };
    const built = payablesFromContexts({ rows, ctxs: buildSupplierContexts(src, [sug]), cutover: null, termDays: 30, now: NOW });
    const v1 = built.suppliers[0]!.invoices.find((i) => i.document === "EBP000484651")!;
    expect(v1.seemsPaid).toMatchObject({ allocationIds: ["s1"], paymentId: "P_V", confidence: 80, reason: "Номер указан" });
    // The same pending link is still in «Оплаты на подтверждение».
    expect(built.pending.flatMap((g) => g.allocationIds)).toEqual(["s1"]);
  });

  it("a payment before «Дата начала учёта» is flagged (confirming it moves the opening balance)", () => {
    // Prepayment 08.01 for an invoice of 12.01; the books start on 10.01.
    const pre = { ...debit("P_PRE", "PRE", 900, "2026-01-08"), purpose: "Avans conform factura EBP000555001" };
    const s2 = {
      purchases: [purchase("000555001", "PRE", 900, "2026-01-12")],
      debits: [pre],
      cards: [],
      refundedByTx: new Map(),
      categories: new Map(),
      ownIdno: null,
    } as unknown as SupplierSources;
    const cut: Cutover = { start: "2026-01-10", windowStart: "2025-10-10", carryMonths: 3, manualStarts: new Map() };
    const sug: SupplierAllocationRow = { ...alloc("s9", "P_PRE", "000555001", 900), status: "suggested", confidence: 100, reason: null };
    const built = payablesFromContexts({ rows: [row("PRE", 0, "settled")], ctxs: buildSupplierContexts(s2, [sug]), cutover: cut, termDays: 30, now: NOW });
    const inv = built.prepaid[0]!.invoices[0]!;
    expect(inv.seemsPaid).toMatchObject({ allocationIds: ["s9"], beforeStart: true });
  });
});

describe("seemsPaidByInvoice: two suggested payments on one invoice (VITOIL: 5 000 cited + 0,03 by queue)", () => {
  const src = {
    purchases: [purchase("000484651", "VIT", 5000.03, "2026-01-05")],
    debits: [
      { ...debit("P_V", "VIT", 5000, "2026-01-06"), purpose: "conform e-factura Nr.EBP000484651" },
      debit("P_Q", "VIT", 7500, "2026-06-02"),
    ],
    cards: [],
    refundedByTx: new Map(),
    categories: new Map(),
    ownIdno: null,
  } as unknown as SupplierSources;
  const sugs: SupplierAllocationRow[] = [
    { ...alloc("s1", "P_V", "000484651", 5000), status: "suggested", confidence: 73, reason: "Номер указан" },
    { ...alloc("s2", "P_Q", "000484651", 0.03), status: "suggested", confidence: 45, reason: "По очереди" },
  ];

  it("shows the cited 06.01 payment; the 0,03 queue suggestion is not evidence (not counted, not acted on)", () => {
    const built = payablesFromContexts({ rows: [row("VIT", 2499.97, "we_overpaid")], ctxs: buildSupplierContexts(src, sugs), cutover: null, termDays: 30, now: NOW });
    const v = built.prepaid[0]!.invoices[0]!;
    expect(v.seemsPaid).toMatchObject({ allocationIds: ["s1"], paymentId: "P_V", amount: 5000, confidence: 73, more: 0 });
  });
});

describe("seemsPaidByInvoice: strong evidence only (queue suggestions never flag)", () => {
  const base = (debits: unknown[]) =>
    ({
      purchases: [purchase("000900100", "ADV", 104349, "2026-11-10"), purchase("000900200", "ADV", 600, "2026-11-20")],
      debits,
      cards: [],
      refundedByTx: new Map(),
      categories: new Map(),
      ownIdno: null,
    }) as unknown as SupplierSources;
  const fifo = (id: string, pay: string, inv: string, amount: number, confidence = 45): SupplierAllocationRow => ({
    ...alloc(id, pay, inv, amount),
    status: "suggested",
    confidence,
    reason: "По очереди: часть платежа на фактуру",
  });

  it("only a queue (FIFO) suggestion: nothing flagged, the row stays as before (toPay, checkbox)", () => {
    const src = base([debit("P1", "ADV", 50000, "2026-11-25")]);
    const built = payablesFromContexts({
      rows: [row("ADV", -54949, "we_owe")],
      ctxs: buildSupplierContexts(src, [fifo("f1", "P1", "000900100", 50000), fifo("f2", "P1", "000900200", 0, 35)]),
      cutover: null,
      termDays: 30,
      now: NOW,
    });
    const invs = built.suppliers[0]!.invoices;
    expect(invs.every((i) => !i.seemsPaid)).toBe(true);
    expect(invs.map((i) => [i.document, i.toPay])).toEqual([
      ["EBP000900100", 54349],
      ["EBP000900200", 600],
    ]);
    // Still in «Оплаты на подтверждение».
    expect(built.pending.flatMap((g) => g.allocationIds).sort()).toEqual(["f1", "f2"]);
  });

  it("an exact-amount suggestion (≥ 60) flags; an unlinked debit citing the number wins over it", () => {
    const cited = { ...debit("P_C", "ADV", 300, "2026-11-22"), purpose: "Plata partiala factura EBP000900200" };
    const src = base([debit("P_E", "ADV", 600, "2026-11-21"), cited]);
    const exact: SupplierAllocationRow = { ...alloc("e1", "P_E", "000900200", 600), status: "suggested", confidence: 90, reason: "Сумма совпадает с фактурой EBP000900200" };
    const only = payablesFromContexts({ rows: [row("ADV", -104049, "we_owe")], ctxs: buildSupplierContexts(base([debit("P_E", "ADV", 600, "2026-11-21")]), [exact]), cutover: null, termDays: 30, now: NOW });
    expect(only.suppliers[0]!.invoices.find((i) => i.document === "EBP000900200")!.seemsPaid).toMatchObject({ allocationIds: ["e1"], paymentId: "P_E" });

    const both = payablesFromContexts({ rows: [row("ADV", -103749, "we_owe")], ctxs: buildSupplierContexts(src, [exact]), cutover: null, termDays: 30, now: NOW });
    const sp = both.suppliers[0]!.invoices.find((i) => i.document === "EBP000900200")!.seemsPaid!;
    expect(sp).toMatchObject({ paymentId: "P_C", allocationIds: [], paymentAmount: 300, more: 1 });
  });

  it("a cited purpose behind a weak stored suggestion of the same pair: flagged, acting on that row", () => {
    const cited = { ...debit("P_C", "ADV", 600, "2026-11-22"), purpose: "Plata factura EBP000900200" };
    const src = base([cited]);
    const built = payablesFromContexts({
      rows: [row("ADV", -104349, "we_owe")],
      ctxs: buildSupplierContexts(src, [fifo("w1", "P_C", "000900200", 600)]),
      cutover: null,
      termDays: 30,
      now: NOW,
    });
    expect(built.suppliers[0]!.invoices.find((i) => i.document === "EBP000900200")!.seemsPaid).toMatchObject({
      paymentId: "P_C",
      allocationIds: ["w1"],
      amount: 600,
    });
  });

  it("isCitedReason: the engine's cited texts, never amount / queue ones", () => {
    expect(isCitedReason("Номер EBE000484651 указан в назначении платежа; сумма совпадает")).toBe(true);
    expect(isCitedReason("Номер EBE00048465… (обрезан) указан в назначении → EBE000484651")).toBe(true);
    expect(isCitedReason("Номер EBD0003528… (обрезан) подходит к 2 фактурам; выбрана EBD000352804 по сумме")).toBe(true);
    expect(isCitedReason("Платёж = EBO000390294 + EBO000883651 (последние цифры в назначении)")).toBe(true);
    expect(isCitedReason("Сумма совпадает с фактурой EBP1, единственной в окне")).toBe(false);
    expect(isCitedReason("По очереди: самая ранняя неоплаченная фактура EBP1")).toBe(false);
    expect(isCitedReason(null)).toBe(false);
  });
});
