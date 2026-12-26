/**
 * «Бухгалтерия» stage 3: supplier rules, «до начала учёта склада», supplier term,
 * bulk confirm. Only the super admin changes anything (studio admin 403, accountant
 * reads the screens only); a rule moves only the open lines of its supplier,
 * invoice statuses are recomputed, a mode switch re-opens what the rule ignored,
 * and every change is one «Журнал» entry.
 *
 * Test data: a fresh supplier IDNO with draft (status 0) invoices dated 2001, so
 * neither the settlements balance nor real invoices are touched; the cutoff date
 * is 2001-03-01 (older than every real invoice) and is put back at the end.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { TodayResponse } from "@/lib/bookkeeping/debtBook";
import type { PayablesResponse } from "@/lib/bookkeeping/payablesLoad";
import type { ApplyRuleResult, CutoffResult, PurchaseReviewResponse } from "@/lib/purchasing/supplierRulesApply";
import { baseUrl, login, TEST_ADMIN, TEST_SUPERADMIN } from "./helpers";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);
const TEST_ACCOUNTANT = { name: "e2e-accountant@anvi.test", password: "testpass123" };
const SUPPLIER = `78${Date.now().toString().slice(-11)}`;
const SERIA = "ZZS";

describe.skipIf(!shouldRun)("integration: supplier rules («Разбор по поставщикам»)", () => {
  let superCookie: string;
  let adminCookie: string;
  let accountantCookie: string;
  const startedAt = new Date();
  let previousStockStart: string | null = null;
  let previousTerm = 30;
  /** inv A (2001-06-01): open + posted lines; inv B (2001-07-01): open lines only; inv C (2001-01-15): before the cutoff. */
  const ids: Record<"A" | "B" | "C", string> = { A: "", B: "", C: "" };

  const call = (method: string, path: string, cookie: string, body?: unknown) =>
    fetch(`${baseUrl()}${path}`, {
      method,
      headers: { Cookie: cookie, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  const rule = (cookie: string, body: Record<string, unknown>) => call("POST", "/api/admin/bookkeeping/supplier-rules", cookie, { key: SUPPLIER, ...body });
  const lines = () =>
    prisma.purchaseInvoiceLine.findMany({
      where: { invoice: { supplierIdno: SUPPLIER } },
      select: { id: true, status: true, autoIgnoredBy: true, invoiceId: true, position: true },
      orderBy: [{ invoiceId: "asc" }, { position: "asc" }],
    });
  const invoice = (id: string) => prisma.purchaseInvoice.findUniqueOrThrow({ where: { id }, select: { status: true, expenseCategory: true, expenseCategorySource: true } });

  beforeAll(async () => {
    superCookie = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    adminCookie = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    accountantCookie = (await login(TEST_ACCOUNTANT.name, TEST_ACCOUNTANT.password)).cookie;
    const settings = await prisma.accountingSettings.findUnique({ where: { id: "default" } });
    previousStockStart = settings?.stockStartDate ? settings.stockStartDate.toISOString().slice(0, 10) : null;
    previousTerm = settings?.supplierPaymentTermDays ?? 30;
    const stamp = Date.now().toString().slice(-7);
    const mk = async (key: "A" | "B" | "C", day: string, statuses: string[]) => {
      const inv = await prisma.purchaseInvoice.create({
        data: {
          seria: SERIA,
          number: `${stamp}${key}`,
          eFacturaStatus: 0,
          supplierIdno: SUPPLIER,
          supplierName: "IT SUPPLIER RULE SRL",
          issueDate: new Date(`${day}T10:00:00.000Z`),
          totalAmount: new Prisma.Decimal(120),
          detailsFetchedAt: new Date(),
          status: "needs_review",
          lines: {
            create: statuses.map((status, position) => ({
              position,
              name: `Benzina ${key}${position}`,
              normalizedName: `benzina ${key.toLowerCase()}${position}`,
              quantity: new Prisma.Decimal(1),
              totalExVat: new Prisma.Decimal(50),
              total: new Prisma.Decimal(60),
              status,
            })),
          },
        },
      });
      ids[key] = inv.id;
    };
    await mk("A", "2001-06-01", ["unmatched", "posted"]);
    await prisma.purchaseInvoice.update({ where: { id: ids.A }, data: { status: "partially_posted" } });
    await mk("B", "2001-07-01", ["unmatched", "unmatched"]);
    await mk("C", "2001-01-15", ["unmatched"]);
  });

  afterAll(async () => {
    // Put the stock start date and the supplier term back the way they were.
    if (superCookie) {
      await call("POST", "/api/admin/bookkeeping/stock-start", superCookie, { day: previousStockStart });
      await call("PUT", "/api/admin/bookkeeping/supplier-term", superCookie, { days: previousTerm });
    }
    await prisma.supplierRule.deleteMany({ where: { supplierIdno: SUPPLIER } });
    await prisma.purchaseInvoice.deleteMany({ where: { supplierIdno: SUPPLIER } });
    await prisma.reconciliationAuditLog.deleteMany({
      where: {
        OR: [
          { counterpartyIdno: SUPPLIER },
          { action: { in: ["purchases_cutoff_set", "supplier_alloc_bulk_confirm", "supplier_term_set"] }, at: { gte: startedAt } },
        ],
      },
    });
    await prisma.$disconnect();
  });

  it("permissions: studio admin 403 everywhere; the accountant reads but changes nothing", async () => {
    expect((await call("GET", "/api/admin/bookkeeping/purchase-review", adminCookie)).status).toBe(403);
    expect((await rule(adminCookie, { mode: "expense", expenseCategory: "fuel" })).status).toBe(403);
    expect((await call("GET", "/api/admin/bookkeeping/purchase-review", accountantCookie)).status).toBe(200);
    expect((await call("GET", "/api/admin/bookkeeping/payables", accountantCookie)).status).toBe(200);
    expect((await rule(accountantCookie, { mode: "expense", expenseCategory: "fuel" })).status).toBe(403);
    expect((await call("POST", "/api/admin/bookkeeping/stock-start", accountantCookie, { day: "2001-03-01" })).status).toBe(403);
    expect((await call("PUT", "/api/admin/bookkeeping/supplier-term", accountantCookie, { days: 10 })).status).toBe(403);
    expect(
      (await call("POST", "/api/admin/bookkeeping/supplier-allocations/bulk-confirm", accountantCookie, { ids: ["x"], minConfidence: 90 })).status,
    ).toBe(403);
    expect((await call("POST", "/api/admin/settlements/supplier-match/confirm", accountantCookie, { ids: ["x"] })).status).toBe(403);
  });

  it("the review lists the supplier with its open invoices, lines and sample names", async () => {
    const res = await call("GET", "/api/admin/bookkeeping/purchase-review", superCookie);
    const body = (await res.json()) as PurchaseReviewResponse;
    const row = body.suppliers.find((s) => s.key === SUPPLIER);
    expect(row).toMatchObject({ idno: SUPPLIER, openInvoices: 3, openLines: 4, total: 360, rule: null });
    expect(row!.sampleNames).toHaveLength(3);
    expect(body.totals.withoutRule).toBeGreaterThanOrEqual(1);
  });

  it("validates input", async () => {
    expect((await rule(superCookie, { mode: "bogus" })).status).toBe(400);
    expect((await rule(superCookie, { mode: "expense" })).status).toBe(400); // expense needs a category
    expect((await rule(superCookie, { mode: "expense", expenseCategory: "nope" })).status).toBe(400);
    expect((await call("POST", "/api/admin/bookkeeping/supplier-rules", superCookie, { key: "99999999999", mode: "stock" })).status).toBe(404);
  });

  it("dry run counts and changes nothing", async () => {
    const before = await lines();
    const r = (await (await rule(superCookie, { mode: "expense", expenseCategory: "fuel", dryRun: true })).json()) as ApplyRuleResult;
    expect(r).toMatchObject({ dryRun: true, ignoredByRule: 4, reopened: 0, invoices: 3, openInvoices: 3, openLines: 4 });
    expect(await lines()).toEqual(before);
    expect(await prisma.supplierRule.findUnique({ where: { supplierIdno: SUPPLIER } })).toBeNull();
  });

  it("«Расход»: open lines ignored by the rule, posted untouched, statuses + category, journal", async () => {
    const res = await rule(superCookie, { mode: "expense", expenseCategory: "fuel" });
    expect(res.status).toBe(200);
    const r = (await res.json()) as ApplyRuleResult;
    expect(r).toMatchObject({ dryRun: false, ignoredByRule: 4, invoices: 3, rule: { key: SUPPLIER, mode: "expense", expenseCategory: "fuel" } });
    const after = await lines();
    expect(after.filter((l) => l.status === "posted")).toHaveLength(1);
    expect(after.filter((l) => l.status === "ignored" && l.autoIgnoredBy === "supplier_rule")).toHaveLength(4);
    expect(await invoice(ids.A)).toEqual({ status: "posted", expenseCategory: "fuel", expenseCategorySource: "rule" });
    expect((await invoice(ids.B)).status).toBe("ignored");
    const log = await prisma.reconciliationAuditLog.findFirst({ where: { counterpartyIdno: SUPPLIER, action: "supplier_rule_set" }, orderBy: { at: "desc" } });
    expect(log?.details).toMatchObject({ mode: "expense", category: "fuel", ignored: 4, previousMode: null });

    const review = (await (await call("GET", "/api/admin/bookkeeping/purchase-review", superCookie)).json()) as PurchaseReviewResponse;
    expect(review.suppliers.some((s) => s.key === SUPPLIER)).toBe(false);
    expect(review.rules.find((x) => x.key === SUPPLIER)).toMatchObject({ mode: "expense", ignoredLines: 4, invoices: 3 });
  });

  it("switching to «Смешанный» re-opens exactly the rule-ignored lines; the posted line stays", async () => {
    const r = (await (await rule(superCookie, { mode: "mixed" })).json()) as ApplyRuleResult;
    expect(r).toMatchObject({ reopened: 4, ignoredByRule: 0 });
    const after = await lines();
    expect(after.filter((l) => l.status === "unmatched")).toHaveLength(4);
    expect(after.filter((l) => l.status === "posted")).toHaveLength(1);
    expect(after.every((l) => l.autoIgnoredBy === null)).toBe(true);
    expect(await invoice(ids.A)).toEqual({ status: "partially_posted", expenseCategory: null, expenseCategorySource: null });
    expect((await invoice(ids.B)).status).toBe("needs_review");
  });

  it("«до начала учёта склада»: lines before the date set aside, restored when the date is cleared", async () => {
    const preview = (await (await call("POST", "/api/admin/bookkeeping/stock-start", superCookie, { day: "2001-03-01", dryRun: true })).json()) as CutoffResult;
    expect(preview.dryRun).toBe(true);
    expect(preview.ignoredByCutoff).toBeGreaterThanOrEqual(1);
    expect((await call("POST", "/api/admin/bookkeeping/stock-start", superCookie, { day: "2001-02-30" })).status).toBe(400);

    const set = (await (await call("POST", "/api/admin/bookkeeping/stock-start", superCookie, { day: "2001-03-01" })).json()) as CutoffResult;
    expect(set.day).toBe("2001-03-01");
    const cut = await lines();
    expect(cut.filter((l) => l.invoiceId === ids.C).every((l) => l.status === "ignored" && l.autoIgnoredBy === "cutoff")).toBe(true);
    expect(cut.filter((l) => l.invoiceId === ids.B).every((l) => l.status === "unmatched")).toBe(true);
    expect((await invoice(ids.C)).status).toBe("ignored");
    expect(await prisma.reconciliationAuditLog.count({ where: { action: "purchases_cutoff_set", at: { gte: startedAt } } })).toBeGreaterThanOrEqual(1);

    const review = (await (await call("GET", "/api/admin/bookkeeping/purchase-review", superCookie)).json()) as PurchaseReviewResponse;
    expect(review.stockStartDate).toBe("2001-03-01");
    expect(review.suppliers.find((s) => s.key === SUPPLIER)?.openInvoices).toBe(2);

    // The rule «Расход» now leaves the cutoff lines as they are (cutoff wins).
    const exp = (await (await rule(superCookie, { mode: "expense", expenseCategory: "services" })).json()) as ApplyRuleResult;
    expect(exp.ignoredByRule).toBe(3);
    expect((await lines()).filter((l) => l.autoIgnoredBy === "cutoff")).toHaveLength(1);

    const cleared = (await (await call("POST", "/api/admin/bookkeeping/stock-start", superCookie, { day: null })).json()) as CutoffResult;
    expect(cleared.day).toBeNull();
    // Cleared: invoice C follows the rule now (ignored by «Расход», not by the cutoff).
    const back = await lines();
    expect(back.filter((l) => l.invoiceId === ids.C).every((l) => l.autoIgnoredBy === "supplier_rule")).toBe(true);
  });

  it("removing the rule puts every rule-ignored line back to review", async () => {
    const r = (await (await rule(superCookie, { mode: null })).json()) as ApplyRuleResult;
    expect(r.reopened).toBe(4);
    expect(r.rule).toBeNull();
    expect(await prisma.supplierRule.findUnique({ where: { supplierIdno: SUPPLIER } })).toBeNull();
    expect((await lines()).filter((l) => l.status === "unmatched")).toHaveLength(4);
  });

  it("supplier payment term: one setting for «К оплате» and «Сегодня», journaled", async () => {
    expect((await call("PUT", "/api/admin/bookkeeping/supplier-term", superCookie, { days: 400 })).status).toBe(400);
    expect((await call("PUT", "/api/admin/bookkeeping/supplier-term", superCookie, { days: 45 })).status).toBe(200);
    const pay = (await (await call("GET", "/api/admin/bookkeeping/payables", superCookie)).json()) as PayablesResponse;
    expect(pay.termDays).toBe(45);
    // «Пора платить» = older than the term, except invoices closed by our advance, carried over from
    // before «Дата начала учёта» or already in a maib payment order (5bc73fec, 64902c68).
    for (const s of pay.suppliers) {
      for (const i of s.invoices) {
        const waiting = !i.coveredByAdvance && !i.beforeStart && !i.order;
        expect(i.due, i.document).toBe(waiting && i.days !== null && i.days > 45);
      }
    }
    const today = (await (await call("GET", "/api/admin/bookkeeping/today", superCookie)).json()) as TodayResponse;
    expect(today.supplierTermDays).toBe(45);
    expect(today.purchasesToReview.suppliers).toBeGreaterThanOrEqual(1);
    expect(today.supplierPayments?.count).toBe(pay.pending.length);
    expect(await prisma.reconciliationAuditLog.count({ where: { action: "supplier_term_set", at: { gte: startedAt } } })).toBeGreaterThanOrEqual(1);
  });

  it("bulk confirm validates and writes one summary journal entry", async () => {
    expect((await call("POST", "/api/admin/bookkeeping/supplier-allocations/bulk-confirm", superCookie, { ids: ["x"], minConfidence: 0 })).status).toBe(400);
    expect((await call("POST", "/api/admin/bookkeeping/supplier-allocations/bulk-confirm", superCookie, { ids: [], minConfidence: 90 })).status).toBe(400);
    const res = await call("POST", "/api/admin/bookkeeping/supplier-allocations/bulk-confirm", superCookie, { ids: ["not-a-real-id"], minConfidence: 90 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ done: 0, skipped: 1 });
    const log = await prisma.reconciliationAuditLog.findFirst({ where: { action: "supplier_alloc_bulk_confirm", at: { gte: startedAt } }, orderBy: { at: "desc" } });
    expect(log?.details).toMatchObject({ minConfidence: 90, requested: 1, done: 0, skipped: 1 });
  });
});
