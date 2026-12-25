import { describe, expect, it } from "vitest";
import { buildCutover } from "@/lib/settlements/cutover";
import type { CheckSignal, SettlementRow } from "@/lib/settlements/types";
import {
  buildToday,
  groupChecksByType,
  matchesClientFilter,
  matchesSupplierFilter,
  moneyDecisionKey,
  moneyDecisionsFrom,
  moneyWithoutInvoice,
  openMoneyItems,
  sideOf,
  sortDebtRows,
  summarizeClients,
  summarizeSuppliers,
  type MoneyCredit,
} from "./debtBook";

const day = (s: string) => new Date(`${s}T10:00:00.000Z`);

function row(idno: string, extra: Partial<SettlementRow> = {}): SettlementRow {
  const r = baseRow(idno, extra);
  // A client that owes us: all of it is current unless the test says otherwise.
  if (extra.debtCurrent === undefined && r.state === "they_owe" && r.balance > 0) {
    r.debtCurrent = r.balance - r.debtPrior - r.debtUnsigned;
  }
  return r;
}

function baseRow(idno: string, extra: Partial<SettlementRow>): SettlementRow {
  return {
    idno,
    name: `Firm ${idno}`,
    category: "customer",
    categorySource: "auto",
    autoCategory: "customer",
    autoCategorySource: "auto",
    salesInvoiced: 0,
    receivedFromThem: 0,
    purchasesInvoiced: 0,
    paidToThem: 0,
    paidByCard: 0,
    paidByReceipt: 0,
    paidByCash: 0,
    salesNet: 0,
    purchaseNet: 0,
    openingBalance: 0,
    balance: 0,
    state: "settled",
    flags: [],
    salesInvoiceCount: 1,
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

const credit = (id: string, payer: string, amount: number, date: string, extra: Partial<MoneyCredit> = {}): MoneyCredit => ({
  id,
  amount,
  bookingDate: day(date),
  counterpartyIdno: payer,
  counterpartyName: `Payer ${payer}`,
  purpose: `plata ${id}`,
  matchStatus: "UNMATCHED",
  allocated: 0,
  ...extra,
});

const signal = (type: CheckSignal["type"], amount: number, extra: Partial<CheckSignal> = {}): CheckSignal => ({
  key: `${type}:${amount}:${extra.idno ?? ""}`,
  type,
  idno: "1000000000001",
  name: "Firm",
  amount,
  date: null,
  documents: [],
  ...extra,
});

const ROWS: SettlementRow[] = [
  row("A", { state: "they_owe", balance: 1500, overdue: 1000, debtDays: 40, salesInvoiceCount: 3 }),
  row("B", { state: "they_owe", balance: 300, overdue: 0, debtDays: 5 }),
  row("C", { state: "they_overpaid", balance: -200 }),
  row("D", { state: "unclassified", category: null, salesInvoiceCount: 0, balance: -50 }),
  row("E", { state: "we_owe", category: "supplier", salesInvoiceCount: 0, purchaseInvoiceCount: 2, balance: -700 }),
  row("F", { state: "we_overpaid", category: "supplier", salesInvoiceCount: 0, purchaseInvoiceCount: 1, balance: 90 }),
  row("G", { state: "service", category: "tax", balance: -999 }),
  row("H", { state: "settled", balance: 0 }),
  row("I", { state: "unclassified", category: null, salesInvoiceCount: 0, balance: 40 }),
];

describe("debt book sides", () => {
  it("puts every trading party on one side; service parties on none", () => {
    const sides = Object.fromEntries(ROWS.map((r) => [r.idno, sideOf(r)]));
    expect(sides).toEqual({
      A: "clients",
      B: "clients",
      C: "clients",
      D: "clients",
      E: "suppliers",
      F: "suppliers",
      G: null,
      H: "clients",
      I: null,
    });
  });

  it("summaries: owe us / overdue / we owe clients; we owe suppliers / paid ahead", () => {
    expect(summarizeClients(ROWS)).toEqual({
      oweUs: 1800,
      oweUsCount: 2,
      oweUsCurrent: 1800,
      oweUsCurrentCount: 2,
      oweUsPrior: 0,
      oweUsUnsigned: 0,
      oweUsDuplicate: 0,
      overdue: 1000,
      overdueCount: 1,
      weOwe: 250,
      weOweCount: 2,
    });
    expect(summarizeSuppliers(ROWS)).toEqual({ weOwe: 700, weOweCount: 1, overpaid: 90, overpaidCount: 1 });
  });

  it("filter chips and sorting", () => {
    const clients = ROWS.filter((r) => sideOf(r) === "clients");
    expect(clients.filter((r) => matchesClientFilter(r, "owe_us")).map((r) => r.idno)).toEqual(["A", "B"]);
    expect(clients.filter((r) => matchesClientFilter(r, "overdue")).map((r) => r.idno)).toEqual(["A"]);
    expect(clients.filter((r) => matchesClientFilter(r, "we_owe")).map((r) => r.idno)).toEqual(["C", "D"]);
    expect(clients.filter((r) => matchesClientFilter(r, "all"))).toHaveLength(5);
    const suppliers = ROWS.filter((r) => sideOf(r) === "suppliers");
    expect(suppliers.filter((r) => matchesSupplierFilter(r, "we_owe")).map((r) => r.idno)).toEqual(["E"]);
    expect(suppliers.filter((r) => matchesSupplierFilter(r, "overpaid")).map((r) => r.idno)).toEqual(["F"]);
    expect(sortDebtRows(clients, "amount").map((r) => r.idno)).toEqual(["A", "B", "C", "D", "H"]);
    expect(sortDebtRows(clients, "age").map((r) => r.idno)).toEqual(["A", "B", "C", "D", "H"]);
  });
});

describe("current period first", () => {
  const SPLIT: SettlementRow[] = [
    // 1000 current + 2000 from prior years + 600 unsigned (500 of it a likely duplicate).
    row("P", { state: "they_owe", balance: 3600, debtPrior: 2000, debtUnsigned: 600, debtDuplicate: 500, overdue: 1000 }),
    row("Q", { state: "they_owe", balance: 1500, overdue: 0 }),
    // Only prior years: owes, but nothing current.
    row("R", { state: "they_owe", balance: 498, debtPrior: 498 }),
  ];

  it("summary: the current figure first, prior years and unsigned apart", () => {
    expect(summarizeClients(SPLIT)).toMatchObject({
      oweUs: 5598,
      oweUsCount: 3,
      oweUsCurrent: 2500,
      oweUsCurrentCount: 2,
      oweUsPrior: 2498,
      oweUsUnsigned: 600,
      oweUsDuplicate: 500,
      overdue: 1000,
    });
  });

  it("sorts clients by the current debt, a prior-only debt goes last", () => {
    expect(sortDebtRows(SPLIT, "amount").map((r) => r.idno)).toEqual(["Q", "P", "R"]);
  });

  it("«Сегодня» header carries the split", () => {
    const t = buildToday({
      now: new Date("2026-12-26T10:00:00Z"),
      paymentTermDays: 14,
      rows: SPLIT,
      summary: { theyOwe: 5598, weOwe: 0, theyOweCurrent: 2500, theyOwePrior: 2498, theyOweUnsigned: 600, theyOweDuplicate: 500 },
      signals: null,
      money: [],
      queue: { suggested: 0, unmatched: 0 },
      purchasesToReview: 0,
      questions: { open: 0, answered: 0 },
    });
    expect(t.header).toMatchObject({ theyOwe: 5598, theyOweCurrent: 2500, theyOwePrior: 2498, theyOweUnsigned: 600 });
    // «Просроченные долги»: only the current overdue part.
    expect(t.overdue.total).toBe(1000);
  });
});

describe("«Деньги без фактуры»", () => {
  it("takes the unlinked parts of the newest payments up to the client's credit", () => {
    const items = moneyWithoutInvoice({
      rows: [row("C", { state: "they_overpaid", balance: -250 })],
      credits: [
        credit("old", "C", 400, "2026-10-01"),
        credit("mid", "C", 200, "2026-11-01", { allocated: 100 }),
        credit("new", "C", 150, "2026-12-01"),
      ],
    });
    // Newest first: 150 from «new», then 100 (its unlinked part) from «mid»; «old» covers invoices.
    expect(items.map((i) => [i.txId, i.withoutInvoice, i.amount])).toEqual([
      ["new", 150, 150],
      ["mid", 100, 200],
    ]);
    expect(items.reduce((t, i) => t + i.withoutInvoice, 0)).toBe(250);
  });

  it("skips debtors, service parties, ignored / historical payments and payments before the start", () => {
    const cutover = buildCutover({ startDate: "2026-01-01", carryMonths: 3 });
    const items = moneyWithoutInvoice({
      rows: [
        row("A", { state: "they_owe", balance: 100 }),
        row("G", { state: "service", category: "tax", balance: -500 }),
        row("C", { state: "they_overpaid", balance: -1000 }),
      ],
      credits: [
        credit("a1", "A", 50, "2026-05-01"),
        credit("g1", "G", 500, "2026-05-01"),
        credit("c-ignored", "C", 300, "2026-05-01", { matchStatus: "IGNORED" }),
        credit("c-hist", "C", 300, "2026-05-02", { matchStatus: "HISTORICAL" }),
        credit("c-old", "C", 300, "2025-12-20"),
        credit("c-linked", "C", 300, "2026-05-03", { allocated: 300 }),
        credit("c-ok", "C", 120, "2026-05-04", { matchStatus: "SUGGESTED" }),
      ],
      cutover,
    });
    expect(items.map((i) => i.txId)).toEqual(["c-ok"]);
  });

  it("decisions mark items; open items leave «Сегодня»", () => {
    const decisions = moneyDecisionsFrom([
      { signalKey: moneyDecisionKey("t1"), note: "advance", dismissedByName: "Owner", createdAt: day("2026-12-20") },
      { signalKey: moneyDecisionKey("t2"), note: "nonsense", dismissedByName: null, createdAt: day("2026-12-20") },
      { signalKey: "duplicate_sale:X:Y", note: "advance", dismissedByName: null, createdAt: day("2026-12-20") },
    ]);
    expect([...decisions.keys()]).toEqual(["t1"]);
    const items = moneyWithoutInvoice({
      rows: [row("C", { state: "they_overpaid", balance: -300 })],
      credits: [credit("t1", "C", 100, "2026-12-01"), credit("t2", "C", 200, "2026-12-02")],
      decisions,
    });
    expect(items.find((i) => i.txId === "t1")!.decision).toMatchObject({ decision: "advance", by: "Owner" });
    expect(openMoneyItems(items).map((i) => i.txId)).toEqual(["t2"]);
  });
});

describe("«Сегодня» aggregation", () => {
  const base = {
    now: day("2026-12-24"),
    paymentTermDays: 14,
    rows: ROWS,
    summary: { theyOwe: 1800, weOwe: 700 },
    queue: { suggested: 3, unmatched: 4 },
    purchasesToReview: 12,
    questions: { open: 2, answered: 1 },
  };

  it("builds every block with counts, sums and up to five items", () => {
    const money = moneyWithoutInvoice({
      rows: ROWS,
      credits: [credit("c1", "C", 200, "2026-12-01"), credit("d1", "D", 50, "2026-12-02")],
      decisions: new Map([["d1", { decision: "refund", by: null, at: "2026-12-20T00:00:00.000Z" }]]),
    });
    const signals = [
      signal("duplicate_sale", 100),
      signal("duplicate_sale", 50),
      signal("payment_without_invoice", 30),
      signal("vat_anomaly", 10, { dismissal: { note: null, by: "Owner", at: "2026-12-01" } }),
      ...[900, 100, 300, 200, 500, 400].map((a, i) =>
        signal("supplier_unpaid", a, { idno: `S${i}`, name: `Sup ${i}`, ageDays: 40 + i, count: 2 }),
      ),
      signal("supplier_unpaid", 9999, { idno: "SX", dismissal: { note: "ok", by: "Owner", at: "2026-12-01" } }),
    ];
    const t = buildToday({ ...base, signals, money });

    expect(t.header).toEqual({
      theyOwe: 1800,
      theyOweCurrent: 1800,
      theyOwePrior: 0,
      theyOweUnsigned: 0,
      theyOweDuplicate: 0,
      weOweSuppliers: 700,
      moneyWithoutInvoice: 200,
    });
    expect(t.queue).toEqual({ count: 7, suggested: 3, unmatched: 4 });
    // Old payments (before the start) are counted apart, not in «count» (QA #10).
    const withOld = buildToday({ ...base, signals, money, queue: { suggested: 3, unmatched: 4, old: 2 }, settlementsStart: "2026-01-01" });
    expect(withOld.queue).toEqual({ count: 7, suggested: 3, unmatched: 4, old: 2 });
    expect(withOld.settlementsStart).toBe("2026-01-01");
    expect(t.money).toMatchObject({ count: 1, total: 200 });
    expect(t.money.items.map((i) => i.txId)).toEqual(["c1"]);
    expect(t.overdue).toMatchObject({ count: 1, total: 1000 });
    expect(t.overdue.items[0]).toEqual({ idno: "A", name: "Firm A", overdue: 1000, balance: 1500, days: 40, lastReminder: null });
    // Dismissed signals and «supplier_unpaid» (its own block) are left out of «Проверить ошибки».
    expect(t.checks).toEqual({
      count: 3,
      groups: [
        { type: "duplicate_sale", count: 2, amount: 150 },
        { type: "payment_without_invoice", count: 1, amount: 30 },
      ],
      // «Без 6 «Не оплачено поставщику»»: 3 + 6 = what «Проверки» counts (QA #5).
      supplierUnpaid: 6,
    });
    expect(t.suppliersToPay!.count).toBe(6);
    expect(t.suppliersToPay!.total).toBe(2400);
    expect(t.suppliersToPay!.items.map((i) => i.amount)).toEqual([900, 500, 400, 300, 200]);
    expect(t.suppliersToPay!.items[0]).toEqual({ idno: "S0", name: "Sup 0", amount: 900, ageDays: 40, invoices: 2 });
    expect(t.purchasesToReview).toEqual({ count: 12 });
    expect(t.questions).toEqual({ open: 2, answered: 1 });
    expect(t.paymentTermDays).toBe(14);
  });

  it("empty data gives calm zero blocks; missing checks stay null", () => {
    const t = buildToday({
      ...base,
      rows: [],
      summary: { theyOwe: 0, weOwe: 0 },
      signals: null,
      money: [],
      queue: { suggested: 0, unmatched: 0 },
      purchasesToReview: 0,
      questions: { open: 0, answered: 0 },
    });
    expect(t.queue.count).toBe(0);
    expect(t.money).toEqual({ count: 0, total: 0, items: [] });
    expect(t.overdue).toEqual({ count: 0, total: 0, items: [], dueCount: 0, recent: [], pausedCount: 0, intervalDays: 7 });
    expect(t.checks).toBeNull();
    expect(t.suppliersToPay).toBeNull();
  });

  it("groups checks by type, most frequent first", () => {
    expect(
      groupChecksByType([signal("stale_link", 5), signal("over_allocated", 7), signal("over_allocated", -3)]),
    ).toEqual([
      { type: "over_allocated", count: 2, amount: 10 },
      { type: "stale_link", count: 1, amount: 5 },
    ]);
  });
});

describe("«Сегодня» stage 3 supplier blocks", () => {
  const mk = (extra: Partial<Parameters<typeof buildToday>[0]>) =>
    buildToday({
      now: new Date("2026-12-25T10:00:00.000Z"),
      paymentTermDays: 14,
      rows: [],
      summary: { theyOwe: 0, weOwe: 0 },
      signals: [],
      money: [],
      queue: { suggested: 0, unmatched: 0 },
      purchasesToReview: 0,
      questions: { open: 0, answered: 0 },
      ...extra,
    });

  it("«Закупки к разбору»: invoices, suppliers, without a rule", () => {
    expect(mk({ purchasesToReview: { invoices: 546, suppliers: 68, withoutRule: 60 } }).purchasesToReview).toEqual({
      count: 546,
      suppliers: 68,
      withoutRule: 60,
    });
  });

  it("«Поставщикам к оплате» from the payables (term setting), not the signals", () => {
    const t = mk({
      supplierTermDays: 45,
      suppliersDue: [
        { idno: "1", name: "A", dueAmount: 100.1, oldestDays: 50, dueCount: 1 },
        { idno: "2", name: "B", dueAmount: 200.2, oldestDays: 90, dueCount: 3 },
      ],
      supplierPayments: 7,
    });
    expect(t.supplierTermDays).toBe(45);
    expect(t.suppliersToPay).toEqual({
      count: 2,
      total: 300.3,
      items: [
        { idno: "1", name: "A", amount: 100.1, ageDays: 50, invoices: 1 },
        { idno: "2", name: "B", amount: 200.2, ageDays: 90, invoices: 3 },
      ],
    });
    expect(t.supplierPayments).toEqual({ count: 7 });
  });

  it("without payables (contexts not built) the signals still feed the block", () => {
    const t = mk({ suppliersDue: null, supplierPayments: null });
    expect(t.suppliersToPay).toEqual({ count: 0, total: 0, items: [] });
    expect(t.supplierPayments).toBeNull();
  });
});
