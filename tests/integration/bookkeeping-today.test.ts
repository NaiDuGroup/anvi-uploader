/**
 * «Бухгалтерия» stage 1: «Сегодня» + debt book API, «Деньги без фактуры»
 * decisions (super admin only, written to «Журнал действий»), the accountant
 * reads everything, and the old URLs redirect to their new homes.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { moneyDecisionKey, type MoneyItem, type TodayResponse } from "@/lib/bookkeeping/debtBook";
import type { DebtBookResponse } from "@/lib/bookkeeping/debtBookLoad";
import { baseUrl, login, TEST_ADMIN, TEST_SUPERADMIN } from "./helpers";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);

const TEST_ACCOUNTANT = { name: "e2e-accountant@anvi.test", password: "testpass123" };
const RUN = randomUUID().slice(0, 8);
/** A payer with no invoices at all: its whole payment is «money without an invoice». */
const PAYER = `78${Date.now().toString().slice(-11)}`;

describe.skipIf(!shouldRun)("integration: «Сегодня» and the debt book", () => {
  let superCookie: string;
  let adminCookie: string;
  let accountantCookie: string;
  let statementId = "";
  let txId = "";

  const get = (path: string, cookie: string) =>
    fetch(`${baseUrl()}${path}`, { headers: { Cookie: cookie }, redirect: "manual" });
  const decide = (cookie: string, decision: string | null) =>
    fetch(`${baseUrl()}/api/admin/bookkeeping/money-decision`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ txId, decision }),
    });

  beforeAll(async () => {
    superCookie = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    adminCookie = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    accountantCookie = (await login(TEST_ACCOUNTANT.name, TEST_ACCOUNTANT.password)).cookie;
    const s = await prisma.bankStatement.create({
      data: {
        fileName: `it-today-${RUN}.csv`,
        periodFrom: new Date("2026-12-01T00:00:00Z"),
        periodTo: new Date("2026-12-20T00:00:00Z"),
        rowCount: 1,
      },
    });
    statementId = s.id;
    const tx = await prisma.bankTransaction.create({
      data: {
        statementId,
        bookingDate: new Date("2026-12-15T00:00:00Z"),
        direction: "CREDIT",
        amount: "1234.50",
        counterpartyIdno: PAYER,
        counterpartyName: "IT TODAY PAYER SRL",
        purpose: `avans ${RUN}`,
        txTypeCode: "1",
        matchStatus: "UNMATCHED",
        dedupeKey: `it-today-${RUN}`,
      },
    });
    txId = tx.id;
  });

  afterAll(async () => {
    if (txId) {
      await prisma.settlementCheckDismissal.deleteMany({ where: { signalKey: moneyDecisionKey(txId) } });
      await prisma.reconciliationAuditLog.deleteMany({ where: { entityId: txId } });
    }
    if (statementId) await prisma.bankStatement.deleteMany({ where: { id: statementId } });
    await prisma.$disconnect();
  });

  it("studio admin gets 403; the accountant reads but cannot decide", async () => {
    expect((await get("/api/admin/bookkeeping/today", adminCookie)).status).toBe(403);
    expect((await get("/api/admin/bookkeeping/debts", adminCookie)).status).toBe(403);
    expect((await get("/api/admin/bookkeeping/today", accountantCookie)).status).toBe(200);
    expect((await get("/api/admin/bookkeeping/debts", accountantCookie)).status).toBe(200);
    expect((await decide(accountantCookie, "advance")).status).toBe(403);
    expect((await decide(adminCookie, "advance")).status).toBe(403);
  });

  it("the payment shows up as money without an invoice, on both screens", async () => {
    const book = (await (await get("/api/admin/bookkeeping/debts", superCookie)).json()) as DebtBookResponse;
    const item = book.money.find((m: MoneyItem) => m.txId === txId);
    expect(item).toMatchObject({ idno: PAYER, withoutInvoice: 1234.5, amount: 1234.5, decision: null });
    const row = book.rows.find((r) => r.idno === PAYER);
    expect(row).toMatchObject({ side: "clients", balance: -1234.5 });
    expect(book.paymentTermDays).toBeGreaterThanOrEqual(0);

    const today = (await (await get("/api/admin/bookkeeping/today", superCookie)).json()) as TodayResponse;
    expect(today.money.count).toBeGreaterThanOrEqual(1);
    expect(today.header.moneyWithoutInvoice).toBeGreaterThanOrEqual(1234.5);
    expect(today.queue.count).toBeGreaterThanOrEqual(1);
    for (const k of ["queue", "money", "overdue", "checks", "suppliersToPay", "purchasesToReview", "questions"] as const) {
      expect(today).toHaveProperty(k);
    }
  });

  it("«Аванс — фактура будет» takes it off «Сегодня», logs it, and can be undone", async () => {
    const before = (await (await get("/api/admin/bookkeeping/today", superCookie)).json()) as TodayResponse;
    expect((await decide(superCookie, "bogus")).status).toBe(400);
    expect((await decide(superCookie, "advance")).status).toBe(200);

    const after = (await (await get("/api/admin/bookkeeping/today", superCookie)).json()) as TodayResponse;
    expect(after.money.count).toBe(before.money.count - 1);
    expect(after.money.items.some((m) => m.txId === txId)).toBe(false);
    const book = (await (await get("/api/admin/bookkeeping/debts", superCookie)).json()) as DebtBookResponse;
    expect(book.money.find((m) => m.txId === txId)?.decision?.decision).toBe("advance");

    const log = await prisma.reconciliationAuditLog.findFirst({ where: { entityId: txId, action: "money_decision" } });
    expect(log).not.toBeNull();
    expect(log!.counterpartyIdno).toBe(PAYER);

    expect((await decide(superCookie, null)).status).toBe(200);
    const back = (await (await get("/api/admin/bookkeeping/today", superCookie)).json()) as TodayResponse;
    expect(back.money.count).toBe(before.money.count);
  });

  it("old URLs redirect to the new tabs", async () => {
    const loc = async (path: string) => {
      const res = await get(path, superCookie);
      expect([307, 308]).toContain(res.status);
      return new URL(res.headers.get("location")!, baseUrl()).pathname + new URL(res.headers.get("location")!, baseUrl()).search;
    };
    expect(await loc("/admin/bookkeeping")).toBe("/admin/bookkeeping/today");
    expect(await loc("/admin/bookkeeping/reconciliation")).toBe("/admin/bookkeeping/today");
    expect(await loc("/admin/bookkeeping/reconciliation?tab=ledger")).toBe("/admin/bookkeeping/documents/bank");
    expect(await loc(`/admin/bookkeeping/reconciliation?tab=act&idno=${PAYER}`)).toBe(`/admin/bookkeeping/settlements/${PAYER}`);
    expect(await loc("/admin/bookkeeping/settlements")).toBe("/admin/bookkeeping/clients");
    expect(await loc("/admin/bookkeeping/settlements?view=balances")).toBe("/admin/bookkeeping/documents/balances");
    expect(await loc("/admin/bookkeeping/settlements?view=journal&idno=1")).toBe("/admin/bookkeeping/documents/journal?idno=1");
    expect(await loc("/admin/bookkeeping/sales")).toBe("/admin/bookkeeping/documents/sales");
    // The firm card keeps its path.
    expect((await get(`/admin/bookkeeping/settlements/${PAYER}`, superCookie)).status).toBe(200);
  });
});
