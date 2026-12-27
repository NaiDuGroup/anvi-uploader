/**
 * «📋 Должники» report (pure): numbers straight from the debt book summary, the page's filter /
 * order / row amount, money and day formats, overdue mark, reminders, pause, HTML escaping and
 * the 4000-char cap.
 */
import { describe, expect, it } from "vitest";
import {
  DEBTORS_MAX_LENGTH,
  DEBTORS_TEXT,
  debtorRows,
  debtorsButtons,
  debtorsMessage,
  escapeHtml,
  moneyRu,
  parseDebtorsData,
} from "./debtors";
import { debtBook, debtRow } from "./debtors.testkit";

const NOW = new Date("2026-12-27T10:00:00.000Z");
const ORIGIN = "https://print.anvi.md";

const ROWS = [
  debtRow("1", { name: "PRUT SRL", balance: 12345, debtDays: 45, overdue: 12345 }),
  debtRow("2", { name: "Big & <Co>", balance: 50000, debtDays: 5 }),
  debtRow("3", { name: "Old Firm", balance: 800, debtDays: 120, overdue: 800 }),
  // Part overdue.
  debtRow("4", { name: "Mixed", balance: 3000, debtDays: 30, overdue: 1000 }),
  // We hold their money: not a debtor.
  debtRow("5", { name: "Advance", balance: -500 }),
  // Supplier side: never in the report.
  {
    ...debtRow("6", { name: "Supplier", balance: -9999, state: "we_owe", salesInvoiceCount: 0, purchaseInvoiceCount: 1, debtDays: 300 }),
    side: "suppliers" as const,
  },
];

describe("debtors report — format", () => {
  it("money with two decimals and Russian grouping; HTML escaped", () => {
    expect(moneyRu(12345)).toBe("12 345,00");
    expect(moneyRu(0.5)).toBe("0,50");
    expect(escapeHtml("A & <B>")).toBe("A &amp; &lt;B&gt;");
  });

  it("header = the debt book summary (the admin «Нам должны» / «Просрочено» tiles), list, link, buttons", () => {
    const book = debtBook(ROWS);
    expect(book.clients).toMatchObject({ oweUsCurrent: 66145, oweUsCurrentCount: 4, overdue: 14145, overdueCount: 3 });
    const { text, buttons } = debtorsMessage(book, "sum", { now: NOW, adminOrigin: ORIGIN });
    const lines = text.split("\n");
    expect(lines[0]).toBe("📋 <b>Нам должны: 66 145,00 лей · 4 фирмы</b>");
    expect(lines[1]).toBe("Просрочено (дольше 14 дн.): 14 145,00 лей · 3 фирмы");
    expect(lines).toContain("1. Big &amp; &lt;Co&gt; — 50 000,00 · 5 дн.");
    expect(lines).toContain("2. PRUT SRL — 12 345,00 · 45 дн. ⚠️");
    expect(lines).toContain("3. Mixed — 3 000,00 · 30 дн. ⚠️ · просрочено 1 000,00");
    expect(lines).toContain("4. Old Firm — 800,00 · 120 дн. ⚠️");
    expect(text).not.toContain("Advance");
    expect(text).not.toContain("Supplier");
    expect(lines.at(-1)).toBe(`<a href="${ORIGIN}/admin/bookkeeping/clients">Все должники</a>`);
    expect(buttons).toEqual([
      [
        { text: "✓ По сумме", data: "dbt:sum" },
        { text: "Самые старые", data: "dbt:old" },
        { text: "Только просроченные", data: "dbt:over" },
      ],
    ]);
  });

  it("prior years / unsigned shown apart like the admin tile; a prior-only debt shows its whole balance", () => {
    const rows = [
      debtRow("1", { name: "A", balance: 1000, debtCurrent: 600, debtPrior: 300, debtUnsigned: 100, debtDays: 10 }),
      debtRow("2", { name: "B", balance: 200, debtCurrent: 0, debtPrior: 200, debtDays: 400 }),
    ];
    const { text } = debtorsMessage(debtBook(rows), "sum", { now: NOW, adminOrigin: ORIGIN });
    const lines = text.split("\n");
    expect(lines[0]).toBe("📋 <b>Нам должны: 600,00 лей · 1 фирма</b>");
    expect(lines[1]).toBe("+ прошлые годы: 500,00 · + не подписаны клиентом: 100,00");
    expect(lines).toContain("1. A — 600,00 · 10 дн.");
    expect(lines).toContain("2. B — 200,00 · 400 дн.");
  });

  it("reminders: «напомнили N дн. назад» / «сегодня», pause marked", () => {
    const book = debtBook(ROWS, {
      reminders: {
        "1": { at: "2026-12-24T09:00:00.000Z", channel: "email", by: "Анатолий" },
        "3": { at: "2026-12-27T08:00:00.000Z", channel: "copy", by: null },
      },
      paused: ["2"],
    });
    const lines = debtorsMessage(book, "sum", { now: NOW, adminOrigin: ORIGIN }).text.split("\n");
    expect(lines).toContain("2. PRUT SRL — 12 345,00 · 45 дн. ⚠️ · напомнили 3 дн. назад");
    expect(lines).toContain("4. Old Firm — 800,00 · 120 дн. ⚠️ · напомнили сегодня");
    expect(lines).toContain("1. Big &amp; &lt;Co&gt; — 50 000,00 · 5 дн. · на паузе");
  });

  it("top 15, then «… и ещё N фирм»; never over 4000 chars even with long names", () => {
    const many = Array.from({ length: 40 }, (_, i) => debtRow(String(i + 1), { name: `Firm ${i + 1}`, balance: 1000 + i, debtDays: i }));
    const { text } = debtorsMessage(debtBook(many), "sum", { now: NOW, adminOrigin: ORIGIN });
    expect(text.split("\n").filter((l) => /^\d+\. /.test(l))).toHaveLength(15);
    expect(text).toContain("… и ещё 25 фирм");

    const long = Array.from({ length: 40 }, (_, i) =>
      debtRow(String(i + 1), { name: `${"&".repeat(300)} ${i}`, balance: 1000 + i, debtDays: i, overdue: 10 }),
    );
    const big = debtorsMessage(
      debtBook(long, { reminders: Object.fromEntries(long.map((r) => [r.idno, { at: "2026-12-01T00:00:00Z", channel: "email" as const, by: null }])), paused: long.map((r) => r.idno) }),
      "sum",
      { now: NOW, adminOrigin: ORIGIN },
    );
    expect(big.text.length).toBeLessThanOrEqual(DEBTORS_MAX_LENGTH);
    expect(big.text.endsWith("Все должники</a>")).toBe(true);
    // Names are cut at 60 chars (before escaping): no row is longer than the cap allows.
    expect(big.text).toContain("… и ещё");
  });

  it("empty lists", () => {
    const none = debtorsMessage(debtBook([debtRow("5", { balance: -10 })]), "sum", { now: NOW, adminOrigin: ORIGIN }).text;
    expect(none).toContain(DEBTORS_TEXT.empty.sum);
    expect(none).toContain("Нам должны: 0,00 лей · 0 фирм");
    const noOverdue = debtorsMessage(debtBook([debtRow("1", { balance: 10, debtDays: 1 })]), "over", { now: NOW, adminOrigin: ORIGIN }).text;
    expect(noOverdue).toContain(DEBTORS_TEXT.empty.over);
  });
});

describe("debtors report — views", () => {
  const book = debtBook(ROWS);
  const names = (v: "sum" | "old" | "over") => debtorRows(book, v).map((r) => r.name);

  it("by amount, oldest first, only overdue (by amount) — as the admin list", () => {
    expect(names("sum")).toEqual(["Big & <Co>", "PRUT SRL", "Mixed", "Old Firm"]);
    expect(names("old")).toEqual(["Old Firm", "PRUT SRL", "Mixed", "Big & <Co>"]);
    expect(names("over")).toEqual(["PRUT SRL", "Mixed", "Old Firm"]);
  });

  it("titles, the checked button and the overdue link follow the view", () => {
    const over = debtorsMessage(book, "over", { now: NOW, adminOrigin: ORIGIN });
    expect(over.text).toContain("<b>Только просроченные:</b>");
    expect(over.text).toContain(`${ORIGIN}/admin/bookkeeping/clients?filter=overdue`);
    expect(over.buttons[0]!.map((b) => b.text)).toEqual(["По сумме", "Самые старые", "✓ Только просроченные"]);
    expect(debtorsButtons("old")[0]![1]!.text).toBe("✓ Самые старые");
  });

  it("callback data round-trips and stays short", () => {
    for (const v of ["sum", "old", "over"] as const) expect(parseDebtorsData(`dbt:${v}`)).toBe(v);
    expect(parseDebtorsData("dbt:nope")).toBeNull();
    expect(parseDebtorsData("k:paper")).toBeNull();
  });
});
