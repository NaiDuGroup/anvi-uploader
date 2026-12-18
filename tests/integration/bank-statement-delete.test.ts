/**
 * Deleting a bank statement must reopen sale (fiscal) invoices that were paid
 * only by its payments, keep invoices paid at the till or by other statements,
 * and leave one «Журнал» entry. Accountant / studio admin: 403.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { applyAllocation } from "@/lib/reconciliation/autoMatch";
import { baseUrl, login, TEST_ADMIN, TEST_SUPERADMIN } from "./helpers";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);

const TEST_ACCOUNTANT = { name: "e2e-accountant@anvi.test", password: "testpass123" };

const RUN = randomUUID().slice(0, 8);
const BUYER = `77${Date.now().toString().slice(-11)}`;
const SERIA = "ZZT";

describe.skipIf(!shouldRun)("integration: delete bank statement resets paid status", () => {
  let superCookie: string;
  let adminCookie: string;
  let accountantCookie: string;

  const statementIds: string[] = [];
  const fiscalIds: string[] = [];
  let num = 0;

  async function statement(name: string) {
    const s = await prisma.bankStatement.create({
      data: {
        fileName: `${name}-${RUN}.csv`,
        periodFrom: new Date("2026-11-01T00:00:00Z"),
        periodTo: new Date("2026-11-30T00:00:00Z"),
        rowCount: 0,
      },
    });
    statementIds.push(s.id);
    return s;
  }

  async function credit(statementId: string, amount: string) {
    return prisma.bankTransaction.create({
      data: {
        statementId,
        bookingDate: new Date("2026-11-15T00:00:00Z"),
        direction: "CREDIT",
        amount,
        counterpartyIdno: BUYER,
        counterpartyName: "TEST BUYER SRL",
        purpose: "plata",
        dedupeKey: `it-bankdel-${RUN}-${randomUUID()}`,
      },
    });
  }

  async function fiscal(total: string, extra: { receiptSettledAt?: Date } = {}) {
    num += 1;
    const fi = await prisma.fiscalInvoice.create({
      data: {
        seria: SERIA,
        number: `${RUN.replace(/\D/g, "").slice(0, 4) || "1"}${Date.now().toString().slice(-5)}${num}`,
        eFacturaStatus: 3,
        issueDate: new Date("2026-11-10T00:00:00Z"),
        totalAmount: total,
        buyerIdno: BUYER,
        buyerName: "TEST BUYER SRL",
        ...(extra.receiptSettledAt
          ? { receiptSettledAt: extra.receiptSettledAt, paidAt: extra.receiptSettledAt, receiptMethod: "cash" }
          : {}),
      },
    });
    fiscalIds.push(fi.id);
    return fi;
  }

  const autoMatch = (bankTransactionId: string, fiscalInvoiceId: string, amount: string) =>
    applyAllocation(prisma, { bankTransactionId, fiscalInvoiceId, amount, matchedBy: "AUTO", confidence: 90 });

  const paidAt = async (id: string) =>
    (await prisma.fiscalInvoice.findUniqueOrThrow({ where: { id }, select: { paidAt: true } })).paidAt;

  beforeAll(async () => {
    superCookie = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    adminCookie = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    accountantCookie = (await login(TEST_ACCOUNTANT.name, TEST_ACCOUNTANT.password)).cookie;
  });

  afterAll(async () => {
    await prisma.reconciliationAuditLog.deleteMany({ where: { entityId: { in: statementIds } } });
    await prisma.bankStatement.deleteMany({ where: { id: { in: statementIds } } });
    await prisma.fiscalInvoice.deleteMany({ where: { id: { in: fiscalIds } } });
    await prisma.$disconnect();
  });

  it("accountant and studio admin get 403; nothing is deleted", async () => {
    const s = await statement("forbidden");
    for (const cookie of [accountantCookie, adminCookie]) {
      const res = await fetch(`${baseUrl()}/api/admin/bank-statements/${s.id}`, {
        method: "DELETE",
        headers: { Cookie: cookie },
      });
      expect(res.status).toBe(403);
    }
    expect(await prisma.bankStatement.findUnique({ where: { id: s.id } })).not.toBeNull();
  });

  it("unknown statement → 404", async () => {
    const res = await fetch(`${baseUrl()}/api/admin/bank-statements/${randomUUID()}`, {
      method: "DELETE",
      headers: { Cookie: superCookie },
    });
    expect(res.status).toBe(404);
  });

  it("reopens bank-only invoices, keeps cash-paid and other-statement-paid ones, writes the journal", async () => {
    const s1 = await statement("deleted");
    const s2 = await statement("kept");

    // A: paid only by a transfer on S1 → must be reopened.
    const a = await fiscal("500.00");
    const t1 = await credit(s1.id, "500.00");
    await autoMatch(t1.id, a.id, "500.00");

    // B: settled at the till (cash receipt) and also linked to an S1 payment → stays paid.
    const b = await fiscal("300.00", { receiptSettledAt: new Date("2026-11-12T00:00:00Z") });
    const t2 = await credit(s1.id, "300.00");
    await autoMatch(t2.id, b.id, "300.00");

    // C: partly from S1, fully covered by a payment on S2 → stays paid.
    const c = await fiscal("200.00");
    const t3 = await credit(s1.id, "50.00");
    await autoMatch(t3.id, c.id, "50.00");
    const t4 = await credit(s2.id, "200.00");
    await autoMatch(t4.id, c.id, "200.00");

    expect(await paidAt(a.id)).not.toBeNull();
    expect(await paidAt(b.id)).not.toBeNull();
    expect(await paidAt(c.id)).not.toBeNull();

    const res = await fetch(`${baseUrl()}/api/admin/bank-statements/${s1.id}`, {
      method: "DELETE",
      headers: { Cookie: superCookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; transactions: number; reopened: { id: string }[] };
    expect(body.ok).toBe(true);
    expect(body.transactions).toBe(3);
    expect(body.reopened.map((r) => r.id)).toEqual([a.id]);

    expect(await prisma.bankStatement.findUnique({ where: { id: s1.id } })).toBeNull();
    expect(await prisma.bankTransaction.count({ where: { statementId: s1.id } })).toBe(0);
    expect(await paidAt(a.id)).toBeNull();
    expect(await paidAt(b.id)).not.toBeNull();
    expect(await paidAt(c.id)).not.toBeNull();
    // S2 untouched.
    expect(await prisma.paymentAllocation.count({ where: { bankTransactionId: t4.id } })).toBe(1);

    const log = await prisma.reconciliationAuditLog.findMany({
      where: { action: "statement_deleted", entityId: s1.id },
    });
    expect(log).toHaveLength(1);
    expect(log[0]!.entityType).toBe("bank_statement");
    expect(log[0]!.userName).toBeTruthy();
    expect(Number(log[0]!.amount)).toBe(850);
    const details = log[0]!.details as Record<string, unknown>;
    expect(details).toMatchObject({
      fileName: s1.fileName,
      periodFrom: "2026-11-01",
      periodTo: "2026-11-30",
      transactions: 3,
      allocations: 3,
      supplierLinks: 0,
      reopened: [`${a.seria}${a.number}`],
    });

    // The reopened invoice is again an auto-match candidate (paidAt: null filter).
    const candidates = await prisma.fiscalInvoice.count({ where: { id: a.id, paidAt: null } });
    expect(candidates).toBe(1);

    // And it shows up in «Журнал».
    const journal = await fetch(`${baseUrl()}/api/admin/settlements/journal?action=statement_deleted`, {
      headers: { Cookie: superCookie },
    });
    expect(journal.status).toBe(200);
    const j = (await journal.json()) as { entries: { entityId: string | null }[] };
    expect(j.entries.some((e) => e.entityId === s1.id)).toBe(true);
  });

  it("unmatching a single payment keeps a cash-settled invoice paid", async () => {
    const s = await statement("unmatch");
    const d = await fiscal("120.00", { receiptSettledAt: new Date("2026-11-13T00:00:00Z") });
    const t = await credit(s.id, "120.00");
    await autoMatch(t.id, d.id, "120.00");
    const e = await fiscal("80.00");
    const t2 = await credit(s.id, "80.00");
    await autoMatch(t2.id, e.id, "80.00");

    for (const txId of [t.id, t2.id]) {
      const res = await fetch(`${baseUrl()}/api/admin/bank-transactions/${txId}/match`, {
        method: "DELETE",
        headers: { Cookie: superCookie },
      });
      expect(res.status).toBe(200);
    }
    expect(await paidAt(d.id)).not.toBeNull();
    expect(await paidAt(e.id)).toBeNull();
  });
});
