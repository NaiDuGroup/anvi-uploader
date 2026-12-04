import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { attributeCredits } from "@/lib/reconciliation/credits";
import { computeSalesBalances } from "@/lib/reconciliation/report";
import { computeSettlements, type SettlementDebit, type SettlementInput, type SettlementPurchase } from "./balance";
import { summarizeCash } from "./cashPaid";
import { computeChecks, type CheckSupplier, type ChecksInput } from "./checks";
import {
  buildCutover,
  normalizeCutoverSettings,
  phaseOf,
  salesCutover,
  shiftMonths,
  splitLedgerEntries,
  type Cutover,
  type CutoverSalesCredit,
  type CutoverSalesInvoice,
} from "./cutover";
import { formatCutoverWindow } from "./labels";
import { toSupplierCard, type SupplierContext } from "./supplierMatchLoad";
import type { SettlementRow } from "./types";

const day = (s: string) => new Date(`${s}T10:00:00.000Z`);
const OWN = "1023600000396";
const CLIENT = "1010600000001";
const SUPPLIER = "1004600016671";

const S2026 = buildCutover({ startDate: "2026-01-01", carryMonths: 3 });

type Sale = { total: number; date: string; receipt?: string };
type Pay = { id: string; amount: number; date: string; allocatedTo?: string };
type Purchase = { total: number; date: string; doc: string; cash?: string; receipt?: string };
type Out = { id: string; amount: number; date: string; linked?: string[] };

function run(opts: {
  cutover: Cutover | null;
  sales?: Sale[];
  payments?: Pay[];
  purchases?: Purchase[];
  debits?: Out[];
  opening?: { amount: number; date: string };
  now?: string;
}): { rows: SettlementRow[]; byIdno: (idno: string) => SettlementRow | undefined } {
  const invoices: CutoverSalesInvoice[] = (opts.sales ?? []).map((s) => ({
    buyerIdno: CLIENT,
    buyerName: "Client SRL",
    totalAmount: s.total,
    issueDate: day(s.date),
    receiptSettledAt: s.receipt ? day(s.receipt) : null,
  }));
  const credits: CutoverSalesCredit[] = (opts.payments ?? []).map((p) => ({
    id: p.id,
    amount: p.amount,
    bookingDate: day(p.date),
    counterpartyIdno: CLIENT,
    matchStatus: p.allocatedTo ? "MANUAL" : "UNMATCHED",
    allocations: p.allocatedTo ? [{ amount: p.amount, buyerIdno: CLIENT, invoiceDate: day(p.allocatedTo) }] : [],
  }));
  const purchases: SettlementPurchase[] = (opts.purchases ?? []).map((p) => ({
    supplierIdno: SUPPLIER,
    supplierName: "Supplier SRL",
    totalAmount: p.total,
    issueDate: day(p.date),
    document: p.doc,
    receipt: p.receipt ? { ref: null, method: "cash", date: day(p.receipt) } : null,
    cash: p.cash ? { date: day(p.cash), source: "till" } : null,
  }));
  const debits: SettlementDebit[] = (opts.debits ?? []).map((d) => ({
    id: d.id,
    amount: d.amount,
    bookingDate: day(d.date),
    counterpartyIdno: SUPPLIER,
    counterpartyName: "Supplier SRL",
    txTypeCode: "1",
    documentNumber: d.id,
    linkedDates: d.linked?.map(day),
  }));
  const cut = opts.cutover && opts.opening
    ? buildCutover(
        { startDate: opts.cutover.start, carryMonths: opts.cutover.carryMonths },
        new Map([[CLIENT, opts.opening.date]]),
      )
    : opts.cutover;
  const input: SettlementInput = {
    ownIdno: OWN,
    operationalIdnos: new Set(),
    sales: new Map(),
    salesSides: salesCutover({ cutover: cut, invoices, credits, refunds: [] }),
    salesInvoices: invoices.map((i, n) => ({
      buyerIdno: i.buyerIdno,
      totalAmount: i.totalAmount,
      issueDate: i.issueDate,
      document: `S${n}`,
    })),
    credits: credits.map((c) => ({
      id: c.id,
      amount: c.amount,
      bookingDate: c.bookingDate,
      counterpartyIdno: c.counterpartyIdno,
      matchStatus: c.matchStatus,
      allocatedBuyerIdnos: c.allocations.map((a) => a.buyerIdno!),
      documentNumber: c.id,
    })),
    purchases,
    debits,
    refundedByTx: new Map(),
    categories: new Map(),
    openingBalances: opts.opening ? new Map([[CLIENT, opts.opening.amount]]) : new Map(),
    openingDates: opts.opening ? new Map([[CLIENT, new Date(`${opts.opening.date}T00:00:00.000Z`)]]) : new Map(),
    cutover: cut,
    now: day(opts.now ?? "2026-03-01"),
  };
  const { rows } = computeSettlements(input);
  return { rows, byIdno: (idno) => rows.find((r) => r.idno === idno) };
}

describe("cutover settings", () => {
  it("defaults: 2026-01-01, 3 months → window from 2025-10-01", () => {
    const s = normalizeCutoverSettings(null);
    expect(s).toEqual({ startDate: "2026-01-01", carryMonths: 3 });
    expect(buildCutover(s).windowStart).toBe("2025-10-01");
    expect(normalizeCutoverSettings({ startDate: new Date("2026-02-01T00:00:00Z"), carryMonths: 99 })).toEqual({
      startDate: "2026-02-01",
      carryMonths: 3,
    });
  });

  it("month shift clamps to the month end", () => {
    expect(shiftMonths("2026-05-31", 3)).toBe("2026-02-28");
    expect(shiftMonths("2026-01-01", 0)).toBe("2026-01-01");
    expect(shiftMonths("2026-01-15", 13)).toBe("2024-12-15");
  });

  it("phases: archive / window / live by Chișinău day; links follow a written-off invoice", () => {
    expect(phaseOf(S2026, CLIENT, day("2025-09-30"))).toBe("archive");
    expect(phaseOf(S2026, CLIENT, day("2025-10-01"))).toBe("window");
    expect(phaseOf(S2026, CLIENT, day("2025-12-31"))).toBe("window");
    // 31.12 23:30 UTC is already 01.01 in Chișinău.
    expect(phaseOf(S2026, CLIENT, new Date("2025-12-31T23:30:00Z"))).toBe("live");
    expect(phaseOf(S2026, CLIENT, day("2026-01-05"), [day("2025-08-01")])).toBe("archive");
    expect(phaseOf(S2026, CLIENT, day("2026-01-05"), [day("2025-12-01")])).toBe("live");
    expect(phaseOf(null, CLIENT, day("2020-01-01"))).toBe("live");
  });

  it("window label: окт–дек 2025 / Oct–Dec 2025, across years, none without carry-over", () => {
    expect(formatCutoverWindow("2025-10-01", "2026-01-01", "ru")).toBe("окт–дек 2025");
    expect(formatCutoverWindow("2025-10-01", "2026-01-01", "en")).toBe("Oct–Dec 2025");
    expect(formatCutoverWindow("2025-11-01", "2026-02-01", "ru")).toMatch(/^нояб.* 2025 – янв.* 2026$/);
    expect(formatCutoverWindow("2025-12-01", "2026-01-01", "ro")).toMatch(/2025$/);
    expect(formatCutoverWindow("2026-01-01", "2026-01-01", "ru")).toBeNull();
  });
});

describe("opening from the carry-over window", () => {
  it("December invoice paid in January: opening debt, closed by the payment — no debt, no overpayment", () => {
    const { byIdno } = run({
      cutover: S2026,
      sales: [{ total: 1000, date: "2025-12-10" }],
      payments: [{ id: "p1", amount: 1000, date: "2026-01-15" }],
    });
    const row = byIdno(CLIENT)!;
    expect(row.openingBalance).toBe(1000);
    expect(row.openingSource).toBe("auto");
    expect(row.receivedFromThem).toBe(1000);
    expect(row.salesInvoiced).toBe(0);
    expect(row.balance).toBe(0);
    expect(row.state).toBe("settled");
    expect(row.flags).toEqual([]);
  });

  it("supplier: December invoice paid by transfer in January → settled", () => {
    const { byIdno } = run({
      cutover: S2026,
      purchases: [{ total: 400, date: "2025-12-20", doc: "EA1" }],
      debits: [{ id: "d1", amount: 400, date: "2026-01-10" }],
    });
    const row = byIdno(SUPPLIER)!;
    expect(row.openingBalance).toBe(-400);
    expect(row.balance).toBe(0);
    expect(row.state).toBe("settled");
    expect(row.flags.some((f) => f.kind === "supplier_overpaid")).toBe(false);
  });

  it("a window payment with no window invoice is an advance carried over", () => {
    const { byIdno } = run({
      cutover: S2026,
      sales: [{ total: 300, date: "2026-02-01" }],
      payments: [{ id: "p1", amount: 300, date: "2025-11-15" }],
    });
    const row = byIdno(CLIENT)!;
    expect(row.openingBalance).toBe(-300);
    expect(row.balance).toBe(0);
  });

  it("an unpaid invoice older than the window is written off (no row at all)", () => {
    const { byIdno } = run({
      cutover: S2026,
      sales: [{ total: 5000, date: "2025-06-01" }],
      purchases: [{ total: 700, date: "2024-03-01", doc: "OLD1" }],
    });
    expect(byIdno(CLIENT)).toBeUndefined();
    expect(byIdno(SUPPLIER)).toBeUndefined();
  });

  it("a payment after the start for an invoice before the window is written off with it", () => {
    const { byIdno } = run({
      cutover: S2026,
      sales: [{ total: 800, date: "2025-08-01" }],
      payments: [{ id: "p1", amount: 800, date: "2026-01-20", allocatedTo: "2025-08-01" }],
      purchases: [{ total: 250, date: "2025-07-01", doc: "EA9", cash: "2026-01-12" }],
      debits: [{ id: "d9", amount: 90, date: "2026-02-02", linked: ["2025-05-05"] }],
    });
    expect(byIdno(CLIENT)).toBeUndefined();
    expect(byIdno(SUPPLIER)).toBeUndefined();
  });

  it("B/f receipt after the start on a window invoice closes the opening debt", () => {
    const { byIdno } = run({
      cutover: S2026,
      sales: [{ total: 120, date: "2025-12-29", receipt: "2026-01-03" }],
    });
    const row = byIdno(CLIENT)!;
    expect(row.openingBalance).toBe(120);
    expect(row.balance).toBe(0);
  });

  it("a manual opening (on/after the start) overrides the automatic one; one before the start is ignored", () => {
    const base = {
      cutover: S2026,
      sales: [
        { total: 1000, date: "2025-12-10" },
        { total: 200, date: "2026-01-20" },
      ],
    };
    const manual = run({ ...base, opening: { amount: 500, date: "2026-01-01" } }).byIdno(CLIENT)!;
    expect(manual.openingBalance).toBe(500);
    expect(manual.openingSource).toBe("manual");
    expect(manual.balance).toBe(700);

    // Dated later than the start: it is that party's start, documents before it do not count.
    const later = run({ ...base, opening: { amount: 50, date: "2026-02-01" } }).byIdno(CLIENT)!;
    expect(later.openingBalance).toBe(50);
    expect(later.balance).toBe(50);

    const old = run({ ...base, opening: { amount: 500, date: "2025-12-31" } }).byIdno(CLIENT)!;
    expect(old.openingSource).toBe("auto");
    expect(old.openingBalance).toBe(1000);
    expect(old.balance).toBe(1200);
  });

  it("changing the start date recomputes", () => {
    const data = {
      sales: [{ total: 1000, date: "2025-12-10" }],
      payments: [{ id: "p1", amount: 1000, date: "2026-01-15" }],
    };
    // Start 01.02.2026, 1 month carry-over: the December invoice is written off, the
    // January payment becomes a carried-over advance.
    const feb = run({ ...data, cutover: buildCutover({ startDate: "2026-02-01", carryMonths: 1 }) }).byIdno(CLIENT)!;
    expect(feb.openingBalance).toBe(-1000);
    expect(feb.state).toBe("they_overpaid");
    // …unless the payment is linked to that invoice: then both are history.
    const linked = run({
      sales: data.sales,
      payments: [{ id: "p1", amount: 1000, date: "2026-01-15", allocatedTo: "2025-12-10" }],
      cutover: buildCutover({ startDate: "2026-02-01", carryMonths: 1 }),
    });
    expect(linked.byIdno(CLIENT)).toBeUndefined();
    // Start 01.12.2025: both documents count, nothing carried.
    const dec = run({ ...data, cutover: buildCutover({ startDate: "2025-12-01", carryMonths: 3 }) }).byIdno(CLIENT)!;
    expect(dec.openingBalance).toBe(0);
    expect(dec.salesInvoiced).toBe(1000);
    expect(dec.balance).toBe(0);
  });

  it("debt age starts at the start date for a carried-over debt", () => {
    const { byIdno } = run({
      cutover: S2026,
      sales: [
        { total: 1000, date: "2025-10-05" },
        { total: 300, date: "2026-02-10" },
      ],
      now: "2026-03-02",
    });
    const row = byIdno(CLIENT)!;
    expect(row.state).toBe("they_owe");
    expect(row.balance).toBe(1300);
    expect(row.debtSince!.slice(0, 10)).toBe("2026-01-01");
    expect(row.debtDays).toBe(60);
    // The opening is not an invoice.
    expect(row.openInvoiceCount).toBe(1);
  });

  it("cash summary counts every mark and flags the pre-start ones", () => {
    const input: SettlementInput = {
      ownIdno: OWN,
      operationalIdnos: new Set(),
      sales: new Map(),
      salesInvoices: [],
      credits: [],
      purchases: [
        { supplierIdno: SUPPLIER, supplierName: "S", totalAmount: 100, issueDate: day("2025-05-01"), document: "A", cash: { date: day("2025-05-01"), source: "owner" } },
        { supplierIdno: SUPPLIER, supplierName: "S", totalAmount: 40, issueDate: day("2026-01-05"), document: "B", cash: { date: day("2026-01-05"), source: "till" } },
      ],
      debits: [],
      refundedByTx: new Map(),
      categories: new Map(),
      cutover: S2026,
    };
    const { summary } = computeSettlements(input);
    expect(summary.cashPaid.count).toBe(2);
    expect(summary.cashPaid.sum).toBe(140);
    expect(summary.cashPaid.beforeStart).toEqual({ count: 1, sum: 100 });
    expect(summarizeCash([{ amount: 5, source: "till" }]).beforeStart).toEqual({ count: 0, sum: 0 });
  });
});

describe("salesCutover with everything live equals «Должники»", () => {
  it("same debits / paid per buyer as computeSalesBalances", () => {
    const early = buildCutover({ startDate: "2000-01-01", carryMonths: 0 });
    const D = (n: number) => new Prisma.Decimal(n);
    const invoices = [
      { buyerIdno: CLIENT, buyerName: "C", totalAmount: 500, issueDate: day("2025-01-01"), receiptSettledAt: day("2025-01-02") },
      { buyerIdno: CLIENT, buyerName: "C", totalAmount: 300, issueDate: day("2025-02-01"), receiptSettledAt: null },
      { buyerIdno: SUPPLIER, buyerName: "S", totalAmount: 90, issueDate: day("2025-02-01"), receiptSettledAt: null },
    ];
    const credits = [
      { id: "c1", amount: 400, bookingDate: day("2025-02-10"), counterpartyIdno: CLIENT, matchStatus: "UNMATCHED", allocations: [] },
      { id: "c2", amount: 150, bookingDate: day("2025-02-11"), counterpartyIdno: SUPPLIER, matchStatus: "MANUAL", allocations: [{ amount: 90, buyerIdno: CLIENT, invoiceDate: day("2025-02-01") }] },
      { id: "c3", amount: 70, bookingDate: day("2025-03-01"), counterpartyIdno: SUPPLIER, matchStatus: "HISTORICAL", allocations: [] },
    ];
    const sides = salesCutover({ cutover: early, invoices, credits, refunds: [] });
    const attribution = attributeCredits(
      credits.map((c) => ({ id: c.id, amount: D(c.amount), counterpartyIdno: c.counterpartyIdno, matchStatus: c.matchStatus })),
      credits.flatMap((c) =>
        c.allocations.map((a) => ({
          bankTransactionId: c.id,
          amount: D(a.amount),
          bankTransaction: { direction: "CREDIT" },
          fiscalInvoice: { buyerIdno: a.buyerIdno },
        })),
      ),
      [],
    );
    const old = computeSalesBalances(
      invoices.map((i) => ({ ...i, totalAmount: D(i.totalAmount), clientId: null, redirections: null })),
      attribution,
      new Map(),
    );
    for (const idno of [CLIENT, SUPPLIER]) {
      expect(sides.get(idno)!.debits / 100).toBe(Number(old.get(idno)!.debits));
      expect(sides.get(idno)!.paid / 100).toBe(Number(old.get(idno)!.paid));
      expect(sides.get(idno)!.windowNet).toBe(0);
    }
  });
});

describe("ledger split agrees with the list", () => {
  it("window net of the entries = the list's automatic opening", () => {
    const entries = [
      { date: day("2025-09-01").toISOString(), amount: 999 },
      { date: day("2025-12-10").toISOString(), amount: 1000 },
      { date: day("2025-11-02").toISOString(), amount: -200 },
      { date: day("2026-01-15").toISOString(), amount: -800, linkedDates: [day("2025-12-10").toISOString()] },
      { date: day("2026-01-20").toISOString(), amount: -50, linkedDates: [day("2025-08-01").toISOString()] },
    ];
    const { live, archive, windowNet } = splitLedgerEntries(S2026, CLIENT, entries);
    expect(windowNet).toBe(800);
    expect(live.map((e) => e.amount)).toEqual([-800]);
    expect(archive.map((e) => [e.amount, e.carried])).toEqual([
      [999, false],
      [1000, true],
      [-200, true],
      [-50, false],
    ]);
  });
});

describe("checks before the start vanish", () => {
  const NOW = day("2026-03-01");
  const base = (extra: Partial<ChecksInput>): ChecksInput => ({
    now: NOW,
    rows: [],
    suppliers: new Map(),
    matchingRan: true,
    cards: { unattributedCount: 0, unattributedSum: 0 },
    lowConfidenceSales: [],
    vatSales: [],
    vatPurchases: [],
    ...extra,
  });

  it("VAT anomalies, unmatched payments and low-confidence matches before the start are gone", () => {
    const supplier: CheckSupplier = {
      idno: SUPPLIER,
      payments: [
        { id: "old", amount: 100, date: day("2025-11-01"), kind: "bank", document: "1" },
        { id: "new", amount: 60, date: day("2026-01-10"), kind: "bank", document: "2" },
        // After the start, but confirmed against a written-off invoice only.
        { id: "linked", amount: 30, date: day("2026-01-12"), kind: "bank", document: "3" },
      ],
      invoices: [{ id: "inv-old", document: "OLD", total: 30, issueDate: day("2025-07-01"), paidOnSpot: false }],
      allocations: [{ paymentId: "linked", invoiceId: "inv-old", amount: 30, status: "confirmed" }],
    };
    const input = base({
      suppliers: new Map([[SUPPLIER, supplier]]),
      vatSales: [
        { id: "v1", document: "OLDVAT", idno: CLIENT, total: 100, vat: 200, date: day("2025-12-01") },
        { id: "v2", document: "NEWVAT", idno: CLIENT, total: 100, vat: 200, date: day("2026-01-05") },
      ],
      lowConfidenceSales: [
        { allocationId: "a1", idno: CLIENT, name: null, amount: 10, date: day("2025-12-20"), confidence: 10, document: "X" },
      ],
    });
    const without = computeChecks(input);
    expect(without.some((s) => s.documents.includes("OLDVAT"))).toBe(true);
    expect(without.find((s) => s.type === "payment_unmatched")?.count).toBe(2);
    expect(without.some((s) => s.type === "low_confidence_sales")).toBe(true);

    const cut = computeChecks({ ...input, cutover: S2026 });
    expect(cut.some((s) => s.documents.includes("OLDVAT"))).toBe(false);
    expect(cut.some((s) => s.documents.includes("NEWVAT"))).toBe(true);
    const unmatched = cut.find((s) => s.type === "payment_unmatched")!;
    expect(unmatched.count).toBe(1);
    expect(unmatched.documents).toEqual(["2"]);
    expect(cut.some((s) => s.type === "low_confidence_sales")).toBe(false);
  });
});

describe("supplier card: pre-start invoices are «до начала учёта»", () => {
  it("unpaid before the start → before_start; after the start stays unpaid", () => {
    const ctx: SupplierContext = {
      idno: SUPPLIER,
      name: "S",
      category: "supplier",
      payments: [],
      allocations: [],
      invoices: [
        { id: "a", seria: "EA", number: "1", document: "EA1", total: 100, issueDate: day("2025-11-01"), paidOnSpot: false, supplierName: "S", receiptRef: null, receiptMethod: null, receiptDate: null },
        { id: "b", seria: "EA", number: "2", document: "EA2", total: 50, issueDate: day("2026-01-03"), paidOnSpot: false, supplierName: "S", receiptRef: null, receiptMethod: null, receiptDate: null },
      ],
    };
    const card = toSupplierCard(ctx, SUPPLIER, S2026);
    expect(card.invoices.find((i) => i.id === "a")!.status).toBe("before_start");
    expect(card.invoices.find((i) => i.id === "b")!.status).toBe("unpaid");
    expect(card.counts.before_start).toBe(1);
    expect(toSupplierCard(ctx, SUPPLIER).invoices.find((i) => i.id === "a")!.status).toBe("unpaid");
  });
});
