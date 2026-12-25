/**
 * DB side of «Разбор по поставщикам» (bookkeeping stage 3): supplier rules,
 * «до начала учёта склада», the review list. The pure plan is in
 * `supplierRules.ts`; here it is loaded, applied in one transaction (a few
 * `updateMany` per call, no per-line round trips) and journaled.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getOrCreateAccountingSettings, invalidateAccountingSettings } from "@/lib/accounting/accountingSettings";
import { writeAudit, type AuditActor } from "@/lib/settlements/audit";
import { isExpenseCategory, type ExpenseCategory } from "./expenseCategories";
import { deriveInvoiceStatus } from "./invoiceStatus";
import { supplierKey } from "./postPurchaseLine";
import { purchaseCostsIncludeVat } from "./purchaseCostBasis";
import { applyMappings } from "./syncPurchaseInvoices";
import {
  AUTO_IGNORE_REASONS,
  documentDay,
  emptyPlan,
  isConfidentMapping,
  isOpenLineStatus,
  isSupplierRuleMode,
  planCounts,
  planPolicy,
  ruleCategory,
  type PlanCounts,
  type PolicyInvoice,
  type PolicyPlan,
  type SupplierRuleLike,
  type SupplierRuleMode,
} from "./supplierRules";
import { AUTO_POST_CONFIRMATIONS, isStockTargetKind, PurchaseLineStatus, StockTargetKind } from "./types";

type Db = typeof prisma | Prisma.TransactionClient;

const OPEN_STATUSES: string[] = [PurchaseLineStatus.Unmatched, PurchaseLineStatus.Suggested];
const CHUNK = 1000;
const TX = { maxWait: 10_000, timeout: 60_000 } as const;

const chunks = <T>(list: readonly T[], size = CHUNK): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

export interface SupplierRuleDto {
  key: string;
  name: string | null;
  mode: SupplierRuleMode;
  expenseCategory: ExpenseCategory | null;
  note: string | null;
  updatedAt: string;
  updatedByName: string | null;
}

type RuleRow = { supplierIdno: string; supplierName: string | null; mode: string; expenseCategory: string | null; note: string | null; updatedAt: Date; updatedByName: string | null };

function toRule(r: RuleRow): SupplierRuleDto | null {
  if (!isSupplierRuleMode(r.mode)) return null;
  return {
    key: r.supplierIdno,
    name: r.supplierName,
    mode: r.mode,
    expenseCategory: isExpenseCategory(r.expenseCategory) ? r.expenseCategory : null,
    note: r.note,
    updatedAt: r.updatedAt.toISOString(),
    updatedByName: r.updatedByName,
  };
}

export async function loadSupplierRules(db: Db = prisma): Promise<Map<string, SupplierRuleDto>> {
  const rows = await db.supplierRule.findMany();
  const out = new Map<string, SupplierRuleDto>();
  for (const r of rows) {
    const rule = toRule(r);
    if (rule) out.set(rule.key, rule);
  }
  return out;
}

/** «YYYY-MM-DD» or null. */
export async function loadStockStartDay(): Promise<string | null> {
  try {
    const s = await getOrCreateAccountingSettings();
    const d = (s as { stockStartDate?: Date | null }).stockStartDate;
    return d ? documentDay(d) : null;
  } catch (error) {
    console.error("purchases: stock start date not loaded:", error);
    return null;
  }
}

/** Invoices of one supplier key (IDNO, or `name:` for invoices without one). */
export function supplierInvoiceWhere(key: string): Prisma.PurchaseInvoiceWhereInput {
  return key.startsWith("name:") ? { supplierIdno: null } : { supplierIdno: key };
}

const POLICY_SELECT = {
  id: true,
  supplierIdno: true,
  supplierName: true,
  issueDate: true,
  historical: true,
  lines: { select: { id: true, status: true, autoIgnoredBy: true, mappingId: true } },
} satisfies Prisma.PurchaseInvoiceSelect;

type PolicyRow = Prisma.PurchaseInvoiceGetPayload<{ select: typeof POLICY_SELECT }>;

/** Only invoices where the automation owns some line (open or auto-ignored). */
const OWNED_LINES_WHERE: Prisma.PurchaseInvoiceWhereInput = {
  historical: false,
  lines: {
    some: {
      OR: [
        { status: { in: OPEN_STATUSES } },
        { status: PurchaseLineStatus.Ignored, autoIgnoredBy: { in: [...AUTO_IGNORE_REASONS] } },
      ],
    },
  },
};

async function loadPolicyInvoices(db: Db, where: Prisma.PurchaseInvoiceWhereInput, key?: string): Promise<PolicyRow[]> {
  const rows = await db.purchaseInvoice.findMany({ where: { AND: [OWNED_LINES_WHERE, where] }, select: POLICY_SELECT });
  return key ? rows.filter((r) => supplierKey(r) === key) : rows;
}

function asPolicy(r: PolicyRow): PolicyInvoice {
  return { id: r.id, issueDate: r.issueDate, historical: r.historical, lines: r.lines };
}

/** Writes a plan: line updates guarded by their current state, then invoice statuses. */
export async function applyPlan(db: Prisma.TransactionClient, plan: PolicyPlan, actorId: string | null): Promise<void> {
  const now = new Date();
  const owned: Prisma.PurchaseInvoiceLineWhereInput = {
    OR: [
      { status: { in: OPEN_STATUSES } },
      { status: PurchaseLineStatus.Ignored, autoIgnoredBy: { in: [...AUTO_IGNORE_REASONS] } },
    ],
  };
  for (const reason of AUTO_IGNORE_REASONS) {
    for (const ids of chunks(plan.ignore[reason])) {
      await db.purchaseInvoiceLine.updateMany({
        where: { id: { in: ids }, ...owned },
        data: {
          status: PurchaseLineStatus.Ignored,
          autoIgnoredBy: reason,
          postedKind: StockTargetKind.Ignore,
          postedTargetId: null,
          postedQuantity: new Prisma.Decimal(0),
          postedCostMdl: new Prisma.Decimal(0),
          postedAt: now,
          postedAuto: true,
          postedById: actorId,
        },
      });
    }
  }
  const reopenData = (status: PurchaseLineStatus) => ({
    status,
    autoIgnoredBy: null,
    postedKind: null,
    postedTargetId: null,
    postedQuantity: null,
    postedCostMdl: null,
    postedAt: null,
    postedAuto: false,
    postedById: null,
  });
  const autoIgnored = { status: PurchaseLineStatus.Ignored, autoIgnoredBy: { in: [...AUTO_IGNORE_REASONS] } };
  for (const ids of chunks(plan.reopen.suggested)) {
    await db.purchaseInvoiceLine.updateMany({ where: { id: { in: ids }, ...autoIgnored }, data: reopenData(PurchaseLineStatus.Suggested) });
  }
  for (const ids of chunks(plan.reopen.unmatched)) {
    await db.purchaseInvoiceLine.updateMany({ where: { id: { in: ids }, ...autoIgnored }, data: reopenData(PurchaseLineStatus.Unmatched) });
  }
  await refreshInvoiceStatuses(db, plan.invoiceIds);
}

/** Recomputes the derived status of many invoices with a handful of queries. */
export async function refreshInvoiceStatuses(db: Db, invoiceIds: readonly string[]): Promise<void> {
  for (const ids of chunks([...new Set(invoiceIds)])) {
    const lines = await db.purchaseInvoiceLine.findMany({ where: { invoiceId: { in: ids } }, select: { invoiceId: true, status: true } });
    const byInvoice = new Map<string, string[]>(ids.map((id) => [id, []]));
    for (const l of lines) byInvoice.get(l.invoiceId)?.push(l.status);
    const byStatus = new Map<string, string[]>();
    for (const [id, statuses] of byInvoice) {
      const s = deriveInvoiceStatus(statuses);
      byStatus.set(s, [...(byStatus.get(s) ?? []), id]);
    }
    for (const [status, list] of byStatus) {
      await db.purchaseInvoice.updateMany({ where: { id: { in: list } }, data: { status } });
    }
  }
}

/** Rule-sourced categories of a supplier's invoices follow the rule (hand-set ones stay). */
async function applyRuleCategory(db: Db, key: string, rule: SupplierRuleLike | null): Promise<number> {
  const category = ruleCategory(rule);
  const base: Prisma.PurchaseInvoiceWhereInput = {
    ...supplierInvoiceWhere(key),
    OR: [{ expenseCategorySource: null }, { expenseCategorySource: "rule" }],
  };
  if (key.startsWith("name:")) {
    // Rare (no IDNO): filter by the name key in JS.
    const rows = await db.purchaseInvoice.findMany({ where: base, select: { id: true, supplierIdno: true, supplierName: true } });
    const ids = rows.filter((r) => supplierKey(r) === key).map((r) => r.id);
    if (ids.length === 0) return 0;
    const res = await db.purchaseInvoice.updateMany({
      where: { id: { in: ids } },
      data: { expenseCategory: category, expenseCategorySource: category ? "rule" : null },
    });
    return res.count;
  }
  const res = await db.purchaseInvoice.updateMany({
    where: category ? base : { ...supplierInvoiceWhere(key), expenseCategorySource: "rule" },
    data: { expenseCategory: category, expenseCategorySource: category ? "rule" : null },
  });
  return res.count;
}

/** Open lines whose remembered mapping would post today (the rule «stock» preview). */
async function countConfidentLines(where: Prisma.PurchaseInvoiceWhereInput, key?: string): Promise<{ lines: number; byKey: Map<string, number> }> {
  const invoices = await prisma.purchaseInvoice.findMany({
    where: { ...where, historical: false, lines: { some: { status: { in: OPEN_STATUSES } } } },
    select: {
      supplierIdno: true,
      supplierName: true,
      lines: { where: { status: { in: OPEN_STATUSES } }, select: { normalizedName: true, unitPriceExVat: true } },
    },
  });
  const rows = key ? invoices.filter((i) => supplierKey(i) === key) : invoices;
  const keys = [...new Set(rows.map((r) => supplierKey(r)))];
  const mappings = keys.length
    ? await prisma.supplierItemMapping.findMany({
        where: { supplierIdno: { in: keys }, confirmedCount: { gte: AUTO_POST_CONFIRMATIONS } },
        select: { supplierIdno: true, normalizedName: true, targetKind: true, confirmedCount: true, lastUnitPriceExVat: true },
      })
    : [];
  const byName = new Map(mappings.map((m) => [`${m.supplierIdno}|${m.normalizedName}`, m]));
  const byKey = new Map<string, number>();
  let lines = 0;
  for (const inv of rows) {
    const k = supplierKey(inv);
    for (const l of inv.lines) {
      const m = byName.get(`${k}|${l.normalizedName}`);
      const ok = isConfidentMapping(
        m && { targetKind: m.targetKind, confirmedCount: m.confirmedCount, lastUnitPriceExVat: m.lastUnitPriceExVat == null ? null : Number(m.lastUnitPriceExVat) },
        l.unitPriceExVat == null ? null : Number(l.unitPriceExVat),
        AUTO_POST_CONFIRMATIONS,
        isStockTargetKind,
      );
      if (!ok) continue;
      lines += 1;
      byKey.set(k, (byKey.get(k) ?? 0) + 1);
    }
  }
  return { lines, byKey };
}

/** Runs the existing auto-post on every open invoice of the supplier. Returns lines posted / ignored. */
async function bulkPostConfident(key: string): Promise<{ posted: number; ignored: number; review: number }> {
  const invoices = await prisma.purchaseInvoice.findMany({
    where: { ...supplierInvoiceWhere(key), historical: false, detailsFetchedAt: { not: null }, lines: { some: { status: { in: OPEN_STATUSES } } } },
    select: { id: true, supplierIdno: true, supplierName: true },
  });
  const costsIncludeVat = await purchaseCostsIncludeVat();
  const out = { posted: 0, ignored: 0, review: 0 };
  for (const inv of invoices) {
    if (supplierKey(inv) !== key) continue;
    for (const o of await applyMappings(inv.id, costsIncludeVat)) out[o] += 1;
  }
  return out;
}

export class SupplierRuleError extends Error {
  constructor(public code: "invalid_key" | "invalid_mode" | "invalid_category" | "not_found") {
    super(code);
  }
}

export interface ApplyRuleResult extends PlanCounts {
  dryRun: boolean;
  /** Rule «stock»: lines posted by the confident mappings (preview: lines that would). */
  posted: number;
  /** Invoices whose category followed the rule (not in a preview). */
  categorized: number;
  /** Open invoices / lines of the supplier before the change. */
  openInvoices: number;
  openLines: number;
  rule: SupplierRuleDto | null;
}

async function openCounts(key: string): Promise<{ invoices: number; lines: number }> {
  const rows = await prisma.purchaseInvoice.findMany({
    where: { ...supplierInvoiceWhere(key), historical: false, lines: { some: { status: { in: OPEN_STATUSES } } } },
    select: { supplierIdno: true, supplierName: true, _count: { select: { lines: { where: { status: { in: OPEN_STATUSES } } } } } },
  });
  const mine = rows.filter((r) => supplierKey(r) === key);
  return { invoices: mine.length, lines: mine.reduce((t, r) => t + r._count.lines, 0) };
}

/**
 * Sets (mode) or removes (mode null) the rule of a supplier and applies it to
 * its existing invoices at once. `dryRun`: only counts what would change.
 */
export async function applySupplierRule(input: {
  key: string;
  mode: SupplierRuleMode | null;
  expenseCategory?: string | null;
  note?: string | null;
  actor: AuditActor | null;
  dryRun?: boolean;
}): Promise<ApplyRuleResult> {
  const key = input.key.trim();
  if (!key || key.length > 200) throw new SupplierRuleError("invalid_key");
  if (input.mode !== null && !isSupplierRuleMode(input.mode)) throw new SupplierRuleError("invalid_mode");
  const category = input.expenseCategory ?? null;
  if (category !== null && !isExpenseCategory(category)) throw new SupplierRuleError("invalid_category");
  if (input.mode === "expense" && !category) throw new SupplierRuleError("invalid_category");

  const sample = await prisma.purchaseInvoice.findFirst({
    where: supplierInvoiceWhere(key),
    orderBy: { issueDate: { sort: "desc", nulls: "last" } },
    select: { supplierIdno: true, supplierName: true },
  });
  const existing = await prisma.supplierRule.findUnique({ where: { supplierIdno: key } });
  if (!sample && !existing) throw new SupplierRuleError("not_found");

  const rule: SupplierRuleLike | null = input.mode ? { mode: input.mode, expenseCategory: (category as ExpenseCategory | null) ?? null } : null;
  const stockStart = await loadStockStartDay();
  const before = await openCounts(key);
  const invoices = await loadPolicyInvoices(prisma, supplierInvoiceWhere(key), key);
  const plan = planPolicy(invoices.map(asPolicy), () => rule, stockStart);
  const counts = planCounts(plan);

  if (input.dryRun) {
    const posted = rule?.mode === "stock" ? (await countConfidentLines(supplierInvoiceWhere(key), key)).lines : 0;
    return { ...counts, dryRun: true, posted, categorized: 0, openInvoices: before.invoices, openLines: before.lines, rule: existing ? toRule(existing) : null };
  }

  const actorId = input.actor?.id ?? null;
  const actorExists = actorId ? Boolean(await prisma.user.findUnique({ where: { id: actorId }, select: { id: true } })) : false;
  const saved = await prisma.$transaction(async (tx) => {
    let row: RuleRow | null = null;
    if (input.mode) {
      const data = {
        supplierName: sample?.supplierName ?? existing?.supplierName ?? null,
        mode: input.mode,
        expenseCategory: category,
        note: input.note?.trim().slice(0, 500) || null,
        updatedById: actorId,
        updatedByName: input.actor?.name ?? null,
      };
      row = await tx.supplierRule.upsert({ where: { supplierIdno: key }, create: { supplierIdno: key, ...data }, update: data });
    } else if (existing) {
      await tx.supplierRule.delete({ where: { supplierIdno: key } });
    }
    await applyPlan(tx, plan, actorExists ? actorId : null);
    return row;
  }, TX);
  const categorized = await applyRuleCategory(prisma, key, rule);

  let posted = 0;
  if (rule?.mode === "stock") {
    try {
      posted = (await bulkPostConfident(key)).posted;
    } catch (error) {
      // The rule and its plan are saved; a failed auto-post leaves lines for review.
      console.error(`supplier rule ${key}: bulk post failed:`, error);
    }
  }

  await writeAudit(input.actor, {
    action: "supplier_rule_set",
    entityType: "supplier_rule",
    entityId: key,
    counterpartyIdno: key.startsWith("name:") ? null : key,
    details: {
      supplierName: sample?.supplierName ?? existing?.supplierName ?? null,
      mode: input.mode,
      category: ruleCategory(rule),
      previousMode: existing?.mode ?? null,
      previousCategory: existing?.expenseCategory ?? null,
      ignored: counts.ignoredByRule,
      reopened: counts.reopened,
      posted,
      invoices: counts.invoices,
    },
  });

  return {
    ...counts,
    dryRun: false,
    posted,
    categorized,
    openInvoices: before.invoices,
    openLines: before.lines,
    rule: saved ? toRule(saved) : null,
  };
}

export interface CutoffResult extends PlanCounts {
  dryRun: boolean;
  day: string | null;
  previousDay: string | null;
}

/**
 * «Всё до <дата> — до начала учёта»: saves the stock start day (null clears it)
 * and moves every owned line accordingly (before → ignored «cutoff», on/after a
 * moved date → back to its rule / review).
 */
export async function setStockStartDate(input: { day: string | null; actor: AuditActor | null; dryRun?: boolean }): Promise<CutoffResult> {
  const previousDay = await loadStockStartDay();
  const rules = await loadSupplierRules();
  const invoices = await loadPolicyInvoices(prisma, {});
  const byId = new Map(invoices.map((r) => [r.id, r]));
  const plan = planPolicy(invoices.map(asPolicy), (inv) => rules.get(supplierKey(byId.get(inv.id)!)) ?? null, input.day);
  const counts = planCounts(plan);
  if (input.dryRun) return { ...counts, dryRun: true, day: input.day, previousDay };

  const actorId = input.actor?.id ?? null;
  const actorExists = actorId ? Boolean(await prisma.user.findUnique({ where: { id: actorId }, select: { id: true } })) : false;
  await prisma.$transaction(async (tx) => {
    await tx.accountingSettings.upsert({
      where: { id: "default" },
      create: { id: "default", productionCosts: {}, stockStartDate: input.day ? new Date(`${input.day}T00:00:00.000Z`) : null },
      update: { stockStartDate: input.day ? new Date(`${input.day}T00:00:00.000Z`) : null },
    });
    await applyPlan(tx, plan, actorExists ? actorId : null);
  }, TX);
  invalidateAccountingSettings();
  await writeAudit(input.actor, {
    action: "purchases_cutoff_set",
    entityType: "accounting_settings",
    entityId: "default",
    details: { day: input.day, previousDay, ignored: counts.ignoredByCutoff, reopened: counts.reopened, invoices: counts.invoices },
  });
  return { ...counts, dryRun: false, day: input.day, previousDay };
}

/**
 * Sync hook: applies rules «expense» and the stock start date to the given
 * (newly fetched / still open) invoices before mappings run. Returns lines ignored.
 */
export async function applyPoliciesToInvoices(invoiceIds: readonly string[]): Promise<PlanCounts> {
  if (invoiceIds.length === 0) return planCounts(emptyPlan());
  const [rules, stockStart] = await Promise.all([loadSupplierRules(), loadStockStartDay()]);
  if (rules.size === 0 && !stockStart) return planCounts(emptyPlan());
  const invoices = await loadPolicyInvoices(prisma, { id: { in: [...invoiceIds] } });
  const byId = new Map(invoices.map((r) => [r.id, r]));
  const plan = planPolicy(invoices.map(asPolicy), (inv) => rules.get(supplierKey(byId.get(inv.id)!)) ?? null, stockStart);
  if (plan.invoiceIds.length > 0) {
    await prisma.$transaction((tx) => applyPlan(tx, plan, null), TX);
    // New invoices of a ruled supplier get its category too.
    for (const key of new Set(invoices.map((r) => supplierKey(r)))) {
      const rule = rules.get(key);
      if (rule) await applyRuleCategory(prisma, key, rule);
    }
  }
  return planCounts(plan);
}

// ─── Review list ─────────────────────────────────────────────────────────────

export interface ReviewSupplierRow {
  key: string;
  idno: string | null;
  name: string;
  openInvoices: number;
  openLines: number;
  /** Sum of the open invoices (incl. VAT). */
  total: number;
  firstDate: string | null;
  lastDate: string | null;
  /** Up to 3 most frequent distinct line names (raw text of one of them). */
  sampleNames: string[];
  /** Open lines a confident mapping would post now (rule «stock»). */
  confidentLines: number;
  rule: SupplierRuleDto | null;
}

export interface RuleListRow extends SupplierRuleDto {
  /** Lines the rule ignored (still ignored by it). */
  ignoredLines: number;
  invoices: number;
}

export interface PurchaseReviewResponse {
  suppliers: ReviewSupplierRow[];
  totals: { invoices: number; suppliers: number; withoutRule: number; lines: number; sum: number };
  rules: RuleListRow[];
  stockStartDate: string | null;
  cutoff: { invoices: number; lines: number };
  generatedAt: string;
}

const SAMPLE_NAMES = 3;

export async function loadPurchaseReview(): Promise<PurchaseReviewResponse> {
  const [invoices, rules, stockStartDate, ruleIgnored, cutoffIgnored] = await Promise.all([
    prisma.purchaseInvoice.findMany({
      where: { historical: false, lines: { some: { status: { in: OPEN_STATUSES } } } },
      select: {
        id: true,
        supplierIdno: true,
        supplierName: true,
        issueDate: true,
        totalAmount: true,
        lines: { where: { status: { in: OPEN_STATUSES } }, select: { name: true, normalizedName: true } },
      },
    }),
    loadSupplierRules(),
    loadStockStartDay(),
    prisma.purchaseInvoiceLine.findMany({
      where: { status: PurchaseLineStatus.Ignored, autoIgnoredBy: "supplier_rule" },
      select: { invoiceId: true, invoice: { select: { supplierIdno: true, supplierName: true } } },
    }),
    prisma.purchaseInvoiceLine.groupBy({
      by: ["invoiceId"],
      where: { status: PurchaseLineStatus.Ignored, autoIgnoredBy: "cutoff" },
      _count: { _all: true },
    }),
  ]);
  const confident = await countConfidentLines({});

  type Acc = ReviewSupplierRow & { names: Map<string, { count: number; raw: string }>; total100: number };
  const by = new Map<string, Acc>();
  for (const inv of invoices) {
    const key = supplierKey(inv);
    let a = by.get(key);
    if (!a) {
      a = {
        key,
        idno: inv.supplierIdno,
        name: inv.supplierName?.trim() || inv.supplierIdno || "—",
        openInvoices: 0,
        openLines: 0,
        total: 0,
        total100: 0,
        firstDate: null,
        lastDate: null,
        sampleNames: [],
        confidentLines: confident.byKey.get(key) ?? 0,
        rule: rules.get(key) ?? null,
        names: new Map(),
      };
      by.set(key, a);
    }
    a.openInvoices += 1;
    a.openLines += inv.lines.length;
    a.total100 += Math.round(Number(inv.totalAmount ?? 0) * 100);
    const iso = inv.issueDate?.toISOString() ?? null;
    if (iso) {
      if (!a.firstDate || iso < a.firstDate) a.firstDate = iso;
      if (!a.lastDate || iso > a.lastDate) {
        a.lastDate = iso;
        if (inv.supplierName?.trim()) a.name = inv.supplierName.trim();
      }
    }
    for (const l of inv.lines) {
      const n = a.names.get(l.normalizedName);
      if (n) n.count += 1;
      else a.names.set(l.normalizedName, { count: 1, raw: l.name });
    }
  }
  const suppliers: ReviewSupplierRow[] = [...by.values()]
    .map(({ names, total100, ...row }) => ({
      ...row,
      total: total100 / 100,
      sampleNames: [...names.values()]
        .sort((x, y) => y.count - x.count || x.raw.localeCompare(y.raw))
        .slice(0, SAMPLE_NAMES)
        .map((n) => n.raw),
    }))
    .sort((a, b) => b.openInvoices - a.openInvoices || b.total - a.total || a.name.localeCompare(b.name));

  const ignoredBy = new Map<string, { lines: number; invoices: Set<string> }>();
  for (const l of ruleIgnored) {
    const k = supplierKey(l.invoice);
    const g = ignoredBy.get(k) ?? { lines: 0, invoices: new Set<string>() };
    g.lines += 1;
    g.invoices.add(l.invoiceId);
    ignoredBy.set(k, g);
  }
  const ruleRows: RuleListRow[] = [...rules.values()]
    .map((r) => ({ ...r, ignoredLines: ignoredBy.get(r.key)?.lines ?? 0, invoices: ignoredBy.get(r.key)?.invoices.size ?? 0 }))
    .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));

  return {
    suppliers,
    totals: {
      invoices: suppliers.reduce((t, s) => t + s.openInvoices, 0),
      suppliers: suppliers.length,
      withoutRule: suppliers.filter((s) => !s.rule).length,
      lines: suppliers.reduce((t, s) => t + s.openLines, 0),
      sum: Math.round(suppliers.reduce((t, s) => t + s.total * 100, 0)) / 100,
    },
    rules: ruleRows,
    stockStartDate,
    cutoff: { invoices: cutoffIgnored.length, lines: cutoffIgnored.reduce((t, g) => t + g._count._all, 0) },
    generatedAt: new Date().toISOString(),
  };
}

/** «Сегодня»: open invoices, their suppliers, suppliers without a rule. */
export async function countPurchaseReview(): Promise<{ invoices: number; suppliers: number; withoutRule: number }> {
  const [rows, rules] = await Promise.all([
    prisma.purchaseInvoice.findMany({
      where: { historical: false, lines: { some: { status: { in: OPEN_STATUSES } } } },
      select: { supplierIdno: true, supplierName: true },
    }),
    prisma.supplierRule.findMany({ select: { supplierIdno: true } }),
  ]);
  const ruled = new Set(rules.map((r) => r.supplierIdno));
  const keys = new Set(rows.map((r) => supplierKey(r)));
  return { invoices: rows.length, suppliers: keys.size, withoutRule: [...keys].filter((k) => !ruled.has(k)).length };
}

export { isOpenLineStatus };
