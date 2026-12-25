import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { attributeCredits } from "@/lib/reconciliation/credits";
import { computeSalesBalances } from "@/lib/reconciliation/report";
import { computeSettlements, type SettlementDebit, type SettlementInput, type SettlementPurchase } from "./balance";
import { summarizeCash } from "./cashPaid";
import { computeChecks, type CheckSupplier, type ChecksInput } from "./checks";
import {
  buildCutover,
  computeOpening,
  isLive,
  normalizeCutoverSettings,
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

type Sale = { id?: string; total: number; date: string; receipt?: string };
/** `allocatedTo`: sale id (confirmed allocation). */
type Pay = { id: string; amount: number; date: string; allocatedTo?: string };
type Purchase = { id?: string; total: number; date: string; doc: string; cash?: string; receipt?: string };
/** `links`: purchase ids the transfer is confirmed against (amount = the transfer). */
type Out = { id: string; amount: number; date: string; links?: string[] };

function run(opts: {
  cutover: Cutover | null;
  sales?: Sale[];
  payments?: Pay[];
  purchases?: Purchase[];
  debits?: Out[];
  opening?: { amount: number; date: string };
  now?: string;
}): { rows: SettlementRow[]; byIdno: (idno: string) => SettlementRow | undefined } {
  const saleById = new Map((opts.sales ?? []).map((s, n) => [s.id ?? `s${n}`, s]));
  const invoices: CutoverSalesInvoice[] = (opts.sales ?? []).map((s, n) => ({
    id: s.id ?? `s${n}`,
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
    allocations: p.allocatedTo
      ? [{ amount: p.amount, buyerIdno: CLIENT, invoiceId: p.allocatedTo, invoiceDate: day(saleById.get(p.allocatedTo)!.date) }]
      : [],
  }));
  const purchases: SettlementPurchase[] = (opts.purchases ?? []).map((p) => ({
    id: p.id ?? p.doc,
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
    links: d.links?.map((invoiceId) => ({ invoiceId, amount: d.amount })),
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

  it("live = dated on/after the party's start by Chișinău day", () => {
    expect(isLive(S2026, CLIENT, day("2025-12-31"))).toBe(false);
    // 31.12 23:30 UTC is already 01.01 in Chișinău.
    expect(isLive(S2026, CLIENT, new Date("2025-12-31T23:30:00Z"))).toBe(true);
    expect(isLive(S2026, CLIENT, null)).toBe(true);
    expect(isLive(null, CLIENT, day("2020-01-01"))).toBe(true);
  });

  it("window label: окт–дек 2025 / Oct–Dec 2025, across years, none without carry-over", () => {
    expect(formatCutoverWindow("2025-10-01", "2026-01-01", "ru")).toBe("окт–дек 2025");
    expect(formatCutoverWindow("2025-10-01", "2026-01-01", "en")).toBe("Oct–Dec 2025");
    expect(formatCutoverWindow("2025-11-01", "2026-02-01", "ru")).toMatch(/^нояб.* 2025 – янв.* 2026$/);
    expect(formatCutoverWindow("2025-12-01", "2026-01-01", "ro")).toMatch(/2025$/);
    expect(formatCutoverWindow("2026-01-01", "2026-01-01", "ru")).toBeNull();
  });
});

describe("opening at the start: history minus written-off old invoices", () => {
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

  it("NIKOR: advances paid since 2023 carry over in full — the May invoice closes them → 0", () => {
    const { byIdno } = run({
      cutover: S2026,
      payments: [
        { id: "a1", amount: 2000, date: "2023-11-10" },
        { id: "a2", amount: 4000, date: "2024-03-05" },
        { id: "a3", amount: 3000, date: "2024-09-12" },
        { id: "a4", amount: 2500, date: "2025-02-20" },
        { id: "a5", amount: 2500, date: "2025-09-15" },
        { id: "a6", amount: 1100, date: "2026-04-03" },
      ],
      sales: [{ total: 15100, date: "2026-05-04" }],
      now: "2026-06-01",
    });
    const row = byIdno(CLIENT)!;
    expect(row.openingBalance).toBe(-14000);
    expect(row.receivedFromThem).toBe(1100);
    expect(row.salesInvoiced).toBe(15100);
    expect(row.balance).toBe(0);
    expect(row.state).toBe("settled");
  });

  it("PRUT: payments after the start count in the period even when linked to old invoices", () => {
    const { byIdno } = run({
      cutover: S2026,
      sales: [
        { id: "old1", total: 10000, date: "2024-03-01" },
        { id: "old2", total: 9383.7, date: "2025-05-01" },
      ],
      payments: [
        { id: "p1", amount: 5000, date: "2026-06-11", allocatedTo: "old2" },
        { id: "p2", amount: 2000, date: "2026-07-20", allocatedTo: "old2" },
        { id: "p3", amount: 2383.7, date: "2026-09-04", allocatedTo: "old2" },
      ],
      now: "2026-10-01",
    });
    const row = byIdno(CLIENT)!;
    expect(row.receivedFromThem).toBe(9383.7);
    // old2 is paid by those payments (kept), old1 is written off.
    expect(row.openingBalance).toBe(9383.7);
    expect(row.balance).toBe(0);
    expect(row.state).toBe("settled");
  });

  it("VALRIDI: confirmed links apply before FIFO — the 2023 hole is written off, not pushed onto the window", () => {
    const old2023 = [2000, 2500, 1545, 3000, 2000].map((total, n) => ({
      id: `V23-${n}`,
      total,
      date: `2023-0${n + 3}-10`,
      doc: `V23-${n}`,
    }));
    const paid = [
      { id: "V24-1", total: 1800, date: "2024-06-01", doc: "V24-1" },
      { id: "V25-1", total: 2600, date: "2025-04-01", doc: "V25-1" },
      { id: "V25-W1", total: 3100, date: "2025-10-15", doc: "V25-W1" },
      { id: "V25-W2", total: 2200, date: "2025-11-20", doc: "V25-W2" },
      { id: "V25-W3", total: 1500, date: "2025-12-18", doc: "V25-W3" },
    ];
    const debits = [
      { id: "t1", amount: 1800, date: "2024-06-05", links: ["V24-1"] },
      { id: "t2", amount: 2600, date: "2025-04-03", links: ["V25-1"] },
      { id: "t3", amount: 3100, date: "2025-10-20", links: ["V25-W1"] },
      { id: "t4", amount: 2200, date: "2025-11-25", links: ["V25-W2"] },
      // December invoice paid in January, linked.
      { id: "t5", amount: 1500, date: "2026-01-08", links: ["V25-W3"] },
    ];
    const purchases = [...old2023, ...paid, { id: "V26-12", total: 4725, date: "2026-12-03", doc: "V26-12" }];
    const row = run({ cutover: S2026, purchases, debits, now: "2026-12-04" }).byIdno(SUPPLIER)!;
    expect(row.openingBalance).toBe(-1500); // only the December invoice, paid in January
    expect(row.paidToThem).toBe(1500);
    expect(row.balance).toBe(-4725);
    expect(row.state).toBe("we_owe");
    expect(row.debtSince!.slice(0, 10)).toBe("2026-12-03");

    // Without the links, pure FIFO would push the 11 045 hole onto the window invoices.
    const unlinked = run({
      cutover: S2026,
      purchases,
      debits: debits.map(({ links, ...d }) => (void links, d)),
      now: "2026-12-04",
    }).byIdno(SUPPLIER)!;
    // (window 6 800 carried, January 1 500 paid: −6 800 + 1 500 − 4 725).
    expect(unlinked.balance).toBe(-10025);
  });

  it("an old unpaid invoice is written off (no row at all)", () => {
    const { byIdno } = run({
      cutover: S2026,
      sales: [{ total: 5000, date: "2025-06-01" }],
      purchases: [{ total: 700, date: "2024-03-01", doc: "OLD1" }],
    });
    expect(byIdno(CLIENT)).toBeUndefined();
    expect(byIdno(SUPPLIER)).toBeUndefined();
  });

  it("old payments cover the oldest invoices first; only the old uncovered rest is written off", () => {
    const b = computeOpening(S2026, [
      { side: "sales", date: day("2025-03-01"), amount: 50000 },
      { side: "sales", date: day("2025-11-01"), amount: 30000 },
      { side: "sales", date: day("2025-06-01"), amount: -60000 },
    ]);
    expect(b.sales.writtenOff).toBe(0);
    expect(b.sales.unpaidWindow).toBe(20000);
    expect(b.sales.opening).toBe(20000);
    const c = computeOpening(S2026, [
      { side: "sales", date: day("2025-03-01"), amount: 50000 },
      { side: "sales", date: day("2025-11-01"), amount: 30000 },
      { side: "sales", date: day("2025-06-01"), amount: -20000 },
    ]);
    expect(c.sales.writtenOff).toBe(30000);
    expect(c.sales.opening).toBe(30000);
  });

  it("a January payment confirmed-linked to an old invoice: not written off, no advance → 0", () => {
    const sale = run({
      cutover: S2026,
      sales: [{ id: "old", total: 800, date: "2025-08-01" }],
      payments: [{ id: "p1", amount: 800, date: "2026-01-20", allocatedTo: "old" }],
    }).byIdno(CLIENT)!;
    expect(sale.openingBalance).toBe(800);
    expect(sale.receivedFromThem).toBe(800);
    expect(sale.balance).toBe(0);
    expect(sale.state).toBe("settled");

    const sup = run({
      cutover: S2026,
      purchases: [
        { id: "EA9", total: 250, date: "2025-07-01", doc: "EA9", cash: "2026-01-12" },
        { id: "EA8", total: 90, date: "2025-05-05", doc: "EA8" },
      ],
      debits: [{ id: "d9", amount: 90, date: "2026-02-02", links: ["EA8"] }],
    }).byIdno(SUPPLIER)!;
    expect(sup.openingBalance).toBe(-340);
    expect(sup.paidToThem).toBe(340);
    expect(sup.balance).toBe(0);
    expect(sup.state).toBe("settled");
  });

  it("an old supplier overpayment carries over as we_overpaid", () => {
    const { byIdno } = run({
      cutover: S2026,
      purchases: [{ total: 1000, date: "2024-05-01", doc: "EA1" }],
      debits: [{ id: "d1", amount: 1500, date: "2024-05-10" }],
    });
    const row = byIdno(SUPPLIER)!;
    expect(row.openingBalance).toBe(500);
    expect(row.balance).toBe(500);
    expect(row.state).toBe("we_overpaid");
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
      sales: [{ total: 1000, date: "2025-12-10" }, { total: 300, date: "2025-11-01" }],
      payments: [{ id: "p1", amount: 1000, date: "2026-01-15" }],
    };
    const jan = run({ ...data, cutover: S2026 }).byIdno(CLIENT)!;
    expect(jan.openingBalance).toBe(1300);
    expect(jan.balance).toBe(300);
    // Start 01.02.2026, 1 month carry-over: both invoices are old; the January payment
    // (before the start) covers the oldest first, the rest of December is written off.
    const feb = run({ ...data, cutover: buildCutover({ startDate: "2026-02-01", carryMonths: 1 }) }).byIdno(CLIENT);
    expect(feb).toBeUndefined();
    // Start 01.12.2025: the December invoice and the payment count, November is in the window.
    const dec = run({ ...data, cutover: buildCutover({ startDate: "2025-12-01", carryMonths: 3 }) }).byIdno(CLIENT)!;
    expect(dec.openingBalance).toBe(300);
    expect(dec.salesInvoiced).toBe(1000);
    expect(dec.balance).toBe(300);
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
    // The carried October invoice is «прошлые годы»; the age follows the current one.
    expect(row.debtSince!.slice(0, 10)).toBe("2026-02-10");
    expect(row.debtDays).toBe(20);
    expect(row.openInvoiceCount).toBe(2);
    expect(row).toMatchObject({ debtCurrent: 300, debtPrior: 1000, debtUnsigned: 0 });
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
      expect(sides.get(idno)!.pre).toEqual([]);
    }
  });
});

describe("ledger split agrees with the list", () => {
  it("live payments stay live; the opening follows the same rule", () => {
    const entries = [
      { date: day("2025-03-01").toISOString(), amount: 999, side: "sales" as const, invoiceKey: "OLD" },
      { date: day("2025-04-01").toISOString(), amount: 500, side: "sales" as const, invoiceKey: "OLD2" },
      { date: day("2025-12-10").toISOString(), amount: 1000, side: "sales" as const, invoiceKey: "DEC" },
      { date: day("2025-11-02").toISOString(), amount: -200, side: "sales" as const },
      { date: day("2026-01-15").toISOString(), amount: -800, side: "sales" as const, links: [{ key: "DEC", amount: 800 }] },
      { date: day("2026-01-20").toISOString(), amount: -500, side: "sales" as const, links: [{ key: "OLD2", amount: 500 }] },
    ];
    const { live, archive, opening } = splitLedgerEntries(S2026, CLIENT, entries);
    expect(live.map((e) => e.amount)).toEqual([-800, -500]);
    expect(archive.map((e) => [e.amount, e.carried])).toEqual([
      [999, false],
      [500, false],
      [1000, true],
      [-200, true],
    ]);
    // 200 covers OLD first; OLD's rest 799 written off, OLD2 kept (paid later), DEC carried.
    expect(opening.sales.writtenOff).toBe(79900);
    expect(opening.sales.linkedOld).toBe(50000);
    expect(opening.sales.unpaidWindow).toBe(100000);
    expect(opening.opening).toBe(150000);
  });
});

describe("ledger split applies confirmed links before FIFO (same as the list)", () => {
  it("an old unlinked hole is written off; the linked window invoice is paid", () => {
    const entries = [
      { date: day("2023-05-01").toISOString(), amount: -1000, side: "purchase" as const, invoiceKey: "OLD" },
      { date: day("2025-11-01").toISOString(), amount: -700, side: "purchase" as const, invoiceKey: "NOV" },
      { date: day("2025-11-05").toISOString(), amount: 700, side: "purchase" as const, links: [{ key: "NOV", amount: 700 }] },
    ];
    const { opening } = splitLedgerEntries(S2026, SUPPLIER, entries);
    expect(opening.purchases.writtenOff).toBe(-100000);
    expect(opening.opening).toBe(0);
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
        // After the start, confirmed against an old invoice: stays (and is linked).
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
