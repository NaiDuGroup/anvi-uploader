import { describe, expect, it } from "vitest";
import {
  formatDebtorPaidNotice,
  pickDebtorPayments,
  type NewCreditRow,
  type PartyBalance,
  type PickDebtorPaymentsInput,
} from "./debtorPaidNotice";

const NOW = new Date("2026-12-28T12:00:00Z");
const day = (d: string) => new Date(`${d}T00:00:00Z`);

let seq = 0;
function credit(idno: string | null, amount: number, d = "2026-12-28", extra: Partial<NewCreditRow> = {}): NewCreditRow {
  seq += 1;
  return { id: `tx${seq}`, idno, name: `payer ${idno}`, amount, bookingDate: day(d), matchStatus: "AUTO", ...extra };
}

function input(
  credits: NewCreditRow[],
  balances: Record<string, PartyBalance>,
  reminders: Record<string, string> = {},
  extra: Partial<PickDebtorPaymentsInput> = {},
): PickDebtorPaymentsInput {
  return {
    credits,
    balances: new Map(Object.entries(balances)),
    reminders: new Map(Object.entries(reminders)),
    ignoredIdnos: new Set(["1002600003778", "1022600043213", "1023600000396"]),
    now: NOW,
    ...extra,
  };
}

describe("pickDebtorPayments + formatDebtorPaidNotice", () => {
  it("closed debt, overpayment and partial payment in one message", () => {
    const items = pickDebtorPayments(
      input(
        [credit("1001", 660), credit("1002", 9500), credit("1003", 5000)],
        {
          // Balances AFTER the import: the new rows already counted.
          "1001": { name: "M-KARA TRANS", balance: 0 },
          "1002": { name: "DUNCAS WORKS", balance: -4415 },
          "1003": { name: "PRUT", balance: 5000 },
        },
        { "1001": "2026-12-26T09:00:00Z", "1003": "2026-12-26T15:30:00Z" },
      ),
    );
    expect(items.map((i) => [i.idno, i.debtBefore, i.balanceAfter])).toEqual([
      ["1001", 660, 0],
      ["1002", 5085, -4415],
      ["1003", 10000, 5000],
    ]);
    const text = formatDebtorPaidNotice(items, { html: false });
    expect(text).toBe(
      [
        "💰 Оплаты от должников",
        "• M-KARA TRANS — 660 лей (28.12). Напоминали 26.12. Долг закрыт.",
        "• DUNCAS WORKS — 9 500 лей (28.12). Долг был 5 085 → переплата 4 415.",
        "• PRUT — 5 000 лей (28.12). Напоминали 26.12. Осталось 5 000.",
      ].join("\n"),
    );
    expect(formatDebtorPaidNotice(items, { html: true })!.split("\n")[0]).toBe("<b>💰 Оплаты от должников</b>");
  });

  it("two new rows of one client: one line, debt before counts both", () => {
    const items = pickDebtorPayments(
      input([credit("1003", 2000, "2026-12-28"), credit("1003", 3000, "2026-12-27")], { "1003": { name: "PRUT", balance: 1000 } }),
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ paid: 5000, debtBefore: 6000, balanceAfter: 1000 });
    expect(formatDebtorPaidNotice(items, { html: false })).toContain("• PRUT — 3 000 лей (27.12) + 2 000 лей (28.12). Осталось 1 000.");
  });

  it("second payment closes a debt the first one did not", () => {
    const items = pickDebtorPayments(input([credit("1004", 400), credit("1004", 600)], { "1004": { name: "ALFA", balance: 0 } }));
    expect(items[0]).toMatchObject({ paid: 1000, debtBefore: 1000 });
    expect(formatDebtorPaidNotice(items, { html: false })).toContain("Долг закрыт.");
  });

  it("operational / own / IGNORED / nameless counterparties are skipped", () => {
    const items = pickDebtorPayments(
      input(
        [
          credit("1002600003778", 15000),
          credit("1022600043213", 800),
          credit("1023600000396", 5000),
          credit("1005", 300, "2026-12-28", { matchStatus: "IGNORED" }),
          credit(null, 100),
        ],
        {
          "1002600003778": { name: "BC MAIB", balance: 100000 },
          "1022600043213": { name: "EVS EXPRESS", balance: 5000 },
          "1023600000396": { name: "ANVI", balance: 5000 },
          "1005": { name: "BETA", balance: 500 },
        },
      ),
    );
    expect(items).toEqual([]);
    expect(formatDebtorPaidNotice(items, { html: true })).toBeNull();
  });

  it("non-debtors (owed nothing before the payment) and service parties are skipped", () => {
    const items = pickDebtorPayments(
      input([credit("1006", 1000), credit("1007", 500), credit("1008", 300), credit("1009", 200)], {
        // An advance: owed nothing before (0 + ... → −1000 now).
        "1006": { name: "ADVANCE CLIENT", balance: -1000 },
        // Was already in overpayment.
        "1007": { name: "OVERPAID", balance: -800 },
        "1008": { name: "TAX", balance: 5000, service: true },
        // 1009 not in the report at all.
      }),
    );
    expect(items).toEqual([]);
  });

  it("no reminder → no «Напоминали»; older than 60 days → not shown either", () => {
    const items = pickDebtorPayments(
      input(
        [credit("1010", 100), credit("1011", 100)],
        { "1010": { name: "NO REMINDER", balance: 50 }, "1011": { name: "OLD REMINDER", balance: 50 } },
        { "1011": "2026-10-20T10:00:00Z" },
      ),
    );
    expect(items.map((i) => i.remindedDay)).toEqual([null, null]);
    const text = formatDebtorPaidNotice(items, { html: false })!;
    expect(text).not.toContain("Напоминали");
    expect(text).toContain("• NO REMINDER — 100 лей (28.12). Осталось 50.");

    // 59 days ago is still shown (by the Chișinău day).
    const recent = pickDebtorPayments(
      input([credit("1011", 100)], { "1011": { name: "R", balance: 50 } }, { "1011": "2026-10-30T10:00:00Z" }),
    );
    expect(recent[0]!.remindedDay).toBe("2026-10-30");
  });

  it("rows booked long ago (a long manual period) are not told", () => {
    const items = pickDebtorPayments(input([credit("1012", 100, "2026-11-01")], { "1012": { name: "OLD", balance: 0 } }));
    expect(items).toEqual([]);
  });

  it("escapes names in the HTML message only", () => {
    const items = pickDebtorPayments(input([credit("1013", 1234.5)], { "1013": { name: 'A&B <"SRL">', balance: 0 } }));
    expect(formatDebtorPaidNotice(items, { html: true })).toBe(
      "<b>💰 Оплаты от должников</b>\n• A&amp;B &lt;&quot;SRL&quot;&gt; — 1 234,5 лей (28.12). Долг закрыт.",
    );
    expect(formatDebtorPaidNotice(items, { html: false })).toContain('• A&B <"SRL"> — 1 234,5 лей (28.12). Долг закрыт.');
  });

  it("falls back to the payer name from the bank row when the report has none", () => {
    const items = pickDebtorPayments(input([credit("1014", 10)], { "1014": { name: null, balance: 5 } }));
    expect(items[0]!.name).toBe("payer 1014");
  });
});
