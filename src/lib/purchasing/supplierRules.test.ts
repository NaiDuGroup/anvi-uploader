import { describe, expect, it } from "vitest";
import { effectiveExpenseCategory, isExpenseCategory } from "./expenseCategories";
import {
  desiredLineTarget,
  isBeforeStockStart,
  isConfidentMapping,
  isOwnedLine,
  planCounts,
  planPolicy,
  ruleCategory,
  type PolicyInvoice,
  type SupplierRuleLike,
} from "./supplierRules";
import { AUTO_POST_CONFIRMATIONS, isStockTargetKind } from "./types";

const d = (day: string) => new Date(`${day}T10:00:00.000Z`);

function invoice(id: string, day: string, lines: PolicyInvoice["lines"], historical = false): PolicyInvoice {
  return { id, issueDate: d(day), historical, lines };
}

const line = (id: string, status: string, autoIgnoredBy: string | null = null, mappingId: string | null = null) => ({
  id,
  status,
  autoIgnoredBy,
  mappingId,
});

const EXPENSE: SupplierRuleLike = { mode: "expense", expenseCategory: "fuel" };
const STOCK: SupplierRuleLike = { mode: "stock", expenseCategory: null };
const MIXED: SupplierRuleLike = { mode: "mixed", expenseCategory: "office" };

describe("supplier rule plan", () => {
  const inv = invoice("i1", "2026-11-10", [
    line("open1", "unmatched"),
    line("open2", "suggested", null, "m1"),
    line("posted", "posted"),
    line("manual", "ignored"),
  ]);

  it("expense ignores the open lines only (posted and hand-ignored stay)", () => {
    const plan = planPolicy([inv], () => EXPENSE, null);
    expect(plan.ignore.supplier_rule.sort()).toEqual(["open1", "open2"]);
    expect(plan.ignore.cutoff).toEqual([]);
    expect(plan.reopen).toEqual({ suggested: [], unmatched: [] });
    expect(plan.invoiceIds).toEqual(["i1"]);
    expect(planCounts(plan)).toEqual({ ignoredByRule: 2, ignoredByCutoff: 0, reopened: 0, invoices: 1 });
  });

  it("mixed and stock change nothing on open lines", () => {
    expect(planPolicy([inv], () => MIXED, null).invoiceIds).toEqual([]);
    expect(planPolicy([inv], () => STOCK, null).invoiceIds).toEqual([]);
    expect(planPolicy([inv], () => null, null).invoiceIds).toEqual([]);
  });

  it("applying expense twice is a no-op", () => {
    const after = invoice("i1", "2026-11-10", [
      line("open1", "ignored", "supplier_rule"),
      line("open2", "ignored", "supplier_rule", "m1"),
      line("posted", "posted"),
    ]);
    expect(planPolicy([after], () => EXPENSE, null).invoiceIds).toEqual([]);
  });

  it("switching from expense to another mode re-opens exactly the rule-ignored lines", () => {
    const after = invoice("i1", "2026-11-10", [
      line("a", "ignored", "supplier_rule"),
      line("b", "ignored", "supplier_rule", "m1"),
      line("manual", "ignored"),
      line("posted", "posted"),
    ]);
    for (const rule of [STOCK, MIXED, null]) {
      const plan = planPolicy([after], () => rule, null);
      expect(plan.reopen).toEqual({ suggested: ["b"], unmatched: ["a"] });
      expect(plan.ignore.supplier_rule).toEqual([]);
    }
  });

  it("historical rows are never touched", () => {
    const hist = invoice("h", "2025-01-01", [line("x", "unmatched")], true);
    expect(planPolicy([hist], () => EXPENSE, "2026-01-01").invoiceIds).toEqual([]);
  });
});

describe("stock start date (cutoff)", () => {
  it("compares the e-Factura document day, strictly before", () => {
    expect(isBeforeStockStart(d("2025-12-31"), "2026-01-01")).toBe(true);
    expect(isBeforeStockStart(new Date("2025-12-31T23:30:00.000Z"), "2026-01-01")).toBe(true);
    expect(isBeforeStockStart(d("2026-01-01"), "2026-01-01")).toBe(false);
    expect(isBeforeStockStart(null, "2026-01-01")).toBe(false);
    expect(isBeforeStockStart(d("2020-01-01"), null)).toBe(false);
  });

  it("sets aside open lines before the date, whatever the rule", () => {
    const old = invoice("old", "2025-12-01", [line("o1", "unmatched"), line("o2", "posted")]);
    const fresh = invoice("new", "2026-02-01", [line("n1", "unmatched")]);
    const plan = planPolicy([old, fresh], () => null, "2026-01-01");
    expect(plan.ignore.cutoff).toEqual(["o1"]);
    expect(plan.invoiceIds).toEqual(["old"]);
    expect(desiredLineTarget(old, EXPENSE, "2026-01-01")).toBe("cutoff");
  });

  it("moving the date earlier or clearing it restores cutoff lines (to the rule when there is one)", () => {
    const old = invoice("old", "2025-12-01", [line("o1", "ignored", "cutoff"), line("o2", "ignored", "cutoff", "m")]);
    const cleared = planPolicy([old], () => null, null);
    expect(cleared.reopen).toEqual({ suggested: ["o2"], unmatched: ["o1"] });
    const toRule = planPolicy([old], () => EXPENSE, "2025-06-01");
    expect(toRule.ignore.supplier_rule.sort()).toEqual(["o1", "o2"]);
    expect(toRule.reopen).toEqual({ suggested: [], unmatched: [] });
  });

  it("a rule-ignored line before a new cutoff is re-labelled, not re-opened", () => {
    const old = invoice("old", "2025-12-01", [line("o1", "ignored", "supplier_rule")]);
    const plan = planPolicy([old], () => EXPENSE, "2026-01-01");
    expect(plan.ignore.cutoff).toEqual(["o1"]);
  });
});

describe("owned lines", () => {
  it("only open and automation-ignored lines belong to the automation", () => {
    expect(isOwnedLine({ status: "unmatched", autoIgnoredBy: null })).toBe(true);
    expect(isOwnedLine({ status: "suggested", autoIgnoredBy: null })).toBe(true);
    expect(isOwnedLine({ status: "ignored", autoIgnoredBy: "cutoff" })).toBe(true);
    expect(isOwnedLine({ status: "ignored", autoIgnoredBy: null })).toBe(false);
    expect(isOwnedLine({ status: "posted", autoIgnoredBy: null })).toBe(false);
    expect(isOwnedLine({ status: "ignored", autoIgnoredBy: "something" })).toBe(false);
  });
});

describe("rule «stock»: only confident mappings post", () => {
  const ok = { targetKind: "stock_variant", confirmedCount: AUTO_POST_CONFIRMATIONS, lastUnitPriceExVat: 10 };
  const check = (m: Parameters<typeof isConfidentMapping>[0], price: number | null) =>
    isConfidentMapping(m, price, AUTO_POST_CONFIRMATIONS, isStockTargetKind);

  it("confirmed enough times, price within 30 % → posts", () => {
    expect(check(ok, 12)).toBe(true);
    expect(check(ok, null)).toBe(true);
  });
  it("too few confirmations, price jump, no mapping or unknown kind → waits", () => {
    expect(check({ ...ok, confirmedCount: AUTO_POST_CONFIRMATIONS - 1 }, 10)).toBe(false);
    expect(check(ok, 13.5)).toBe(false);
    expect(check(null, 10)).toBe(false);
    expect(check({ ...ok, targetKind: "whatever" }, 10)).toBe(false);
  });
});

describe("expense categories", () => {
  it("rule category: own, stock falls back to materials, mixed without one is none", () => {
    expect(ruleCategory(EXPENSE)).toBe("fuel");
    expect(ruleCategory(STOCK)).toBe("materials");
    expect(ruleCategory({ mode: "mixed", expenseCategory: null })).toBeNull();
    expect(ruleCategory(MIXED)).toBe("office");
    expect(ruleCategory(null)).toBeNull();
  });
  it("effective category: stored, else materials when something went to stock", () => {
    expect(effectiveExpenseCategory("telecom", 3)).toBe("telecom");
    expect(effectiveExpenseCategory(null, 1)).toBe("materials");
    expect(effectiveExpenseCategory(null, 0)).toBeNull();
    expect(effectiveExpenseCategory("bogus", 0)).toBeNull();
    expect(isExpenseCategory("repair_equipment")).toBe(true);
  });
});
