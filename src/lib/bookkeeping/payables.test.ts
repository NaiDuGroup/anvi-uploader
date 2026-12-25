import { describe, expect, it } from "vitest";
import {
  buildPayableSupplier,
  DEFAULT_SUPPLIER_TERM_DAYS,
  groupPendingLinks,
  idsAtConfidence,
  splitPendingByStart,
  isSupplierInvoiceDue,
  normalizeSupplierTermDays,
  payableInvoices,
  selectionTotal,
  sortPayables,
  summarizePayables,
  type PendingLinkInput,
} from "./payables";

const NOW = new Date("2026-12-25T10:00:00.000Z");
const day = (d: string) => new Date(`${d}T12:00:00.000Z`);

describe("supplier payment term", () => {
  it("defaults to 30 and validates", () => {
    expect(DEFAULT_SUPPLIER_TERM_DAYS).toBe(30);
    expect(normalizeSupplierTermDays(undefined)).toBe(30);
    expect(normalizeSupplierTermDays("45")).toBe(45);
    // A term must be at least 1 day (QA #20).
    expect(normalizeSupplierTermDays(0)).toBe(30);
    expect(normalizeSupplierTermDays(1)).toBe(1);
    expect(normalizeSupplierTermDays(-1)).toBe(30);
    expect(normalizeSupplierTermDays(400)).toBe(30);
    expect(normalizeSupplierTermDays(1.5)).toBe(30);
  });
  it("«пора платить» = strictly more days than the term", () => {
    expect(isSupplierInvoiceDue(31, 30)).toBe(true);
    expect(isSupplierInvoiceDue(30, 30)).toBe(false);
    expect(isSupplierInvoiceDue(null, 30)).toBe(false);
    expect(isSupplierInvoiceDue(1, 0)).toBe(true);
  });
});

describe("invoices behind a supplier debt", () => {
  const open = [
    { id: "a", document: "A1", issueDate: day("2026-10-01"), total: 1000, left: 1000 },
    { id: "b", document: "B1", issueDate: day("2026-11-20"), total: 500, left: 500 },
    { id: "c", document: "C1", issueDate: day("2026-12-20"), total: 300, left: 300 },
  ];

  it("owed covers all → every invoice, oldest first, days and due by the term", () => {
    const r = payableInvoices(open, 1800, NOW, 30);
    expect(r.invoices.map((i) => [i.id, i.toPay, i.days, i.due])).toEqual([
      ["a", 1000, 85, true],
      ["b", 500, 35, true],
      ["c", 300, 5, false],
    ]);
    expect(r.withoutInvoice).toBe(0);
  });

  it("a carry-over invoice before the start fills the opening remainder and keeps its chip (LAMODA, QA #19)", () => {
    const withOld = [{ id: "w", document: "EBD000947300", issueDate: day("2025-12-17"), total: 1116, left: 1116, beforeStart: true }, ...open];
    const r = payableInvoices(withOld, 1800 + 1116, NOW, 30);
    expect(r.withoutInvoice).toBe(0);
    // Payable, but not «пора платить» (old debt stays out of the «Сегодня» counts).
    expect(r.invoices[0]).toMatchObject({ id: "w", toPay: 1116, beforeStart: true, due: false });
    expect(r.invoices.slice(1).every((i) => !i.beforeStart)).toBe(true);
  });

  it("an unlinked payment pays the oldest first: newest invoices stay to pay", () => {
    const r = payableInvoices(open, 600, NOW, 30);
    expect(r.invoices.map((i) => [i.id, i.toPay])).toEqual([
      ["b", 300],
      ["c", 300],
    ]);
  });

  it("debt above the invoices → the rest is without an invoice", () => {
    const r = payableInvoices(open.slice(2), 450.5, NOW, 30);
    expect(r.invoices.map((i) => i.toPay)).toEqual([300]);
    expect(r.withoutInvoice).toBe(150.5);
  });

  it("a longer term moves invoices out of «пора платить»", () => {
    const s = buildPayableSupplier({ idno: "1", name: "X", owed: 1800, open, now: NOW, termDays: 60 });
    expect(s.dueCount).toBe(1);
    expect(s.dueAmount).toBe(1000);
    expect(s.oldestDays).toBe(85);
  });

  it("summary, sort and selection", () => {
    const x = buildPayableSupplier({ idno: "1", name: "X", owed: 1800, open, now: NOW, termDays: 30 });
    const y = buildPayableSupplier({ idno: "2", name: "Y", owed: 5000, open: [], now: NOW, termDays: 30 });
    expect(summarizePayables([x, y], { total: 10, count: 1 })).toEqual({
      owed: 6800,
      owedCount: 2,
      due: 1500,
      dueCount: 1,
      overpaid: 10,
      overpaidCount: 1,
    });
    expect(sortPayables([y, x], "days").map((s) => s.idno)).toEqual(["1", "2"]);
    expect(sortPayables([x, y], "amount").map((s) => s.idno)).toEqual(["2", "1"]);
    expect(selectionTotal([x, y], new Set(["a", "c"]))).toEqual({ count: 2, total: 1300 });
  });
});

describe("«Оплаты на подтверждение»", () => {
  const base: Omit<PendingLinkInput, "allocationId" | "invoiceId" | "amount" | "confidence"> = {
    paymentId: "p1",
    idno: "1",
    name: "X",
    reason: "exact",
    paymentDate: "2026-12-01T00:00:00.000Z",
    paymentAmount: 300,
    paymentKind: "bank",
    paymentDocument: "12",
    invoiceDocument: "A1",
    invoiceDate: null,
    invoiceTotal: 100,
  };
  const links: PendingLinkInput[] = [
    { ...base, allocationId: "x1", invoiceId: "i1", amount: 100, confidence: 95 },
    { ...base, allocationId: "x2", invoiceId: "i2", amount: 200, confidence: 85 },
    { ...base, allocationId: "x2", invoiceId: "i2", amount: 200, confidence: 85 }, // seen from the other context
    { ...base, allocationId: "y1", paymentId: "p2", invoiceId: "i3", amount: 50, confidence: 99, paymentDate: "2026-12-10T00:00:00.000Z" },
  ];

  it("groups per payment, dedupes, lowest confidence counts", () => {
    const g = groupPendingLinks(links);
    expect(g.map((x) => [x.paymentId, x.allocationIds, x.amount, x.confidence])).toEqual([
      ["p2", ["y1"], 50, 99],
      ["p1", ["x1", "x2"], 300, 85],
    ]);
    expect(idsAtConfidence(g, 90)).toEqual(["y1"]);
    expect(idsAtConfidence(g, 80).sort()).toEqual(["x1", "x2", "y1"]);
  });

  it("payments before the accounting start stay out of the queue and the bulk (QA #10)", () => {
    const g = groupPendingLinks(links).map((x) => (x.paymentId === "p1" ? { ...x, beforeStart: true } : x));
    const { current, old } = splitPendingByStart(g);
    expect(current.map((x) => x.paymentId)).toEqual(["p2"]);
    expect(old.map((x) => x.paymentId)).toEqual(["p1"]);
    // «Подтвердить все ≥ 80 %» never takes the old ones (they move the opening balance).
    expect(idsAtConfidence(g, 80)).toEqual(["y1"]);
  });
});
