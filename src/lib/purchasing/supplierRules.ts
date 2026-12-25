/**
 * «Разбор по поставщикам» (bookkeeping stage 3): what happens to the purchase
 * lines of a supplier once the owner answered «что это было?» for the whole
 * supplier, plus «до начала учёта склада». Pure: plain data in, a plan out.
 *
 * Only lines the automation owns are touched: open lines (unmatched /
 * suggested) and lines it ignored itself (`autoIgnoredBy` = supplier_rule |
 * cutoff). Lines posted to stock and lines a person ignored never change, so
 * switching a rule later cannot undo stock postings.
 *
 * Desired state of an owned line:
 *  1. invoice issued before the stock start date → ignored («cutoff»);
 *  2. else rule «expense» → ignored («supplier_rule», не складская позиция);
 *  3. else open (a line the automation ignored earlier is re-opened).
 * Stock bulk-posting (rule «stock») is a separate step on the open lines.
 */
import { isExpenseCategory, DEFAULT_STOCK_CATEGORY, type ExpenseCategory } from "./expenseCategories";
import { isPriceDriftSuspicious } from "./invoiceStatus";
import { PurchaseLineStatus } from "./types";

export const SUPPLIER_RULE_MODES = ["expense", "stock", "mixed"] as const;
export type SupplierRuleMode = (typeof SUPPLIER_RULE_MODES)[number];

export function isSupplierRuleMode(v: unknown): v is SupplierRuleMode {
  return typeof v === "string" && (SUPPLIER_RULE_MODES as readonly string[]).includes(v);
}

export const AUTO_IGNORE_REASONS = ["supplier_rule", "cutoff"] as const;
export type AutoIgnoreReason = (typeof AUTO_IGNORE_REASONS)[number];

export function isAutoIgnoreReason(v: unknown): v is AutoIgnoreReason {
  return typeof v === "string" && (AUTO_IGNORE_REASONS as readonly string[]).includes(v);
}

export interface SupplierRuleLike {
  mode: SupplierRuleMode;
  expenseCategory: ExpenseCategory | null;
}

/** Category a rule writes on its invoices: its own; «stock» falls back to materials; mixed without one: none. */
export function ruleCategory(rule: SupplierRuleLike | null): ExpenseCategory | null {
  if (!rule) return null;
  if (rule.expenseCategory && isExpenseCategory(rule.expenseCategory)) return rule.expenseCategory;
  return rule.mode === "stock" ? DEFAULT_STOCK_CATEGORY : null;
}

export interface PolicyLine {
  id: string;
  status: string;
  autoIgnoredBy: string | null;
  mappingId: string | null;
}

export interface PolicyInvoice {
  id: string;
  /** e-Factura issue date (the stored instant's UTC calendar day is the document date). */
  issueDate: Date | null;
  historical: boolean;
  lines: readonly PolicyLine[];
}

/** «YYYY-MM-DD» document day of a stored issue date (e-Factura local time stored as UTC). */
export function documentDay(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

/** Issued strictly before the stock start day. No date / no cutoff → false. */
export function isBeforeStockStart(issueDate: Date | null, stockStartDay: string | null): boolean {
  const day = documentDay(issueDate);
  return Boolean(day && stockStartDay && day < stockStartDay);
}

const OPEN = new Set<string>([PurchaseLineStatus.Unmatched, PurchaseLineStatus.Suggested]);

export function isOpenLineStatus(status: string): boolean {
  return OPEN.has(status);
}

/** Is the line the automation's to move (open, or ignored by the automation)? */
export function isOwnedLine(line: Pick<PolicyLine, "status" | "autoIgnoredBy">): boolean {
  if (OPEN.has(line.status)) return true;
  return line.status === PurchaseLineStatus.Ignored && isAutoIgnoreReason(line.autoIgnoredBy);
}

export type LineTarget = AutoIgnoreReason | "open";

export function desiredLineTarget(
  invoice: Pick<PolicyInvoice, "issueDate">,
  rule: SupplierRuleLike | null,
  stockStartDay: string | null,
): LineTarget {
  if (isBeforeStockStart(invoice.issueDate, stockStartDay)) return "cutoff";
  if (rule?.mode === "expense") return "supplier_rule";
  return "open";
}

export interface PolicyPlan {
  /** Lines to ignore, by reason (includes re-labelling cutoff ↔ supplier_rule). */
  ignore: Record<AutoIgnoreReason, string[]>;
  /** Auto-ignored lines to re-open, by the status they go back to. */
  reopen: { suggested: string[]; unmatched: string[] };
  /** Invoices with at least one changed line (statuses must be recomputed). */
  invoiceIds: string[];
}

export function emptyPlan(): PolicyPlan {
  return { ignore: { supplier_rule: [], cutoff: [] }, reopen: { suggested: [], unmatched: [] }, invoiceIds: [] };
}

/**
 * Plan for a set of invoices. `ruleOf` returns the rule of an invoice's
 * supplier (null = no rule). Historical rows (no lines) are skipped.
 */
export function planPolicy(
  invoices: readonly PolicyInvoice[],
  ruleOf: (invoice: PolicyInvoice) => SupplierRuleLike | null,
  stockStartDay: string | null,
): PolicyPlan {
  const plan = emptyPlan();
  for (const inv of invoices) {
    if (inv.historical) continue;
    const target = desiredLineTarget(inv, ruleOf(inv), stockStartDay);
    let changed = false;
    for (const line of inv.lines) {
      if (!isOwnedLine(line)) continue;
      if (target === "open") {
        if (line.status !== PurchaseLineStatus.Ignored) continue;
        (line.mappingId ? plan.reopen.suggested : plan.reopen.unmatched).push(line.id);
        changed = true;
      } else if (line.status !== PurchaseLineStatus.Ignored || line.autoIgnoredBy !== target) {
        plan.ignore[target].push(line.id);
        changed = true;
      }
    }
    if (changed) plan.invoiceIds.push(inv.id);
  }
  return plan;
}

export interface PlanCounts {
  /** Lines that become «не складская позиция» by the rule. */
  ignoredByRule: number;
  /** Lines set aside as «до начала учёта». */
  ignoredByCutoff: number;
  /** Auto-ignored lines put back to review. */
  reopened: number;
  /** Invoices with a changed line. */
  invoices: number;
}

export function planCounts(plan: PolicyPlan): PlanCounts {
  return {
    ignoredByRule: plan.ignore.supplier_rule.length,
    ignoredByCutoff: plan.ignore.cutoff.length,
    reopened: plan.reopen.suggested.length + plan.reopen.unmatched.length,
    invoices: plan.invoiceIds.length,
  };
}

export function isEmptyPlan(plan: PolicyPlan): boolean {
  return plan.invoiceIds.length === 0;
}

export interface MappingTrustInput {
  targetKind: string;
  confirmedCount: number;
  lastUnitPriceExVat: number | null;
}

/**
 * The existing auto-post rule: a mapping confirmed by hand at least
 * `AUTO_POST_CONFIRMATIONS` times, with the unit price within ±30 % of the last
 * invoice. The same rule the nightly sync uses (rule «stock» only runs it now).
 */
export function isConfidentMapping(
  mapping: MappingTrustInput | null | undefined,
  unitPriceExVat: number | null,
  minConfirmations: number,
  isKnownKind: (kind: string) => boolean,
): boolean {
  if (!mapping || !isKnownKind(mapping.targetKind)) return false;
  if (mapping.confirmedCount < minConfirmations) return false;
  return !isPriceDriftSuspicious(mapping.lastUnitPriceExVat, unitPriceExVat);
}
