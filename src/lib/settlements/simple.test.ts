import { describe, expect, it } from "vitest";
import {
  buildWhoBlocks,
  entryColumn,
  groupChecksByFirm,
  isWhoRow,
  ledgerState,
  ledgerVerdict,
  openQuestionIdnos,
  parseDebtSort,
  sortWhoRows,
  invoiceColumnAmount,
  isStornoEntry,
  statementCsvRows,
  toCsv,
  whoParts,
} from "./simple";
import { getSimpleLabels, questionDraft, SIMPLE_LABELS, whoSentence } from "./simpleLabels";
import type { CheckSignal, LedgerEntry, SettlementRow } from "./types";

function row(p: Partial<SettlementRow> & Pick<SettlementRow, "idno" | "state" | "balance">): SettlementRow {
  return {
    name: `Firm ${p.idno}`,
    category: null,
    categorySource: null,
    autoCategory: null,
    autoCategorySource: null,
    salesInvoiced: 0,
    receivedFromThem: 0,
    purchasesInvoiced: 0,
    paidToThem: 0,
    paidByCard: 0,
    paidByReceipt: 0, paidByCash: 0,
    salesNet: 0,
    purchaseNet: 0,
    openingBalance: 0,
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
    ...p,
  };
}

function sig(p: Partial<CheckSignal> & Pick<CheckSignal, "key" | "type" | "amount">): CheckSignal {
  return { idno: null, name: null, date: null, documents: [], ...p };
}

const amt = (n: number) => String(Math.round(n * 100) / 100);

describe("«Кто кому должен» blocks", () => {
  const rows = [
    row({ idno: "1", state: "they_owe", balance: 1742, salesInvoiced: 1904, receivedFromThem: 162, debtDays: 10 }),
    row({ idno: "2", state: "they_owe", balance: 5000, debtDays: 3 }),
    row({ idno: "3", state: "we_owe", balance: -300, debtDays: null }),
    row({ idno: "4", state: "we_overpaid", balance: 120 }),
    row({ idno: "5", state: "they_overpaid", balance: -80 }),
    row({ idno: "6", state: "settled", balance: 0 }),
    row({ idno: "7", state: "service", balance: 900 }),
    row({ idno: "8", state: "they_owe", balance: 900, category: "staff" }),
    row({ idno: "9", state: "they_owe", balance: 0.001 }),
    row({ idno: "10", state: "unclassified", balance: 50 }),
  ];

  it("excludes service rows, service categories, zero balances and other states", () => {
    expect(rows.filter(isWhoRow).map((r) => r.idno)).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("puts rows in their blocks, sorted by amount, with positive totals", () => {
    const b = buildWhoBlocks(rows);
    expect(b.they_owe.rows.map((r) => r.idno)).toEqual(["2", "1"]);
    expect(b.they_owe.total).toBe(6742);
    expect(b.we_owe.total).toBe(300);
    expect(b.we_overpaid.count).toBe(1);
    expect(b.they_overpaid.total).toBe(80);
  });

  it("search narrows every block (name or IDNO)", () => {
    const b = buildWhoBlocks(rows, "firm 1");
    expect(b.they_owe.rows.map((r) => r.idno)).toEqual(["1"]);
    expect(b.we_owe.count).toBe(0);
    expect(buildWhoBlocks(rows, "3").we_owe.count).toBe(1);
  });

  it("sorts by age: oldest first, undated last", () => {
    const list = [
      row({ idno: "a", state: "they_owe", balance: 10, debtDays: 5 }),
      row({ idno: "b", state: "they_owe", balance: 99, debtDays: null }),
      row({ idno: "c", state: "they_owe", balance: 1, debtDays: 400 }),
    ];
    expect(sortWhoRows(list, "age").map((r) => r.idno)).toEqual(["c", "a", "b"]);
    expect(sortWhoRows(list, "amount").map((r) => r.idno)).toEqual(["b", "a", "c"]);
  });

  it("parses the stored toggle, defaulting to amount", () => {
    expect(parseDebtSort("age")).toBe("age");
    expect(parseDebtSort(null)).toBe("amount");
    expect(parseDebtSort("junk")).toBe("amount");
  });
});

describe("row sentences", () => {
  const S = getSimpleLabels("ru");

  it("client: our invoices then their payments", () => {
    const r = row({ idno: "1", state: "they_owe", balance: 1742, salesInvoiced: 1904, receivedFromThem: 162 });
    expect(whoSentence(whoParts(r), S, amt)).toBe("Мы выставили 1904 · Они заплатили 162");
    expect(S.who.result.they_owe("1742")).toBe("должны нам 1742");
  });

  it("supplier: their invoices then our payments; mutual side follows", () => {
    const r = row({
      idno: "1",
      state: "we_owe",
      balance: -400,
      purchasesInvoiced: 1000,
      paidToThem: 500,
      salesInvoiced: 100,
      mutual: true,
    });
    expect(whoSentence(whoParts(r), S, amt)).toBe("Нам выставили 1000 · Мы заплатили 500 · Мы выставили 100");
  });

  it("overpaid: the payment comes first; opening balance leads", () => {
    const r = row({ idno: "1", state: "we_overpaid", balance: 200, purchasesInvoiced: 800, paidToThem: 1000 });
    expect(whoSentence(whoParts(r), S, amt)).toBe("Мы заплатили 1000 · Нам выставили 800");
    const c = row({ idno: "2", state: "they_overpaid", balance: -50, salesInvoiced: 100, receivedFromThem: 150, openingBalance: -10 });
    expect(whoSentence(whoParts(c), S, amt)).toBe("Входящее сальдо: наш долг 10 · Они заплатили 150 · Мы выставили 100");
  });
});

describe("«Проверить» grouped by firm", () => {
  const signals = [
    sig({ key: "a", type: "supplier_unpaid", amount: 100, idno: "1", name: "Alfa" }),
    sig({ key: "b", type: "payment_unmatched", amount: -900, idno: "1", name: "Alfa" }),
    sig({ key: "c", type: "duplicate_sale", amount: 500, idno: "2", name: "Beta" }),
    sig({ key: "d", type: "card_unattributed", amount: 50 }),
    sig({ key: "e", type: "low_confidence_sales", amount: 5000, idno: "3", name: "Gamma" }),
  ];

  it("one group per firm, sorted by money at stake; asked firms go to the bottom section", () => {
    const g = groupChecksByFirm(signals, new Set(["3"]));
    expect(g.active.map((x) => x.idno)).toEqual(["1", "2", null]);
    expect(g.active[0]!.atStake).toBe(1000);
    expect(g.active[0]!.signals.map((s) => s.key)).toEqual(["b", "a"]);
    expect(g.active[0]!.types).toEqual(["supplier_unpaid", "payment_unmatched"]);
    expect(g.withAccountant.map((x) => x.idno)).toEqual(["3"]);
  });

  it("only open / answered questions count", () => {
    const ids = openQuestionIdnos([
      { counterpartyIdno: "1", status: "open" },
      { counterpartyIdno: "2", status: "answered" },
      { counterpartyIdno: "3", status: "done" },
      { counterpartyIdno: null, status: "open" },
    ]);
    expect([...ids].sort()).toEqual(["1", "2"]);
  });

  it("drafts a question with every signal", () => {
    const S = getSimpleLabels("ru");
    const [g] = groupChecksByFirm(signals.slice(0, 2), new Set()).active;
    const d = questionDraft(g!, S, (t) => `T:${t}`, (s) => `text ${s.key}`);
    expect(d.title).toBe("Alfa: расхождения в расчётах");
    expect(d.situation).toBe("Программа нашла по фирме Alfa (IDNO 1):\n• T:payment_unmatched: text b\n• T:supplier_unpaid: text a");
    expect(d.question.length).toBeGreaterThan(10);
  });
});

describe("card verdict + statement", () => {
  const e = (date: string, kind: LedgerEntry["kind"], amount: number, balance: number, document = "D"): LedgerEntry => ({
    kind,
    date: `${date}T12:00:00Z`,
    document,
    description: null,
    amount,
    balance,
  });

  it("they owe: since the oldest invoice not covered (FIFO)", () => {
    const entries = [
      e("2023-01-10", "sale_invoice", 1000, 1000),
      e("2023-07-03", "sale_invoice", 904, 1904),
      e("2023-08-01", "payment_in", -1162, 742),
    ];
    const v = ledgerVerdict(entries, 742);
    expect(v.side).toBe("they_owe");
    expect(v.amount).toBe(742);
    expect(v.since?.slice(0, 10)).toBe("2023-07-03");
  });

  it("we owe: from their invoices; settled has no date", () => {
    const entries = [e("2024-02-01", "purchase_invoice", -500, -500), e("2024-03-01", "payment_out", 200, -300)];
    expect(ledgerVerdict(entries, -300)).toMatchObject({ side: "we_owe", amount: 300 });
    expect(ledgerVerdict(entries, -300).since?.slice(0, 10)).toBe("2024-02-01");
    expect(ledgerVerdict(entries, 0)).toEqual({ side: "settled", amount: 0, since: null });
  });

  it("opening balance from 1C can set the date", () => {
    const v = ledgerVerdict([e("2024-01-05", "sale_invoice", 100, 600)], 600, { amount: 500, asOfDate: "2022-12-31" });
    expect(v.since?.slice(0, 10)).toBe("2022-12-31");
  });

  it("card state follows the list rule: overpayment vs debt", () => {
    const t = (salesInvoiced: number, received: number, purchasesInvoiced: number, paid: number) => ({ salesInvoiced, received, purchasesInvoiced, paid });
    expect(ledgerState(t(0, 0, 100, 300), 0, 200)).toBe("we_overpaid");
    expect(ledgerState(t(300, 100, 0, 0), 0, 200)).toBe("they_owe");
    expect(ledgerState(t(0, 0, 300, 100), 0, -200)).toBe("we_owe");
    expect(ledgerState(t(100, 300, 0, 0), 0, -200)).toBe("they_overpaid");
    expect(ledgerState(t(0, 0, 0, 0), 500, 500)).toBe("they_owe");
    expect(ledgerState(t(0, 0, 0, 0), 0, 0)).toBe("settled");
    expect(SIMPLE_LABELS.ru.card.verdict("we_overpaid", "5")).toBe("Мы переплатили им 5 (аванс у поставщика)");
  });

  it("splits entries into invoice / payment columns", () => {
    expect(entryColumn({ kind: "sale_invoice", amount: 5 })).toEqual({ column: "invoice", side: "ours" });
    expect(entryColumn({ kind: "purchase_invoice", amount: -5 })).toEqual({ column: "invoice", side: "theirs" });
    expect(entryColumn({ kind: "payment_in", amount: -5 })).toEqual({ column: "payment", side: "theirs" });
    expect(entryColumn({ kind: "payment_out", amount: 5 })).toEqual({ column: "payment", side: "ours" });
    expect(entryColumn({ kind: "refund", amount: 5 })).toEqual({ column: "payment", side: "ours" });
  });

  it("builds CSV rows and escapes cells", () => {
    const S = SIMPLE_LABELS.ru;
    const kinds = Object.fromEntries(
      ["opening_balance", "sale_invoice", "payment_in", "receipt", "historical_invoice", "refund", "purchase_invoice", "payment_out", "card_payment_out", "receipt_out"].map((k) => [k, k]),
    ) as Parameters<typeof statementCsvRows>[1]["kinds"];
    const rows = statementCsvRows(
      {
        entries: [e("2023-07-03", "sale_invoice", 1904, 2004, "AAA 1"), e("2023-08-01", "payment_in", -162, 1842, "п/п; 5")],
        opening: 100,
        openingDate: "2022-12-31",
      },
      { header: S.card.csvHeader, kinds, openingRow: S.card.csvOpening },
    );
    expect(rows[1]).toEqual(["2022-12-31", "Начальное сальдо", "", "", "", "", "", "100.00"]);
    expect(rows[2]).toEqual(["2023-07-03", "AAA 1", "sale_invoice", "1904.00", "", "", "", "2004.00"]);
    expect(rows[3]).toEqual(["2023-08-01", "п/п; 5", "payment_in", "", "", "162.00", "", "1842.00"]);
    // Storno: «Сторно / корректировка» with a minus in «Мы выставили» (QA #2).
    const storno = statementCsvRows(
      { entries: [e("2026-04-14", "sale_invoice", -582, 25465, "EBH000298659")], opening: 0, openingDate: null },
      { header: S.card.csvHeader, kinds, storno: "Сторно / корректировка", openingRow: S.card.csvOpening },
    );
    expect(storno[1]).toEqual(["2026-04-14", "EBH000298659", "Сторно / корректировка", "-582.00", "", "", "", "25465.00"]);
    expect(isStornoEntry({ kind: "sale_invoice", amount: -582 })).toBe(true);
    expect(isStornoEntry({ kind: "sale_invoice", amount: 582 })).toBe(false);
    expect(isStornoEntry({ kind: "payment_in", amount: -582 })).toBe(false);
    expect(invoiceColumnAmount({ kind: "sale_invoice", amount: -582 })).toBe(-582);
    expect(invoiceColumnAmount({ kind: "purchase_invoice", amount: -300 })).toBe(300);
    const csv = toCsv(rows);
    expect(csv.startsWith("﻿Дата;Документ;")).toBe(true);
    expect(csv).toContain('"п/п; 5"');
  });
});

describe("simple labels i18n", () => {
  const CYRILLIC = /[Ѐ-ӿ]/;
  function strings(obj: unknown, path: string, out: Array<[string, string]>): void {
    if (typeof obj === "string") out.push([path, obj]);
    else if (Array.isArray(obj)) obj.forEach((v, i) => strings(v, `${path}[${i}]`, out));
    else if (obj && typeof obj === "object") for (const [k, v] of Object.entries(obj)) strings(v, `${path}.${k}`, out);
  }
  const fnOutputs = (locale: "ro" | "en") => {
    const S = SIMPLE_LABELS[locale];
    const out = [
      S.who.totalLine("1", "2"),
      S.who.firms(1),
      S.who.firms(21),
      S.who.since("01.01.2026", 5),
      S.who.showMore(3),
      ...(["opening", "we_invoiced", "they_paid", "they_invoiced", "we_paid"] as const).flatMap((kind) => [
        S.who.part({ kind, amount: 5 }, amt),
        S.who.part({ kind, amount: -5 }, amt),
      ]),
      ...Object.values(S.who.result).map((f) => f("5")),
      S.checks.firmsAndIssues(3, 7),
      S.checks.withAccountant(2),
      S.checks.atStake("5"),
      S.checks.issues(1),
      S.checks.draftTitle("X"),
      S.checks.draftIntro("X", "1"),
      S.card.since("01.01.2026", 3),
      S.card.verdict("they_owe", "5"),
      S.card.verdict("we_owe", "5"),
      S.card.verdict("settled", "0"),
      S.card.verdict("we_overpaid", "5"),
      S.card.verdict("they_overpaid", "5"),
      S.card.turnoverInvoices("1", "2"),
      S.card.turnoverPayments("1", "2"),
    ];
    const all: Array<[string, string]> = [];
    strings(S, locale, all);
    return [...all.map(([, v]) => v), ...out];
  };

  it.each(["ro", "en"] as const)("%s: non-empty, no Cyrillic", (locale) => {
    for (const v of fnOutputs(locale)) {
      expect(v.trim()).not.toBe("");
      expect(CYRILLIC.test(v), v).toBe(false);
    }
  });

  it("every check type has meaning, todo, primary and chip in every language", () => {
    for (const S of Object.values(SIMPLE_LABELS)) {
      for (const rec of [S.checks.meaning, S.checks.todo, S.checks.primary, S.checks.chips]) {
        expect(Object.keys(rec).sort()).toEqual(Object.keys(SIMPLE_LABELS.ru.checks.meaning).sort());
      }
    }
  });
});
