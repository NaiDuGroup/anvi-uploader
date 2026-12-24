/**
 * «Бухгалтерия» stage 2: payment reminders. Only the super admin sends (studio admin 403,
 * accountant reads only); the server recomputes the debt and refuses stale figures; every
 * reminder is one «Журнал действий» entry that «Сегодня» / the debt book show; a paused
 * company is left out; e-mail is refused while Resend is not configured, and a second
 * e-mail within an hour needs a confirmation.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import type { TodayResponse } from "@/lib/bookkeeping/debtBook";
import type { DebtBookResponse } from "@/lib/bookkeeping/debtBookLoad";
import type { ReminderContextResponse } from "@/lib/bookkeeping/reminderLoad";
import { baseUrl, login, TEST_ADMIN, TEST_SUPERADMIN } from "./helpers";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);
const TEST_ACCOUNTANT = { name: "e2e-accountant@anvi.test", password: "testpass123" };
/** A fresh buyer: one overdue invoice (40 days) + one not yet due (3 days). */
const BUYER = `79${Date.now().toString().slice(-11)}`;
const SERIA = "ZZR";
const DAY = 86_400_000;

describe.skipIf(!shouldRun)("integration: debt reminders", () => {
  let superCookie: string;
  let adminCookie: string;
  let accountantCookie: string;
  const fiscalIds: string[] = [];
  let overdueDoc = "";

  const api = `/api/admin/bookkeeping/reminders/${BUYER}`;
  const call = (method: string, path: string, cookie: string, body?: unknown) =>
    fetch(`${baseUrl()}${path}`, {
      method,
      headers: { Cookie: cookie, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  const ctx = async () => (await (await call("GET", api, superCookie)).json()) as ReminderContextResponse;
  const send = (cookie: string, body: Record<string, unknown>) => call("POST", api, cookie, { lang: "ru", text: "Здравствуйте! Тест.", ...body });

  beforeAll(async () => {
    superCookie = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    adminCookie = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    accountantCookie = (await login(TEST_ACCOUNTANT.name, TEST_ACCOUNTANT.password)).cookie;
    const stamp = Date.now().toString().slice(-7);
    for (const [k, total, age] of [["1", "1000.00", 40], ["2", "500.00", 3]] as const) {
      const fi = await prisma.fiscalInvoice.create({
        data: {
          seria: SERIA,
          number: `${stamp}${k}`,
          eFacturaStatus: 3,
          issueDate: new Date(Date.now() - age * DAY),
          totalAmount: total,
          buyerIdno: BUYER,
          buyerName: "IT REMINDER SRL",
        },
      });
      fiscalIds.push(fi.id);
      if (k === "1") overdueDoc = `${SERIA}${stamp}${k}`;
    }
  });

  afterAll(async () => {
    await prisma.reconciliationAuditLog.deleteMany({ where: { counterpartyIdno: BUYER } });
    await prisma.counterpartyContact.deleteMany({ where: { idno: BUYER } });
    if (fiscalIds.length) await prisma.fiscalInvoice.deleteMany({ where: { id: { in: fiscalIds } } });
    await prisma.$disconnect();
  });

  it("permissions: studio admin 403; the accountant reads but cannot send or edit contacts", async () => {
    expect((await call("GET", api, adminCookie)).status).toBe(403);
    expect((await send(adminCookie, { channel: "copy", expected: { balance: 1500, overdue: 1000 } })).status).toBe(403);
    expect((await call("GET", api, accountantCookie)).status).toBe(200);
    expect((await send(accountantCookie, { channel: "copy", expected: { balance: 1500, overdue: 1000 } })).status).toBe(403);
    expect((await call("PUT", `/api/admin/bookkeeping/contacts/${BUYER}`, accountantCookie, { emails: "a@b.md" })).status).toBe(403);
    expect((await call("PUT", "/api/admin/bookkeeping/reminder-settings", accountantCookie, { intervalDays: 7, defaultLang: "ru" })).status).toBe(403);
    expect((await call("GET", "/api/admin/bookkeeping/reminder-settings", accountantCookie)).status).toBe(200);
  });

  it("the dialog gets the debt recomputed by the server, by invoice", async () => {
    const c = await ctx();
    expect(c.owes).toBe(true);
    expect(c.facts).toMatchObject({ idno: BUYER, balance: 1500, overdue: 1000, notDue: { count: 1, total: 500 } });
    expect(c.facts.invoices).toHaveLength(1);
    expect(c.facts.invoices[0]).toMatchObject({ document: overdueDoc, remainder: 1000, daysOverdue: 40 - c.facts.termDays });
    expect(c.last).toBeNull();
    expect(c.contact).toBeNull();
    expect(c.emailConfigured).toBe(false);
  });

  it("validates input; WhatsApp needs a phone; contacts are validated and journaled", async () => {
    expect((await send(superCookie, { channel: "sms", expected: { balance: 1500, overdue: 1000 } })).status).toBe(400);
    expect((await send(superCookie, { channel: "copy", text: "", expected: { balance: 1500, overdue: 1000 } })).status).toBe(400);
    expect((await send(superCookie, { channel: "copy", text: "x".repeat(4001), expected: { balance: 1500, overdue: 1000 } })).status).toBe(400);
    const noPhone = await send(superCookie, { channel: "whatsapp", expected: { balance: 1500, overdue: 1000 } });
    expect(noPhone.status).toBe(400);
    expect((await noPhone.json()).error).toBe("no_phone");

    const bad = await call("PUT", `/api/admin/bookkeeping/contacts/${BUYER}`, superCookie, { emails: "buh@it.md, nope", phone: "079 545 631" });
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe("invalid_email");
    const ok = await call("PUT", `/api/admin/bookkeeping/contacts/${BUYER}`, superCookie, {
      emails: "Buh@IT.md",
      phone: "079 545 631",
      contactName: "Maria",
      language: "ro",
    });
    expect(ok.status).toBe(200);
    expect((await ok.json()).contact).toMatchObject({ emails: ["buh@it.md"], phone: "37379545631", language: "ro" });
    expect(await prisma.reconciliationAuditLog.count({ where: { counterpartyIdno: BUYER, action: "debt_contact_set" } })).toBe(1);
  });

  it("stale figures are refused; a confirmed WhatsApp reminder is journaled and shown everywhere", async () => {
    const stale = await send(superCookie, { channel: "whatsapp", expected: { balance: 1400, overdue: 1000 } });
    expect(stale.status).toBe(409);
    expect((await stale.json()).error).toBe("numbers_changed");

    const res = await send(superCookie, { channel: "whatsapp", expected: { balance: 1500, overdue: 1000 } });
    expect(res.status).toBe(200);
    expect((await res.json()).last).toMatchObject({ channel: "whatsapp" });
    const log = await prisma.reconciliationAuditLog.findFirst({ where: { counterpartyIdno: BUYER, action: "debt_reminder" } });
    expect(log).not.toBeNull();
    expect(Number(log!.amount)).toBe(1500);
    expect(log!.details).toMatchObject({ channel: "whatsapp", lang: "ru", overdue: 1000, invoices: [overdueDoc], recipients: ["+37379545631"] });

    expect((await ctx()).last).toMatchObject({ channel: "whatsapp" });
    const book = (await (await call("GET", "/api/admin/bookkeeping/debts", superCookie)).json()) as DebtBookResponse;
    expect(book.reminders[BUYER]).toMatchObject({ channel: "whatsapp" });
    expect(book.reminderIntervalDays).toBeGreaterThanOrEqual(1);
    const today = (await (await call("GET", "/api/admin/bookkeeping/today", superCookie)).json()) as TodayResponse;
    expect(today.overdue.items.some((i) => i.idno === BUYER)).toBe(false);
    expect(today.overdue.recent.find((i) => i.idno === BUYER)?.lastReminder?.channel).toBe("whatsapp");
  });

  it("e-mail: refused without Resend; within an hour of another e-mail it asks first", async () => {
    const off = await send(superCookie, { channel: "email", expected: { balance: 1500, overdue: 1000 } });
    expect(off.status).toBe(409);
    expect((await off.json()).error).toBe("email_not_configured");
    expect(await prisma.reconciliationAuditLog.count({ where: { counterpartyIdno: BUYER, details: { path: ["channel"], equals: "email" } } })).toBe(0);

    // An e-mail reminder 10 minutes ago (as if Resend had been on).
    await prisma.reconciliationAuditLog.create({
      data: {
        action: "debt_reminder",
        counterpartyIdno: BUYER,
        userName: "it",
        at: new Date(Date.now() - 10 * 60_000),
        details: { channel: "email", recipients: ["buh@it.md"] },
      },
    });
    const guard = await send(superCookie, { channel: "email", expected: { balance: 1500, overdue: 1000 } });
    expect(guard.status).toBe(409);
    const g = await guard.json();
    expect(g.error).toBe("recent_email");
    expect(typeof g.lastEmailAt).toBe("string");
    const confirmed = await send(superCookie, { channel: "email", expected: { balance: 1500, overdue: 1000 }, confirmRecent: true });
    expect(confirmed.status).toBe(409);
    expect((await confirmed.json()).error).toBe("email_not_configured");
  });

  it("a paused company is left out of «Сегодня» and cannot be reminded", async () => {
    const res = await call("PUT", `/api/admin/bookkeeping/contacts/${BUYER}`, superCookie, {
      emails: "buh@it.md",
      phone: "079545631",
      remindersPaused: true,
      pauseReason: "договорились до января",
    });
    expect(res.status).toBe(200);
    const today = (await (await call("GET", "/api/admin/bookkeeping/today", superCookie)).json()) as TodayResponse;
    expect(today.overdue.pausedCount).toBeGreaterThanOrEqual(1);
    expect(today.overdue.items.some((i) => i.idno === BUYER)).toBe(false);
    expect(today.overdue.recent.some((i) => i.idno === BUYER)).toBe(false);
    const book = (await (await call("GET", "/api/admin/bookkeeping/debts", superCookie)).json()) as DebtBookResponse;
    expect(book.paused).toContain(BUYER);
    const paused = await send(superCookie, { channel: "copy", expected: { balance: 1500, overdue: 1000 } });
    expect(paused.status).toBe(409);
    expect((await paused.json()).error).toBe("paused");
  });
});
