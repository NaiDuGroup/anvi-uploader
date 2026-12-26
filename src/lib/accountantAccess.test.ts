import { describe, expect, it } from "vitest";
import {
  ACCOUNTANT_HOME,
  ACCOUNTANT_SESSION_PREFIX,
  isAccountantApiAllowed,
  isAccountantPageAllowed,
  isAccountantSessionToken,
} from "./accountantAccess";
import { listApiRoutes } from "./apiRouteInventory";
import { canSendDebtReminders, canViewBookkeeping, isAccountant, isAdmin, isSuperAdmin } from "./roles";

/**
 * The audit: the complete list of API calls an accountant session may make. Adding a route that
 * matches the allowlist (or widening it) fails here until this list is updated on purpose.
 */
const EXPECTED_ALLOWED = [
  "GET /api/admin/accountant-questions",
  "GET /api/admin/accountant-questions/[id]",
  "PATCH /api/admin/accountant-questions/[id]",
  "POST /api/admin/accountant-questions/[id]/messages",
  "GET /api/admin/bank-statements",
  "GET /api/admin/bank-statements/[id]",
  // «Выписка из банка (API maib)» status line (read-only; POST stays super admin).
  "GET /api/admin/bank-statements/maib-api",
  "GET /api/admin/bank-transactions",
  // «Данные обновлены» strip on every «Бухгалтерия» tab (read-only).
  "GET /api/admin/bookkeeping/data-freshness",
  // «Бухгалтерия» stage 1: debt book + «Сегодня» (read-only; money decisions stay super admin).
  "GET /api/admin/bookkeeping/debts",
  // Stage 2 «Напомнить»: dialog data + reminder settings (read-only; sending, contacts and settings stay super admin).
  "GET /api/admin/bookkeeping/reminder-settings",
  "GET /api/admin/bookkeeping/reminders/[idno]",
  // Stage 3: «К оплате» + «Разбор по поставщикам» (read-only; rules, cutoff, bulk confirm and term stay super admin).
  "GET /api/admin/bookkeeping/payables",
  "GET /api/admin/bookkeeping/purchase-review",
  // Stage 4: «Платёжки» list only (create / review / refresh / cancel / BIC stay super admin).
  "GET /api/admin/bookkeeping/supplier-payments",
  // Stage 5: «Итоги» (read-only page).
  "GET /api/admin/bookkeeping/results",
  // «Из Telegram»: bot entries list (read-only; «Верно» / «Отклонить» / webhook stay super admin).
  "GET /api/admin/bookkeeping/telegram",
  "GET /api/admin/bookkeeping/today",
  "GET /api/admin/file-by-key",
  "GET /api/admin/fiscal-invoices",
  "GET /api/admin/fiscal-invoices/[id]",
  "GET /api/admin/fiscal-invoices/enrich-details",
  "GET /api/admin/purchase-invoices",
  "GET /api/admin/purchase-invoices/[id]",
  "GET /api/admin/purchase-invoices/paper/[id]",
  "GET /api/admin/reconciliation",
  "GET /api/admin/reconciliation/act/[idno]",
  "GET /api/admin/reconciliation/act/[idno]/pdf",
  "GET /api/admin/reconciliation/clients",
  "GET /api/admin/reconciliation/debtors/[idno]/open-invoices",
  "GET /api/admin/reconciliation/queue",
  "GET /api/admin/settlements",
  "GET /api/admin/settlements/[idno]",
  "GET /api/admin/settlements/[idno]/act",
  // «Оплачено наличными» list (read-only; POST / DELETE stay super admin).
  "GET /api/admin/settlements/cash-paid",
  // «Дата начала учёта»: read-only for the accountant (PUT stays super admin).
  "GET /api/admin/settlements/cutover",
  "GET /api/admin/settlements/journal",
  "GET /api/admin/settlements/supplier-match",
  "GET /api/admin/supplier-mappings",
  "GET /api/admin/suppliers",
  "GET /api/admin/suppliers/payments",
  "GET /api/auth/me",
  "POST /api/auth/login",
  "POST /api/auth/logout",
].sort();

describe("roles", () => {
  it("accountant is not staff, but may view bookkeeping", () => {
    expect(isAccountant("accountant")).toBe(true);
    expect(isAdmin("accountant")).toBe(false);
    expect(isSuperAdmin("accountant")).toBe(false);
    expect(canViewBookkeeping("accountant")).toBe(true);
    expect(canViewBookkeeping("superadmin")).toBe(true);
    expect(canViewBookkeeping("admin")).toBe(false);
    expect(canViewBookkeeping("workshop")).toBe(false);
    expect(canViewBookkeeping("customer")).toBe(false);
  });

  it("only the super admin sends payment reminders", () => {
    expect(canSendDebtReminders("superadmin")).toBe(true);
    for (const r of ["admin", "workshop", "accountant", "customer"]) expect(canSendDebtReminders(r)).toBe(false);
  });
});

describe("accountant session token", () => {
  it("is recognised by its prefix only", () => {
    expect(isAccountantSessionToken(`${ACCOUNTANT_SESSION_PREFIX}abc`)).toBe(true);
    expect(isAccountantSessionToken("abc")).toBe(false);
    expect(isAccountantSessionToken("xacct_abc")).toBe(false);
    expect(isAccountantSessionToken(undefined)).toBe(false);
    expect(isAccountantSessionToken(null)).toBe(false);
  });
});

describe("accountant API allowlist (middleware)", () => {
  const routes = listApiRoutes();

  it("finds the API routes", () => {
    expect(routes.length).toBeGreaterThan(150);
  });

  it("allows exactly the audited calls among all existing routes", () => {
    const allowed = routes
      .flatMap((r) => r.methods.filter((m) => isAccountantApiAllowed(m, r.sample)).map((m) => `${m} ${r.route}`))
      .sort();
    expect(allowed).toEqual(EXPECTED_ALLOWED);
  });

  it("never allows a write to bookkeeping (matching, categories, sync, imports, settlements …)", () => {
    const bookkeeping = /^\/api\/admin\/(bank-statements|bank-transactions|reconciliation|fiscal-invoices|settlements|suppliers|purchase-invoices|supplier-mappings|business-expenses|accounting|bookkeeping)(\/|$)/;
    const writes = routes.filter((r) => bookkeeping.test(r.route)).flatMap((r) => r.methods.filter((m) => m !== "GET").map((m) => [m, r.sample] as const));
    expect(writes.length).toBeGreaterThan(20);
    for (const [m, p] of writes) expect(isAccountantApiAllowed(m, p), `${m} ${p}`).toBe(false);
  });

  it("refuses create / any other method on questions", () => {
    expect(isAccountantApiAllowed("POST", "/api/admin/accountant-questions")).toBe(false);
    expect(isAccountantApiAllowed("DELETE", "/api/admin/accountant-questions/abc")).toBe(false);
    expect(isAccountantApiAllowed("PUT", "/api/admin/accountant-questions/abc")).toBe(false);
    expect(isAccountantApiAllowed("PATCH", "/api/admin/accountant-questions")).toBe(false);
    expect(isAccountantApiAllowed("PATCH", "/api/admin/accountant-questions/abc")).toBe(true);
    expect(isAccountantApiAllowed("POST", "/api/admin/accountant-questions/abc/messages")).toBe(true);
  });

  it("is exact: no prefixes, traversal or method tricks", () => {
    expect(isAccountantApiAllowed("GET", "/api/admin/settlements/")).toBe(true);
    expect(isAccountantApiAllowed("GET", "/api/admin/settlements/1/act/x")).toBe(false);
    expect(isAccountantApiAllowed("GET", "/api/admin/settlements/../users")).toBe(false);
    expect(isAccountantApiAllowed("GET", "/api/admin/settlements//x")).toBe(false);
    expect(isAccountantApiAllowed("GET", "/api/admin/users")).toBe(false);
    expect(isAccountantApiAllowed("GET", "/api/orders")).toBe(false);
    expect(isAccountantApiAllowed("OPTIONS", "/api/admin/settlements")).toBe(false);
    expect(isAccountantApiAllowed("HEAD", "/api/admin/settlements")).toBe(true);
    expect(isAccountantApiAllowed("post", "/api/admin/settlements/category")).toBe(false);
    expect(isAccountantApiAllowed("put", "/api/admin/settlements/category")).toBe(false);
  });
});

describe("accountant pages", () => {
  it("only «Бухгалтерия» and the login", () => {
    expect(ACCOUNTANT_HOME.startsWith("/admin/bookkeeping/")).toBe(true);
    expect(isAccountantPageAllowed("/admin/bookkeeping")).toBe(true);
    expect(isAccountantPageAllowed("/admin/bookkeeping/settlements/123")).toBe(true);
    expect(isAccountantPageAllowed("/admin/bookkeeping/questions")).toBe(true);
    // Stage 1 structure: every new tab stays reachable.
    for (const p of ["today", "clients", "clients/checks", "suppliers", "documents/sales", "documents/bank", "documents/statements", "documents/balances", "documents/journal"]) {
      expect(isAccountantPageAllowed(`/admin/bookkeeping/${p}`)).toBe(true);
    }
    expect(isAccountantPageAllowed("/admin/login")).toBe(true);
    expect(isAccountantPageAllowed("/admin/orders")).toBe(false);
    expect(isAccountantPageAllowed("/admin")).toBe(false);
    expect(isAccountantPageAllowed("/admin/bookkeepingx")).toBe(false);
    expect(isAccountantPageAllowed("/admin/users")).toBe(false);
    expect(isAccountantPageAllowed("/admin/bookkeeping/../users")).toBe(false);
  });
});
