import { describe, expect, it } from "vitest";
import {
  attachTransferRequests,
  transferRequestedInvoices,
  buildPayableSupplier,
  bulkSelectableIds,
  buildPrepaidSupplier,
  isPrepaidSupplier,
  DEFAULT_SUPPLIER_TERM_DAYS,
  groupPendingLinks,
  idsAtConfidence,
  splitPendingByStart,
  isSupplierInvoiceDue,
  normalizeSupplierTermDays,
  payableInvoices,
  selectedInvoicesAmount,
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

describe("supplier with our advance (block «Неоплаченные фактуры при авансе у поставщика»)", () => {
  it("lists every open invoice in full, owes 0, nothing «пора платить», advance kept", () => {
    const s = buildPrepaidSupplier({
      idno: "1006600037216",
      name: "MENAJ LUX",
      advance: 3303,
      open: [
        { id: "a", document: "EBP000774444", issueDate: day("2026-12-24"), total: 8378.04, left: 8378.04 },
        { id: "b", document: "EBP000700000", issueDate: day("2026-10-01"), total: 500, left: 200 },
        { id: "z", document: "EBP000000000", issueDate: day("2026-10-02"), total: 100, left: 0 },
      ],
      now: NOW,
      termDays: 30,
      inOrder: new Map([["b", { orderId: "o", status: "sent", documentNumber: "261225001" }]]),
    });
    expect(isPrepaidSupplier(s)).toBe(true);
    expect(s.owed).toBe(0);
    expect(s.advance).toBe(3303);
    expect(s.withoutInvoice).toBe(0);
    expect(s.invoices.map((i) => [i.document, i.toPay, i.due])).toEqual([
      ["EBP000700000", 200, false],
      ["EBP000774444", 8378.04, false],
    ]);
    expect(s.invoices[0]!.order?.orderId).toBe("o");
    expect(s.dueCount).toBe(0);
    expect(s.dueAmount).toBe(0);
    expect(s.oldestDays).toBeGreaterThan(80);
    // Not in the page totals.
    expect(summarizePayables([], { total: 3303, count: 1 })).toMatchObject({ owed: 0, owedCount: 0, due: 0 });
    // Selection sums its invoices like any other row.
    expect(selectionTotal([s], new Set(["a"]))).toEqual({ count: 1, total: 8378.04 });
  });

  it("normal suppliers are not «prepaid»", () => {
    const s = buildPayableSupplier({ idno: "1", name: "X", owed: 10, open: [], now: NOW, termDays: 30 });
    expect(isPrepaidSupplier(s)).toBe(false);
  });
});

describe("invoices closed by our advance (supplier in our debt)", () => {
  // CASA MOROSAN: EBP000678623 6 715,55 + EBP000713635 14 443,10 without confirmed links; an
  // unlinked payment of 7 164,65 leaves the balance at 13 994,00.
  const casaOpen = [
    { id: "c1", document: "EBP000678623", issueDate: day("2026-12-22"), total: 6715.55, left: 6715.55, noPayments: true },
    { id: "c2", document: "EBP000713635", issueDate: day("2026-12-23"), total: 14443.1, left: 14443.1, noPayments: true },
  ];
  const casa = (over: Partial<Parameters<typeof buildPayableSupplier>[0]> = {}) =>
    buildPayableSupplier({ idno: "1017600052185", name: "CASA MOROSAN S.R.L.", owed: 13994, open: casaOpen, now: NOW, termDays: 30, ...over });

  it("lists the covered invoice dimmed (toPay 0, not due), the other invoice exactly as before", () => {
    const s = casa();
    expect(s.invoices.map((i) => [i.document, i.toPay, i.left, Boolean(i.coveredByAdvance), i.due])).toEqual([
      ["EBP000678623", 0, 6715.55, true, false],
      ["EBP000713635", 13994, 14443.1, false, false],
    ]);
    expect(s.owed).toBe(13994);
    expect(s.withoutInvoice).toBe(0);
    expect(s.dueAmount).toBe(0);
    expect(s.dueCount).toBe(0);
    // Age of the debt comes from the invoices behind it, not the covered one.
    expect(s.oldestDays).toBe(s.invoices[1]!.days);
    expect(summarizePayables([s], { total: 0, count: 0 })).toMatchObject({ owed: 13994, owedCount: 1, due: 0, dueCount: 0 });
  });

  it("covered rows are never «пора платить» and add nothing to the totals", () => {
    const old = [
      { id: "o1", document: "OLD1", issueDate: day("2026-09-01"), total: 1000, left: 1000, noPayments: true },
      { id: "o2", document: "NEW1", issueDate: day("2026-10-01"), total: 500, left: 500, noPayments: true },
    ];
    const without = buildPayableSupplier({ idno: "1", name: "X", owed: 500, open: old.map(({ noPayments: _n, ...i }) => i), now: NOW, termDays: 30 });
    const withCovered = buildPayableSupplier({ idno: "1", name: "X", owed: 500, open: old, now: NOW, termDays: 30 });
    expect(without.invoices.map((i) => i.document)).toEqual(["NEW1"]);
    expect(withCovered.invoices.map((i) => [i.document, i.due, i.toPay])).toEqual([
      ["OLD1", false, 0],
      ["NEW1", true, 500],
    ]);
    for (const k of ["owed", "dueAmount", "dueCount", "oldestDays", "withoutInvoice"] as const) {
      expect(withCovered[k]).toEqual(without[k]);
    }
    expect(summarizePayables([withCovered], { total: 0, count: 0 })).toEqual(summarizePayables([without], { total: 0, count: 0 }));
  });

  it("only invoices without any confirmed payment, from the start date, are listed as covered", () => {
    const s = buildPayableSupplier({
      idno: "1",
      name: "X",
      owed: 100,
      open: [
        { id: "p", document: "PARTIAL", issueDate: day("2026-11-01"), total: 900, left: 400 },
        { id: "b", document: "BEFORE", issueDate: day("2025-12-20"), total: 300, left: 300, beforeStart: true, noPayments: true },
        { id: "u", document: "UNPAID", issueDate: day("2026-11-02"), total: 250, left: 250, noPayments: true },
        { id: "n", document: "NEWEST", issueDate: day("2026-12-01"), total: 100, left: 100, noPayments: true },
      ],
      now: NOW,
      termDays: 30,
    });
    expect(s.invoices.map((i) => [i.document, Boolean(i.coveredByAdvance)])).toEqual([
      ["UNPAID", true],
      ["NEWEST", false],
    ]);
  });

  it("a covered invoice in an active order carries the order", () => {
    const s = casa({ inOrder: new Map([["c1", { orderId: "o", status: "sent", documentNumber: "261225001" }]]) });
    expect(s.invoices[0]!.order?.orderId).toBe("o");
    expect(s.invoices[0]!.coveredByAdvance).toBe(true);
    expect(selectionTotal([s], new Set(["c1", "c2"]))).toEqual({ count: 1, total: 13994 });
  });

  it("selection: normal only = «к оплате»; with a covered one = every selected invoice in full", () => {
    const s = casa();
    expect(selectionTotal([s], new Set(["c2"]))).toEqual({ count: 1, total: 13994 });
    expect(selectionTotal([s], new Set(["c1", "c2"]))).toEqual({ count: 2, total: 21158.65 });
    expect(selectionTotal([s], new Set(["c1"]))).toEqual({ count: 1, total: 6715.55 });
    expect(selectedInvoicesAmount(s.invoices)).toBe(21158.65);
  });
});

describe("bulkSelectableIds (supplier checkbox)", () => {
  it("leaves out invoices in an order, closed by an advance or «похоже, уже оплачена»", () => {
    const sp = { allocationIds: [], paymentId: "p", paymentDate: null, paymentAmount: 1, paymentKind: null, paymentDocument: null, amount: 1, confidence: 90, reason: null, more: 0 };
    expect(
      bulkSelectableIds([
        { id: "a" },
        { id: "b", order: { orderId: "o", status: "sent", documentNumber: "1" } },
        { id: "c", coveredByAdvance: true },
        { id: "d", seemsPaid: sp },
        { id: "e", seemsPaid: null },
      ]),
    ).toEqual(["a", "e"]);
  });

  it("payableInvoices / buildPayableSupplier carry `seemsPaid` to the listed and the covered rows", () => {
    const sp = { allocationIds: ["s"], paymentId: "p", paymentDate: null, paymentAmount: 100, paymentKind: "bank" as const, paymentDocument: "1", amount: 100, confidence: 80, reason: null, more: 0 };
    const s = buildPayableSupplier({
      idno: "1",
      name: "X",
      owed: 50,
      open: [
        { id: "old", document: "OLD", issueDate: new Date("2026-01-01T00:00:00Z"), total: 100, left: 100, noPayments: true, seemsPaid: sp },
        { id: "new", document: "NEW", issueDate: new Date("2026-12-01T00:00:00Z"), total: 50, left: 50, seemsPaid: sp },
      ],
      now: new Date("2026-12-25T00:00:00Z"),
      termDays: 30,
    });
    expect(s.invoices.map((i) => [i.id, Boolean(i.coveredByAdvance), i.seemsPaid?.allocationIds])).toEqual([
      ["old", true, ["s"]],
      ["new", false, ["s"]],
    ]);
    // Debt numbers unchanged by the flag.
    expect(s.owed).toBe(50);
    expect(s.invoices.find((i) => i.id === "new")!.toPay).toBe(50);
  });
});

describe("«Попросили перечислить» (Telegram bot, stage 2)", () => {
  const sup = buildPayableSupplier({
    idno: "1003600012345",
    name: "RECLAMSERVICE SRL",
    owed: 1000,
    open: [
      { id: "a", document: "EBP1", issueDate: day("2026-12-20"), total: 750, left: 750, noPayments: true },
      { id: "b", document: "EBP2", issueDate: day("2026-12-22"), total: 250, left: 250, noPayments: true },
    ],
    now: NOW,
    termDays: 30,
  });
  const other = buildPayableSupplier({
    idno: "1002",
    name: "OTHER",
    owed: 100,
    open: [{ id: "c", document: "X1", issueDate: day("2026-12-10"), total: 100, left: 100, noPayments: true }],
    now: NOW,
    termDays: 30,
  });

  it("puts the chip on listed (unpaid) invoices only; a paid one is not listed, so no chip", () => {
    const req = new Map([
      ["b", { byName: "Виталий", at: "2026-12-26T10:00:00.000Z" }],
      ["paid-elsewhere", { byName: "Ангелина", at: "2026-12-20T10:00:00.000Z" }],
    ]);
    const [s1, s2] = attachTransferRequests([sup, other], req);
    expect(s1!.invoices.find((i) => i.id === "b")!.transferRequest).toEqual({ byName: "Виталий", at: "2026-12-26T10:00:00.000Z" });
    expect(s1!.invoices.find((i) => i.id === "a")!.transferRequest).toBeUndefined();
    expect(s2).toBe(other);
    expect(transferRequestedInvoices([s1!, s2!]).map((i) => i.id)).toEqual(["b"]);
    // Pre-selection uses the supplier-checkbox rule.
    expect(bulkSelectableIds(transferRequestedInvoices([s1!, s2!]))).toEqual(["b"]);
  });

  it("an invoice already in an active maib payment order gets no chip and is not counted in the filter", () => {
    const req = new Map([["b", { byName: "Анатолий", at: "2026-12-26T10:00:00.000Z" }]]);
    const inOrder = { ...sup, invoices: sup.invoices.map((i) => (i.id === "b" ? { ...i, order: { orderId: "o1", status: "succeeded", documentNumber: "261225006" } } : i)) };
    const [s1] = attachTransferRequests([inOrder], req);
    expect(s1!.invoices.find((i) => i.id === "b")!.transferRequest).toBeUndefined();
    expect(transferRequestedInvoices([s1!])).toEqual([]);
  });

  it("no requests → the same suppliers", () => {
    expect(attachTransferRequests([sup], new Map())).toEqual([sup]);
  });
});
