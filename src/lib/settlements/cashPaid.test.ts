/**
 * «Оплачено наличными»: a cash-marked supplier invoice counts as fully paid in
 * the balance, the debt age, the supplier matching and «Проверить»; never twice
 * with a B/f receipt; unmarking restores the debt.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/invoice/companyProfile", () => ({ getOrCreateCompanyProfile: vi.fn() }));
vi.mock("@/lib/reconciliation/credits", () => ({ loadRefunds: vi.fn() }));

import { computeSettlements, type SettlementInput, type SettlementPurchase } from "./balance";
import {
  cashCsvRows,
  cashMarkBlock,
  groupCashPaid,
  parseCashDay,
  summarizeCash,
  type CashPaidInvoiceDto,
} from "./cashPaid";
import { CASH_PAID_LABELS } from "./cashPaidLabels";
import { computeChecks } from "./checks";
import { ledgerTotals } from "./period";
import { whoParts } from "./simple";
import { getSimpleLabels, whoSentence } from "./simpleLabels";
import { invoicePaymentStatus, suggestSupplierMatches } from "./supplierMatch";
import { buildSupplierContexts, engineAllocations, toSupplierCard, type SupplierSources } from "./supplierMatchLoad";
import type { LedgerEntry } from "./types";

const day = (s: string) => new Date(`${s}T10:00:00.000Z`);
const NOW = day("2026-12-04");
const AGRAF = "1007600053697";

function input(purchases: SettlementPurchase[], extra: Partial<SettlementInput> = {}): SettlementInput {
  return {
    ownIdno: null,
    operationalIdnos: new Set(),
    sales: new Map(),
    salesInvoices: [],
    credits: [],
    purchases,
    debits: [],
    refundedByTx: new Map(),
    categories: new Map(),
    now: NOW,
    ...extra,
  };
}

const inv = (doc: string, total: number, date: string, extra: Partial<SettlementPurchase> = {}): SettlementPurchase => ({
  supplierIdno: AGRAF,
  supplierName: "AGRAF PRIM SRL",
  totalAmount: total,
  issueDate: day(date),
  document: doc,
  ...extra,
});

describe("balance: cash marks", () => {
  it("a cash-marked invoice is fully paid: no debt, separate paidByCash, summary by source", () => {
    const { rows, summary } = computeSettlements(
      input([
        inv("AAA1", 1000, "2025-09-10", { cash: { date: day("2025-09-10"), source: "till" } }),
        inv("AAA2", 500, "2025-10-10", { cash: { date: day("2025-10-10"), source: "owner" } }),
        inv("AAA3", 250.5, "2025-11-10", { cash: { date: day("2025-11-10"), source: null } }),
      ]),
    );
    const r = rows[0]!;
    expect(r.purchasesInvoiced).toBe(1750.5);
    expect(r.paidToThem).toBe(1750.5);
    expect(r.paidByCash).toBe(1750.5);
    expect(r.paidByCard).toBe(0);
    expect(r.paidByReceipt).toBe(0);
    expect(r.purchaseNet).toBe(0);
    expect(r.state).toBe("settled");
    expect(summary.weOwe).toBe(0);
    expect(summary.weOweCount).toBe(0);
    expect(summary.cashPaid.count).toBe(3);
    expect(summary.cashPaid.sum).toBe(1750.5);
    expect(summary.cashPaid.bySource.till).toEqual({ count: 1, sum: 1000 });
    expect(summary.cashPaid.bySource.owner).toEqual({ count: 1, sum: 500 });
    expect(summary.cashPaid.bySource.unknown).toEqual({ count: 1, sum: 250.5 });
  });

  it("debt age skips cash invoices (FIFO starts at the oldest really open one)", () => {
    const { rows } = computeSettlements(
      input([
        inv("OLD", 1000, "2025-09-10", { cash: { date: day("2025-09-10"), source: "till" } }),
        inv("NEW", 300, "2026-11-04"),
      ]),
    );
    const r = rows[0]!;
    expect(r.state).toBe("we_owe");
    expect(r.balance).toBe(-300);
    expect(r.debtSince).toBe(day("2026-11-04").toISOString());
    expect(r.debtDays).toBe(30);
    expect(r.openInvoiceCount).toBe(1);
  });

  it("no double count with a B/f receipt on the same invoice (the receipt wins)", () => {
    const { rows, summary } = computeSettlements(
      input([
        inv("AAA1", 1000, "2026-01-10", {
          receipt: { ref: "B/f 1", method: "cash", date: day("2026-01-10") },
          cash: { date: day("2026-01-10"), source: "till" },
        }),
      ]),
    );
    expect(rows[0]!.paidToThem).toBe(1000);
    expect(rows[0]!.paidByReceipt).toBe(1000);
    expect(rows[0]!.paidByCash).toBe(0);
    expect(rows[0]!.state).toBe("settled");
    expect(summary.cashPaid.count).toBe(0);
  });

  it("a bank payment on top of a cash mark shows as an overpayment, not as a hidden double", () => {
    const { rows } = computeSettlements(
      input([inv("AAA1", 1000, "2026-01-10", { cash: { date: day("2026-01-10"), source: "unknown" } })], {
        debits: [
          { id: "P1", amount: 1000, bookingDate: day("2026-01-15"), counterpartyIdno: AGRAF, counterpartyName: "AGRAF", txTypeCode: "1", documentNumber: "7" },
        ],
      }),
    );
    expect(rows[0]!.paidToThem).toBe(2000);
    expect(rows[0]!.state).toBe("we_overpaid");
  });

  it("unmark restores the debt", () => {
    const marked = inv("AAA1", 1000, "2025-09-10", { cash: { date: day("2025-09-10"), source: "till" } });
    expect(computeSettlements(input([marked])).rows[0]!.state).toBe("settled");
    const unmarked = { ...marked, cash: null };
    const { rows, summary } = computeSettlements(input([unmarked]));
    expect(rows[0]!.state).toBe("we_owe");
    expect(rows[0]!.balance).toBe(-1000);
    expect(rows[0]!.paidByCash).toBe(0);
    expect(rows[0]!.debtSince).toBe(day("2025-09-10").toISOString());
    expect(summary.cashPaid.count).toBe(0);
  });
});

describe("«Кто кому должен» sentence", () => {
  it("names the cash part separately", () => {
    const { rows } = computeSettlements(
      input([inv("AAA1", 1000, "2026-01-10", { cash: { date: day("2026-01-10"), source: "till" } }), inv("AAA2", 400, "2026-11-01")], {
        debits: [
          { id: "P1", amount: 100, bookingDate: day("2026-11-02"), counterpartyIdno: AGRAF, counterpartyName: "AGRAF", txTypeCode: "1", documentNumber: "7" },
        ],
      }),
    );
    const parts = whoParts(rows[0]!);
    expect(parts).toEqual([
      { kind: "they_invoiced", amount: 1400 },
      { kind: "we_paid", amount: 100 },
      { kind: "we_paid_cash", amount: 1000 },
    ]);
    const S = getSimpleLabels("ru");
    expect(whoSentence(parts, S, (n) => String(n))).toBe("Нам выставили 1400 · Мы заплатили 100 · наличными 1000");
  });

  it("only cash: no zero «Мы заплатили»", () => {
    const { rows } = computeSettlements(
      input([inv("AAA1", 1000, "2026-01-10", { cash: { date: day("2026-01-10"), source: "till" } }), inv("AAA2", 50, "2026-11-01")]),
    );
    expect(whoParts(rows[0]!).map((p) => p.kind)).toEqual(["they_invoiced", "we_paid_cash"]);
  });
});

describe("ledger totals", () => {
  it("cash_out is a payment with its own paidByCash figure", () => {
    const entries: LedgerEntry[] = [
      { kind: "purchase_invoice", date: "2026-01-10T10:00:00.000Z", document: "AAA1", description: null, amount: -1000, balance: -1000 },
      { kind: "cash_out", date: "2026-01-10T10:00:00.000Z", document: "AAA1", description: null, amount: 1000, balance: 0, cashSource: "till" },
    ];
    const t = ledgerTotals(entries);
    expect(t.paid).toBe(1000);
    expect(t.paidByCash).toBe(1000);
    expect(t.paidByCard).toBe(0);
    expect(t.paidByReceipt).toBe(0);
  });
});

function purchaseRow(id: string, total: number, date: string, cash?: { at: string; source: string }, receipt = false) {
  return {
    id,
    seria: "AGR",
    number: id,
    supplierIdno: AGRAF,
    supplierName: "AGRAF PRIM SRL",
    totalAmount: total,
    issueDate: day(date),
    receiptSettledAt: receipt ? day(date) : null,
    receiptRef: receipt ? "B/f 1" : null,
    receiptMethod: null,
    cashPaidAt: cash ? day(cash.at) : null,
    cashSource: cash?.source ?? null,
    cashNote: null,
  };
}
function sources(purchases: unknown[], debits: unknown[] = []): SupplierSources {
  return { purchases, debits, cards: [], refundedByTx: new Map(), categories: new Map(), ownIdno: null } as unknown as SupplierSources;
}

describe("supplier matching", () => {
  it("cash status wins over unpaid / receipt; credit notes stay neutral", () => {
    expect(invoicePaymentStatus(100, 0, true, 0, true)).toBe("cash");
    expect(invoicePaymentStatus(100, 0, true, 0, false)).toBe("receipt");
    expect(invoicePaymentStatus(-100, 0, true, 0, true)).toBe("credit");
  });

  it("a cash invoice shows as «наличными» and never gets a suggestion", () => {
    const src = sources(
      [purchaseRow("C1", 1000, "2026-10-01", { at: "2026-10-01", source: "owner" }), purchaseRow("U1", 1000, "2026-10-02")],
      [{ id: "P1", amount: 1000, bookingDate: day("2026-10-05"), counterpartyIdno: AGRAF, counterpartyName: "AGRAF", txTypeCode: "1", documentNumber: "1", purpose: null }],
    );
    const ctx = buildSupplierContexts(src, []).get(AGRAF)!;
    const c1 = ctx.invoices.find((i) => i.id === "C1")!;
    expect(c1.paidOnSpot).toBe(true);
    expect(c1.paidInCash).toBe(true);
    const sugg = suggestSupplierMatches({ payments: ctx.payments, invoices: ctx.invoices, allocations: engineAllocations(ctx) });
    expect(sugg.map((s) => s.invoiceId)).toEqual(["U1"]);
    const card = toSupplierCard(ctx, AGRAF);
    const dto = card.invoices.find((i) => i.id === "C1")!;
    expect(dto.status).toBe("cash");
    expect(dto.cashSource).toBe("owner");
    expect(dto.cashPaidAt).toBe(day("2026-10-01").toISOString());
    expect(card.counts.cash).toBe(1);
    expect(card.counts.unpaid).toBe(1);
  });

  it("a B/f receipt beats a stray cash mark", () => {
    const ctx = buildSupplierContexts(sources([purchaseRow("R1", 100, "2026-10-01", { at: "2026-10-01", source: "till" }, true)]), []).get(AGRAF)!;
    expect(ctx.invoices[0]!.paidInCash).toBe(false);
    expect(toSupplierCard(ctx, AGRAF).invoices[0]!.status).toBe("receipt");
  });
});

describe("checks", () => {
  it("no supplier_unpaid for cash invoices, and no receipt_and_bank for them either", () => {
    const purchases = [
      purchaseRow("C1", 1000, "2026-01-10", { at: "2026-01-10", source: "till" }),
      purchaseRow("C2", 500, "2026-02-10", { at: "2026-02-10", source: "owner" }),
    ];
    const settlement = computeSettlements(
      input(
        purchases.map((p) => ({
          supplierIdno: AGRAF,
          supplierName: p.supplierName,
          totalAmount: p.totalAmount,
          issueDate: p.issueDate,
          document: `${p.seria}${p.number}`,
          cash: p.cashPaidAt ? { date: p.cashPaidAt, source: p.cashSource } : null,
        })),
      ),
    );
    const ctxs = buildSupplierContexts(sources(purchases), []);
    const signals = computeChecks({
      now: NOW,
      rows: settlement.rows,
      suppliers: ctxs,
      matchingRan: true,
      cards: { unattributedCount: 0, unattributedSum: 0 },
      lowConfidenceSales: [],
      vatSales: [],
      vatPurchases: [],
    });
    expect(signals.filter((s) => s.idno === AGRAF)).toEqual([]);

    // Unmarked: the old invoices are flagged again.
    const unmarked = purchases.map((p) => ({ ...p, cashPaidAt: null, cashSource: null }));
    const rows2 = computeSettlements(
      input(unmarked.map((p) => ({ supplierIdno: AGRAF, supplierName: p.supplierName, totalAmount: p.totalAmount, issueDate: p.issueDate, document: `${p.seria}${p.number}` }))),
    ).rows;
    const signals2 = computeChecks({
      now: NOW,
      rows: rows2,
      suppliers: buildSupplierContexts(sources(unmarked), []),
      matchingRan: true,
      cards: { unattributedCount: 0, unattributedSum: 0 },
      lowConfidenceSales: [],
      vatSales: [],
      vatPurchases: [],
    });
    expect(signals2.find((s) => s.type === "supplier_unpaid")?.amount).toBe(1500);
  });
});

describe("cashMarkBlock", () => {
  const ok = { live: true, total: 100, receiptSettledAt: null, cashPaidAt: null, confirmedAllocated: 0 };
  it("allows a plain unpaid invoice", () => {
    expect(cashMarkBlock(ok)).toBeNull();
  });
  it("refuses what would count twice or makes no sense", () => {
    expect(cashMarkBlock(null)).toBe("not_found");
    expect(cashMarkBlock({ ...ok, live: false })).toBe("not_live");
    expect(cashMarkBlock({ ...ok, total: null })).toBe("not_live");
    expect(cashMarkBlock({ ...ok, total: -5 })).toBe("not_positive");
    expect(cashMarkBlock({ ...ok, total: 0 })).toBe("not_positive");
    expect(cashMarkBlock({ ...ok, receiptSettledAt: day("2026-01-01") })).toBe("receipt");
    expect(cashMarkBlock({ ...ok, cashPaidAt: day("2026-01-01") })).toBe("already_cash");
    expect(cashMarkBlock({ ...ok, confirmedAllocated: 0.01 })).toBe("has_allocations");
    expect(cashMarkBlock({ ...ok, inPaymentOrder: true })).toBe("in_payment_order");
    expect(cashMarkBlock({ ...ok, inPaymentOrder: false })).toBeNull();
  });
});

describe("helpers", () => {
  it("parseCashDay keeps the calendar day", () => {
    expect(parseCashDay("2026-02-28")?.toISOString()).toBe("2026-02-28T12:00:00.000Z");
    expect(parseCashDay("2026-02-30")).toBeNull();
    expect(parseCashDay("28.02.2026")).toBeNull();
    expect(parseCashDay(null)).toBeNull();
  });

  it("summarizeCash sums in cents and reads odd sources as unknown", () => {
    const s = summarizeCash([
      { amount: 0.1, source: "till" },
      { amount: 0.2, source: "till" },
      { amount: 1, source: "weird" },
    ]);
    expect(s.sum).toBe(1.3);
    expect(s.bySource.till).toEqual({ count: 2, sum: 0.3 });
    expect(s.bySource.unknown).toEqual({ count: 1, sum: 1 });
  });

  it("groups by supplier (biggest first) and builds the CSV", () => {
    const base: Omit<CashPaidInvoiceDto, "id" | "document" | "total"> = {
      issueDate: "2026-01-10T10:00:00.000Z",
      paidAt: "2026-01-10T10:00:00.000Z",
      source: "till",
      note: null,
      markedBy: "Admin",
      markedAt: null,
    };
    const list = groupCashPaid([
      { ...base, idno: "B", name: "Small", id: "1", document: "X1", total: 10 },
      { ...base, idno: AGRAF, name: "AGRAF PRIM", id: "2", document: "A2", total: 300, issueDate: "2026-02-10T10:00:00.000Z" },
      { ...base, idno: AGRAF, name: null, id: "3", document: "A1", total: 200, source: "owner", note: "Анна" },
    ]);
    expect(list.summary.count).toBe(3);
    expect(list.summary.sum).toBe(510);
    expect(list.groups.map((g) => g.idno)).toEqual([AGRAF, "B"]);
    expect(list.groups[0]!.invoices.map((i) => i.document)).toEqual(["A1", "A2"]);
    expect(list.groups[0]!.bySource.owner.sum).toBe(200);
    const csv = cashCsvRows(list, CASH_PAID_LABELS.ru.csvLabels);
    expect(csv[0]![0]).toBe("Поставщик");
    expect(csv[1]).toEqual(["AGRAF PRIM", AGRAF, "A1", "2026-01-10", "200.00", "2026-01-10", "Лично владелец", "Анна", "Admin"]);
    expect(csv).toHaveLength(4);
  });
});

describe("labels", () => {
  it("RO / EN have no Cyrillic, every leaf non-empty", () => {
    const leaves = (o: unknown, out: string[] = []): string[] => {
      if (typeof o === "string") out.push(o);
      else if (typeof o === "function") out.push(String((o as (...a: unknown[]) => unknown)(3, "1 MDL", "2 MDL")));
      else if (o && typeof o === "object") for (const v of Object.values(o)) leaves(v, out);
      return out;
    };
    for (const loc of ["ro", "en"] as const) {
      for (const s of leaves(CASH_PAID_LABELS[loc])) {
        expect(s.trim()).not.toBe("");
        expect(/[Ѐ-ӿ]/.test(s), s).toBe(false);
      }
    }
    expect(CASH_PAID_LABELS.ru.summaryLine(25, "19 098 MDL")).toBe("Оплачено наличными: 25 фактур на 19 098 MDL");
  });
});
