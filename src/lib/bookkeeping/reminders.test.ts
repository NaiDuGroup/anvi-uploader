import { describe, expect, it } from "vitest";
import { computeSettlements, type SettlementInput } from "@/lib/settlements/balance";
import { buildCutover, salesCutover, type CutoverSalesInvoice } from "@/lib/settlements/cutover";
import type { SettlementRow } from "@/lib/settlements/types";
import { buildToday, matchesClientFilter } from "./debtBook";
import { parseContactBody } from "./reminderContact";
import {
  buildActLine,
  buildReminderSubject,
  buildReminderText,
  cleanReminderText,
  cleanSenderName,
  contactSuggestions,
  formatDay,
  formatMdl,
  formatReminderPhone,
  isReminderDue,
  normalizeIntervalDays,
  normalizeMdPhone,
  normalizeReminderSettings,
  parseEmails,
  pickLastReminders,
  reminderAgeDays,
  reminderFacts,
  REMINDER_TEXT_MAX,
  sameFigures,
  splitByReminder,
  viberReminderHref,
  whatsappReminderHref,
  type LastReminder,
  type ReminderFacts,
} from "./reminders";

const day = (s: string) => new Date(`${s}T10:00:00.000Z`);

describe("Moldovan phones", () => {
  it("local, short, +373, 00373 and «+373 0…» all become 373XXXXXXXX", () => {
    for (const raw of ["079545631", "79545631", "+373 79 545 631", "+37379545631", "00373 79 545 631", "+373 (0)79 545-631", "373 079545631", " 079-54-56-31 "]) {
      expect(normalizeMdPhone(raw), raw).toBe("37379545631");
    }
    expect(normalizeMdPhone("022 123 456")).toBe("37322123456");
  });

  it("other countries keep their digits; junk is refused", () => {
    expect(normalizeMdPhone("+40 721 234 567")).toBe("40721234567");
    expect(normalizeMdPhone("+7 912 345 67 89")).toBe("79123456789");
    for (const bad of ["", "   ", "12345", "0", "07954563", "+373 79 545 63", "+373 09 545 631", "buh@firma.md", "tel. 079545631 Ion", null, undefined]) {
      expect(normalizeMdPhone(bad as string | null | undefined), String(bad)).toBeNull();
    }
  });

  it("formats and links", () => {
    expect(formatReminderPhone("37379545631")).toBe("+373 79 545 631");
    expect(formatReminderPhone("40721234567")).toBe("+40721234567");
    expect(whatsappReminderHref("37379545631", "Bună ziua! 1 234,50 MDL\nnr. 5")).toBe(
      "https://wa.me/37379545631?text=Bun%C4%83%20ziua!%201%20234%2C50%20MDL%0Anr.%205",
    );
    expect(viberReminderHref("37379545631")).toBe("viber://chat?number=%2B37379545631");
  });
});

describe("e-mail lists and contact form", () => {
  it("splits by comma / semicolon / spaces, lower-cases, dedupes, reports the bad ones", () => {
    expect(parseEmails("Buh@Firma.md, office@firma.md; buh@firma.md  x@y")).toEqual({
      emails: ["buh@firma.md", "office@firma.md"],
      invalid: ["x@y"],
    });
    expect(parseEmails(["a@b.md", "mailto:c@d.ro"]).emails).toEqual(["a@b.md", "c@d.ro"]);
    expect(parseEmails(null)).toEqual({ emails: [], invalid: [] });
  });

  it("contact body: validates, normalises the phone, keeps the reason only while paused", () => {
    expect(
      parseContactBody({ emails: "A@b.md", phone: "079 545 631", contactName: "  Ion   Popescu ", language: "ro", remindersPaused: false, pauseReason: "x" }),
    ).toEqual({ emails: ["a@b.md"], phone: "37379545631", contactName: "Ion Popescu", language: "ro", remindersPaused: false, pauseReason: null });
    expect(parseContactBody({ emails: "a@b.md, nope" })).toEqual({ error: "invalid_email", invalid: ["nope"] });
    expect(parseContactBody({ emails: "1@a.md,2@a.md,3@a.md,4@a.md,5@a.md,6@a.md" })).toEqual({ error: "too_many_emails" });
    expect(parseContactBody({ phone: "12" })).toEqual({ error: "invalid_phone" });
    expect(parseContactBody({ language: "en" })).toEqual({ error: "invalid_lang" });
    expect(parseContactBody({ remindersPaused: true, pauseReason: "судимся" })).toMatchObject({ remindersPaused: true, pauseReason: "судимся", phone: null, emails: [] });
  });

  it("suggestions from studio clients with the same IDNO", () => {
    expect(
      contactSuggestions([
        { email: "Buh@firma.md", phone: "069 123 456", personName: "Ion" },
        { email: "buh@firma.md", phone: "+373 69 123 456", personName: null },
        { email: "not-an-email", phone: "garbage", personName: " Maria " },
      ]),
    ).toEqual({ emails: ["buh@firma.md"], phones: ["37369123456"], names: ["Ion", "Maria"] });
  });
});

describe("settings", () => {
  it("interval 1…90 (default 7), language ru|ro, sender name cleaned", () => {
    expect(normalizeIntervalDays(undefined)).toBe(7);
    expect(normalizeIntervalDays(0)).toBe(7);
    expect(normalizeIntervalDays(91)).toBe(7);
    expect(normalizeIntervalDays("14")).toBe(14);
    expect(normalizeReminderSettings(null)).toEqual({ intervalDays: 7, defaultLang: "ru", senderName: null });
    expect(normalizeReminderSettings({ reminderIntervalDays: 10, reminderDefaultLang: "ro", reminderSenderName: ' ANVI "Studio" <x>\n' })).toEqual({
      intervalDays: 10,
      defaultLang: "ro",
      senderName: "ANVI Studio x",
    });
    expect(cleanSenderName("   ")).toBeNull();
  });
});

describe("reminder state (interval rule, pause)", () => {
  const now = day("2026-12-25");
  const at = (d: string, channel: LastReminder["channel"] = "whatsapp"): LastReminder => ({ at: day(d).toISOString(), channel, by: "Ana" });

  it("due when never reminded or reminded 7+ Chișinău days ago", () => {
    expect(isReminderDue(null, now, 7)).toBe(true);
    expect(isReminderDue(at("2026-12-25"), now, 7)).toBe(false);
    expect(isReminderDue(at("2026-12-19"), now, 7)).toBe(false);
    expect(isReminderDue(at("2026-12-18"), now, 7)).toBe(true);
    expect(isReminderDue(at("2026-12-24"), now, 1)).toBe(true);
    expect(reminderAgeDays(at("2026-12-22"), now)).toBe(3);
    // 23:30 Chișinău on the 24th is «yesterday», not «today».
    expect(reminderAgeDays({ at: "2026-12-24T21:30:00.000Z" }, now)).toBe(1);
  });

  it("splits overdue companies: to remind / already reminded / paused (order kept)", () => {
    const items = [{ idno: "A" }, { idno: "B" }, { idno: "C" }, { idno: "D" }, { idno: "E" }];
    const last = new Map([
      ["B", at("2026-12-23")],
      ["C", at("2026-12-01")],
      ["D", at("2026-12-24")],
    ]);
    const s = splitByReminder(items, { last, paused: new Set(["E", "Z"]), now, intervalDays: 7 });
    expect(s.due.map((i) => i.idno)).toEqual(["A", "C"]);
    expect(s.recent.map((i) => i.idno)).toEqual(["B", "D"]);
    expect(s.paused).toBe(1);
  });

  it("newest journal entry per IDNO wins, whatever the order", () => {
    const m = pickLastReminders([
      { counterpartyIdno: "A", at: day("2026-12-01"), userName: "x", details: { channel: "email" } },
      { counterpartyIdno: "A", at: day("2026-12-20"), userName: "Ana", details: { channel: "viber" } },
      { counterpartyIdno: "A", at: day("2026-12-10"), userName: "y", details: { channel: "copy" } },
      { counterpartyIdno: null, at: day("2026-12-21"), userName: "z", details: {} },
      { counterpartyIdno: "B", at: day("2026-12-21"), userName: null, details: { channel: "bogus" } },
    ]);
    expect(m.get("A")).toEqual({ at: day("2026-12-20").toISOString(), channel: "viber", by: "Ana" });
    expect(m.get("B")?.channel).toBe("copy");
    expect(m.size).toBe(2);
  });

  it("«Сегодня»: paused left out (counted), reminded within the interval collapsed", () => {
    const base = (idno: string, overdue: number): SettlementRow =>
      ({
        idno,
        name: `Firm ${idno}`,
        category: "customer",
        state: "they_owe",
        balance: overdue + 100,
        overdue,
        debtDays: 40,
        salesInvoiceCount: 2,
        purchaseInvoiceCount: 0,
      }) as unknown as SettlementRow;
    const rows = [base("A", 900), base("B", 800), base("C", 700)];
    const t = buildToday({
      now,
      paymentTermDays: 14,
      rows,
      summary: { theyOwe: 0, weOwe: 0 },
      signals: null,
      money: [],
      queue: { suggested: 0, unmatched: 0 },
      purchasesToReview: 0,
      questions: { open: 0, answered: 0 },
      reminders: { last: new Map([["B", at("2026-12-23", "email")]]), paused: new Set(["C"]), intervalDays: 7 },
    });
    expect(t.overdue.items.map((i) => i.idno)).toEqual(["A"]);
    expect(t.overdue.recent.map((i) => [i.idno, i.lastReminder?.channel])).toEqual([["B", "email"]]);
    expect(t.overdue).toMatchObject({ count: 2, total: 1700, dueCount: 1, pausedCount: 1, intervalDays: 7 });

    // Debt book chip «Не напоминали 7+ дней».
    const ctx = { last: new Map([["B", at("2026-12-23")]]), paused: new Set(["C"]), now, intervalDays: 7 };
    expect(rows.filter((r) => matchesClientFilter(r, "remind", ctx)).map((r) => r.idno)).toEqual(["A"]);
    expect(matchesClientFilter({ ...rows[0]!, overdue: 0 }, "remind", ctx)).toBe(false);
  });
});

describe("facts: the debt book's FIFO, by invoice", () => {
  const CLIENT = "1010600000001";
  const now = day("2026-12-25");

  function settle(invoices: Array<{ id: string; total: number; date: string }>, payments: Array<{ amount: number; date: string }>) {
    const inv: CutoverSalesInvoice[] = invoices.map((i) => ({
      id: i.id,
      buyerIdno: CLIENT,
      buyerName: "Client SRL",
      totalAmount: i.total,
      issueDate: day(i.date),
      receiptSettledAt: null,
      document: `EBN${i.id}`,
    }));
    const credits = payments.map((p, n) => ({
      id: `p${n}`,
      amount: p.amount,
      bookingDate: day(p.date),
      counterpartyIdno: CLIENT,
      matchStatus: "UNMATCHED",
      allocations: [],
    }));
    const cut = buildCutover({ startDate: "2026-01-01", carryMonths: 3 });
    const input: SettlementInput = {
      ownIdno: "1023600000396",
      operationalIdnos: new Set(),
      sales: new Map(),
      salesSides: salesCutover({ cutover: cut, invoices: inv, credits, refunds: [] }),
      salesInvoices: inv.map((i) => ({ buyerIdno: CLIENT, totalAmount: i.totalAmount, issueDate: i.issueDate, document: i.document! })),
      credits: credits.map((c) => ({ ...c, allocatedBuyerIdnos: [], documentNumber: c.id })),
      purchases: [],
      debits: [],
      refundedByTx: new Map(),
      categories: new Map(),
      cutover: cut,
      now,
      paymentTermDays: 14,
    };
    const result = computeSettlements(input);
    const row = result.rows.find((r) => r.idno === CLIENT)!;
    return { row, open: result.openSales.get(CLIENT) ?? [] };
  }

  it("oldest invoices are covered first; the overdue list sums to the debt book's «Просрочено»", () => {
    const { row, open } = settle(
      [
        { id: "001", total: 1000, date: "2026-10-01" },
        { id: "002", total: 2000, date: "2026-11-01" },
        { id: "003", total: 500, date: "2026-12-20" },
      ],
      [{ amount: 1500, date: "2026-11-10" }],
    );
    expect(row.balance).toBe(2000);
    const f = reminderFacts({ row, open, now, termDays: 14 });
    expect(f.invoices).toEqual([
      { document: "EBN002", date: "2026-11-01", amount: 2000, remainder: 1500, opening: false, daysOverdue: 40, dueDate: "2026-11-15" },
    ]);
    expect(f.notDue).toEqual({ count: 1, total: 500 });
    expect(f.overdue).toBe(row.overdue);
    expect(f.invoices.reduce((t, i) => t + i.remainder, 0)).toBe(row.overdue);
    expect(f.balance).toBe(row.balance);
  });

  it("a party that owes nothing has no open documents", () => {
    const { row, open } = settle([{ id: "010", total: 300, date: "2026-11-01" }], [{ amount: 300, date: "2026-11-05" }]);
    expect(row.balance).toBe(0);
    expect(open).toEqual([]);
    expect(reminderFacts({ row, open, now, termDays: 14 }).invoices).toEqual([]);
  });

  it("stale check compares to the cent", () => {
    expect(sameFigures({ balance: 1234.5, overdue: 1000 }, { balance: 1234.5, overdue: 1000.001 })).toBe(true);
    expect(sameFigures({ balance: 1234.5, overdue: 1000 }, { balance: 1234.49, overdue: 1000 })).toBe(false);
  });
});

describe("message", () => {
  const facts: ReminderFacts = {
    idno: "1003600012345",
    name: "SRL «Floare»",
    balance: 3734.5,
    overdue: 3234.5,
    termDays: 14,
    invoices: [
      { document: null, date: "2026-01-01", amount: 734.5, remainder: 734.5, opening: true, daysOverdue: 344, dueDate: "2026-01-15" },
      { document: "EBN000123", date: "2026-11-01", amount: 3000, remainder: 2500, opening: false, daysOverdue: 40, dueDate: "2026-11-15" },
    ],
    notDue: { count: 1, total: 500 },
  };
  const bank = { name: "ANVI-STUDIO GROUP SRL", fiscalCode: "1023600000396", iban: "MD00AG000000022512345678", bankName: "MAIB" };
  const studio = { phones: ["37379545631"], email: "office@anvi.md" };

  it("formats MDL as «1 234,50 MDL» and days as DD.MM.YYYY", () => {
    expect(formatMdl(1234.5)).toBe("1 234,50 MDL");
    expect(formatMdl(0.07)).toBe("0,07 MDL");
    expect(formatMdl(1234567.891)).toBe("1 234 567,89 MDL");
    expect(formatMdl(100)).toBe("100,00 MDL");
    expect(formatMdl(-5)).toBe("−5,00 MDL");
    expect(formatDay("2026-11-01")).toBe("01.11.2026");
  });

  it("RU: polite, sum, overdue part, invoice lines, bank details, contacts, signature", () => {
    const t = buildReminderText({ lang: "ru", facts, bank, studio, senderName: "ANVI Studio", contactName: "Мария" });
    expect(t.startsWith("Здравствуйте, Мария!\n\nНапоминаем, что по нашим данным за SRL «Floare» (IDNO 1003600012345) числится задолженность 3 734,50 MDL, из них с истёкшим сроком оплаты — 3 234,50 MDL.")).toBe(true);
    expect(t).toContain("Неоплаченные счета (срок оплаты 14 дней):");
    expect(t).toContain("• Остаток долга на 01.01.2026 — 734,50 MDL, просрочено 344 дня");
    expect(t).toContain("• № EBN000123 от 01.11.2026 — осталось 2 500,00 MDL из 3 000,00 MDL, просрочено 40 дней");
    expect(t).toContain("Ещё 1 счёт на 500,00 MDL — срок оплаты пока не наступил.");
    expect(t).toContain("ANVI-STUDIO GROUP SRL, IDNO 1023600000396, IBAN MD00AG000000022512345678, MAIB");
    expect(t).toContain("По всем вопросам: +373 79 545 631, office@anvi.md.");
    expect(t.endsWith("С уважением,\nANVI Studio")).toBe(true);
    expect(t).not.toMatch(/суд|штраф|пени/i);
    expect(t.length).toBeLessThan(REMINDER_TEXT_MAX);
  });

  it("RO: same facts in Romanian, no greeting name when unknown", () => {
    const t = buildReminderText({ lang: "ro", facts, bank, studio, senderName: "ANVI Studio" });
    expect(t.startsWith("Bună ziua!\n\nVă reamintim că, potrivit datelor noastre, SRL «Floare» (IDNO 1003600012345) are o datorie de 3 734,50 MDL, din care cu termenul de plată depășit — 3 234,50 MDL.")).toBe(true);
    expect(t).toContain("Facturi neachitate (termen de plată 14 zile):");
    expect(t).toContain("• Sold datorie la 01.01.2026 — 734,50 MDL, întârziere 344 de zile");
    expect(t).toContain("• Nr. EBN000123 din 01.11.2026 — rămas 2 500,00 MDL din 3 000,00 MDL, întârziere 40 de zile");
    expect(t).toContain("Încă 1 factură în sumă de 500,00 MDL — termenul de plată nu a expirat.");
    expect(t).toContain("Vă rugăm să efectuați plata conform rechizitelor:");
    expect(t.endsWith("Cu stimă,\nANVI Studio")).toBe(true);
  });

  it("all overdue: no «из них» part; no invoices: no list", () => {
    const all = { ...facts, balance: 3234.5, notDue: { count: 0, total: 0 } };
    const t = buildReminderText({ lang: "ru", facts: all, bank, studio: { phones: [], email: null }, senderName: "S" });
    expect(t).toContain("задолженность 3 234,50 MDL.");
    expect(t).not.toContain("из них");
    expect(t).not.toContain("По всем вопросам");
    const none = buildReminderText({ lang: "ro", facts: { ...facts, overdue: 0, invoices: [], notDue: { count: 0, total: 0 } }, bank, studio, senderName: "S" });
    expect(none).not.toContain("Facturi neachitate");
  });

  it("subject, act line, text cleaning", () => {
    expect(buildReminderSubject("ru", "ANVI Studio")).toBe("ANVI Studio — акт сверки и напоминание об оплате");
    expect(buildReminderSubject("ro", "ANVI Studio")).toBe("ANVI Studio — act de verificare și memento de plată");
    expect(buildActLine("ru", "2026-01-01", "2026-12-25")).toBe("Во вложении — акт сверки взаиморасчётов за период с 01.01.2026 по 25.12.2026.");
    expect(cleanReminderText("  a\r\nb\u0007  ")).toBe("a\nb");
    expect(cleanReminderText("   ")).toBeNull();
    expect(cleanReminderText("x".repeat(REMINDER_TEXT_MAX + 1))).toBeNull();
    expect(cleanReminderText(5)).toBeNull();
  });
});
