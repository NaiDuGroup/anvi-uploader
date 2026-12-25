/**
 * «Бухгалтерия» stage 1: the ONE debt book and the «Сегодня» aggregation.
 *
 * Everything here is derived from the settlements balance (`settlements/balance.ts`):
 * e-Factura invoices − bank payments − B/f receipts − cash marks, from
 * «Дата начала учёта» with opening balances; «Служебные» categories carry no
 * debt. «Просрочено» uses the one payment term (`settlements/paymentTerm.ts`).
 * Pure: no Prisma, no React (safe for client components and unit tests).
 */
import { SERVICE_CATEGORIES } from "@/lib/settlements/categories";
import { isLive, type Cutover } from "@/lib/settlements/cutover";
import type { CheckSignal, CheckType, SettlementRow, SettlementSummary } from "@/lib/settlements/types";
import { isReminderDue, splitByReminder, type LastReminder } from "./reminders";

/** Below a cent an amount is zero. */
const ZERO = 0.005;
const cents = (n: number): number => Math.round(n * 100);
const mdl = (c: number): number => c / 100;

// ─── Sides ───────────────────────────────────────────────────────────────────

export type DebtSide = "clients" | "suppliers";

/**
 * Which list a party belongs to. Client side: they owe us / we hold their money
 * (advance, overpayment, a payment without an invoice); supplier side: we owe
 * them / we paid them ahead. Service parties (taxes, bank, own…) are in neither.
 */
export function sideOf(row: SettlementRow): DebtSide | null {
  if (row.state === "service") return null;
  if (row.category && SERVICE_CATEGORIES.has(row.category)) return null;
  switch (row.state) {
    case "they_owe":
    case "they_overpaid":
      return "clients";
    case "we_owe":
    case "we_overpaid":
      return "suppliers";
    case "unclassified":
      // No invoices either way and no category. Money from them sits with us (a client
      // advance / payment without an invoice). Money we paid them (rent, people, acts
      // without e-Factura…) is not a supplier debt: it waits for a category in
      // «Документы → Сальдо всех фирм» instead of inflating «Заплатили вперёд».
      return row.balance < -ZERO ? "clients" : null;
    case "settled":
      if (row.salesInvoiceCount > 0) return "clients";
      if (row.purchaseInvoiceCount > 0) return "suppliers";
      return null;
    default:
      return null;
  }
}

export type ClientFilter = "owe_us" | "overdue" | "remind" | "we_owe" | "all";
export const CLIENT_FILTERS: readonly ClientFilter[] = ["owe_us", "overdue", "remind", "we_owe", "all"];

/** What «Не напоминали N+ дней» needs besides the row. */
export interface ReminderFilterContext {
  last: ReadonlyMap<string, LastReminder>;
  paused: ReadonlySet<string>;
  now: Date;
  intervalDays: number;
}

export type SupplierFilter = "we_owe" | "overpaid" | "all";
export const SUPPLIER_FILTERS: readonly SupplierFilter[] = ["we_owe", "overpaid", "all"];

/**
 * Client list chips: + they owe us (balance > 0), − we owe them (balance < 0);
 * «remind»: overdue, not on pause, never reminded or reminded `intervalDays`+ ago.
 */
export function matchesClientFilter(row: SettlementRow, f: ClientFilter, reminders?: ReminderFilterContext): boolean {
  switch (f) {
    case "owe_us":
      return row.balance > ZERO;
    case "overdue":
      return row.overdue > ZERO;
    case "remind":
      if (row.overdue <= ZERO) return false;
      if (!reminders) return true;
      return !reminders.paused.has(row.idno) && isReminderDue(reminders.last.get(row.idno), reminders.now, reminders.intervalDays);
    case "we_owe":
      return row.balance < -ZERO;
    default:
      return true;
  }
}

/** Supplier list chips: − we owe them, + we paid ahead. */
export function matchesSupplierFilter(row: SettlementRow, f: SupplierFilter): boolean {
  switch (f) {
    case "we_owe":
      return row.balance < -ZERO;
    case "overpaid":
      return row.balance > ZERO;
    default:
      return true;
  }
}

export function matchesQuery(row: Pick<SettlementRow, "name" | "idno">, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return row.name.toLowerCase().includes(q) || row.idno.includes(q);
}

export type DebtBookSort = "amount" | "age";

/**
 * The number a row is shown and sorted by: a client that owes us — the current
 * debt (from «Дата начала учёта», signed by the buyer); everyone else — |balance|.
 */
export function mainAmount(row: SettlementRow): number {
  return row.state === "they_owe" && row.balance > ZERO ? (row.debtCurrent ?? row.balance) : Math.abs(row.balance);
}

/** The parts of a client debt shown apart from the current one (0 when none). */
export function debtExtras(row: SettlementRow): { prior: number; unsigned: number; duplicate: number } {
  if (row.state !== "they_owe" || row.balance <= ZERO) return { prior: 0, unsigned: 0, duplicate: 0 };
  return { prior: row.debtPrior ?? 0, unsigned: row.debtUnsigned ?? 0, duplicate: row.debtDuplicate ?? 0 };
}

/** Largest main amount first, then the whole |balance|, then name. */
export function byAmount(a: SettlementRow, b: SettlementRow): number {
  const d = mainAmount(b) - mainAmount(a);
  if (Math.abs(d) >= ZERO) return d;
  const w = Math.abs(b.balance) - Math.abs(a.balance);
  return Math.abs(w) >= ZERO ? w : a.name.localeCompare(b.name);
}

/** Oldest unpaid invoice first; rows without one go last (by amount). */
export function byAge(a: SettlementRow, b: SettlementRow): number {
  if (a.debtDays === null || b.debtDays === null) {
    if (a.debtDays !== b.debtDays) return a.debtDays === null ? 1 : -1;
  } else if (a.debtDays !== b.debtDays) {
    return b.debtDays - a.debtDays;
  }
  return byAmount(a, b);
}

export function sortDebtRows(rows: readonly SettlementRow[], sort: DebtBookSort): SettlementRow[] {
  return [...rows].sort(sort === "age" ? byAge : byAmount);
}

/** Latest payment on the party's side of the book. */
export function lastPaymentOf(row: SettlementRow, side: DebtSide): string | null {
  return side === "clients" ? row.lastPaymentInAt : row.lastPaymentOutAt;
}

/** Invoices on the party's side of the book. */
export function invoiceCountOf(row: SettlementRow, side: DebtSide): number {
  return side === "clients" ? row.salesInvoiceCount : row.purchaseInvoiceCount;
}

export interface ClientSummary {
  /** «Нам должны»: sum of positive client balances. */
  oweUs: number;
  oweUsCount: number;
  /** Of it: current debt (from the start, signed), prior years, not signed by the buyer. */
  oweUsCurrent: number;
  oweUsCurrentCount: number;
  oweUsPrior: number;
  oweUsUnsigned: number;
  /** Part of oweUsUnsigned on invoices that look like duplicates. */
  oweUsDuplicate: number;
  /** «Просрочено»: current part past the payment term. */
  overdue: number;
  overdueCount: number;
  /** «Мы должны клиентам»: advances / overpayments / payments without an invoice. */
  weOwe: number;
  weOweCount: number;
}

export interface SupplierSummary {
  /** «Мы должны поставщикам». */
  weOwe: number;
  weOweCount: number;
  /** «Мы заплатили вперёд». */
  overpaid: number;
  overpaidCount: number;
}

export function summarizeClients(rows: readonly SettlementRow[]): ClientSummary {
  const c = { oweUs: 0, oweUsCount: 0, overdue: 0, overdueCount: 0, weOwe: 0, weOweCount: 0 };
  const split = { current: 0, currentCount: 0, prior: 0, unsigned: 0, duplicate: 0 };
  for (const r of rows) {
    if (sideOf(r) !== "clients") continue;
    if (r.balance > ZERO) {
      c.oweUs += cents(r.balance);
      c.oweUsCount += 1;
      const current = mainAmount(r);
      const x = debtExtras(r);
      split.current += cents(current);
      if (current > ZERO) split.currentCount += 1;
      split.prior += cents(x.prior);
      split.unsigned += cents(x.unsigned);
      split.duplicate += cents(x.duplicate);
    } else if (r.balance < -ZERO) {
      c.weOwe -= cents(r.balance);
      c.weOweCount += 1;
    }
    if (r.overdue > ZERO) {
      c.overdue += cents(r.overdue);
      c.overdueCount += 1;
    }
  }
  return {
    ...c,
    oweUs: mdl(c.oweUs),
    oweUsCurrent: mdl(split.current),
    oweUsCurrentCount: split.currentCount,
    oweUsPrior: mdl(split.prior),
    oweUsUnsigned: mdl(split.unsigned),
    oweUsDuplicate: mdl(split.duplicate),
    overdue: mdl(c.overdue),
    weOwe: mdl(c.weOwe),
  };
}

export function summarizeSuppliers(rows: readonly SettlementRow[]): SupplierSummary {
  const s = { weOwe: 0, weOweCount: 0, overpaid: 0, overpaidCount: 0 };
  for (const r of rows) {
    if (sideOf(r) !== "suppliers") continue;
    if (r.balance < -ZERO) {
      s.weOwe -= cents(r.balance);
      s.weOweCount += 1;
    } else if (r.balance > ZERO) {
      s.overpaid += cents(r.balance);
      s.overpaidCount += 1;
    }
  }
  return { ...s, weOwe: mdl(s.weOwe), overpaid: mdl(s.overpaid) };
}

// ─── «Деньги без фактуры» ────────────────────────────────────────────────────

/** Decisions on a payment without an invoice (stored as a check dismissal, see `moneyDecisionKey`). */
export type MoneyDecision = "advance" | "refund";
export const MONEY_DECISIONS: readonly MoneyDecision[] = ["advance", "refund"];

export function isMoneyDecision(v: unknown): v is MoneyDecision {
  return v === "advance" || v === "refund";
}

export const MONEY_DECISION_PREFIX = "money_no_invoice:";

/** Key of the `settlement_check_dismissals` row that records the decision for a payment. */
export function moneyDecisionKey(txId: string): string {
  return `${MONEY_DECISION_PREFIX}${txId}`;
}

export interface MoneyDecisionInfo {
  decision: MoneyDecision;
  by: string | null;
  at: string;
}

/** `settlement_check_dismissals` rows → decisions by payment id (other keys ignored). */
export function moneyDecisionsFrom(
  rows: ReadonlyArray<{ signalKey: string; note: string | null; dismissedByName: string | null; createdAt: Date }>,
): Map<string, MoneyDecisionInfo> {
  const out = new Map<string, MoneyDecisionInfo>();
  for (const r of rows) {
    if (!r.signalKey.startsWith(MONEY_DECISION_PREFIX)) continue;
    const decision = isMoneyDecision(r.note) ? r.note : null;
    if (!decision) continue;
    out.set(r.signalKey.slice(MONEY_DECISION_PREFIX.length), {
      decision,
      by: r.dismissedByName,
      at: r.createdAt.toISOString(),
    });
  }
  return out;
}

/** Bank statuses that never count as «money without an invoice». */
const SETTLED_STATUSES = new Set(["IGNORED", "HISTORICAL", "ACT_SETTLED"]);

export interface MoneyCredit {
  id: string;
  amount: number;
  bookingDate: Date;
  counterpartyIdno: string | null;
  counterpartyName: string | null;
  purpose: string | null;
  matchStatus: string;
  /** Linked to sales invoices. */
  allocated: number;
}

export interface MoneyItem {
  txId: string;
  idno: string;
  name: string;
  /** ISO booking date. */
  date: string;
  /** Whole payment. */
  amount: number;
  /** The part of it no invoice covers (≤ amount). */
  withoutInvoice: number;
  purpose: string | null;
  /** The party's balance (negative: we hold their money). */
  balance: number;
  decision: MoneyDecisionInfo | null;
}

/**
 * Payments with no invoice behind them. Per client whose balance is negative
 * (we hold their money), the unlinked parts of their payments — newest first
 * (older payments cover older invoices) — up to that balance. So the parts
 * always add up to the party's credit and never overstate it.
 */
export function moneyWithoutInvoice(input: {
  rows: readonly SettlementRow[];
  credits: readonly MoneyCredit[];
  cutover?: Cutover | null;
  decisions?: ReadonlyMap<string, MoneyDecisionInfo>;
}): MoneyItem[] {
  const byPayer = new Map<string, MoneyCredit[]>();
  for (const c of input.credits) {
    if (!c.counterpartyIdno || SETTLED_STATUSES.has(c.matchStatus)) continue;
    if (cents(c.amount) - cents(c.allocated) <= 0) continue;
    if (!isLive(input.cutover ?? null, c.counterpartyIdno, c.bookingDate)) continue;
    const list = byPayer.get(c.counterpartyIdno) ?? [];
    list.push(c);
    byPayer.set(c.counterpartyIdno, list);
  }
  const out: MoneyItem[] = [];
  for (const row of input.rows) {
    if (sideOf(row) !== "clients" || row.balance >= -ZERO) continue;
    const list = byPayer.get(row.idno);
    if (!list) continue;
    let left = -cents(row.balance);
    const sorted = [...list].sort((a, b) => b.bookingDate.getTime() - a.bookingDate.getTime() || a.id.localeCompare(b.id));
    for (const c of sorted) {
      if (left <= 0) break;
      const part = Math.min(cents(c.amount) - cents(c.allocated), left);
      left -= part;
      out.push({
        txId: c.id,
        idno: row.idno,
        name: row.name !== "—" ? row.name : c.counterpartyName?.trim() || row.idno,
        date: c.bookingDate.toISOString(),
        amount: c.amount,
        withoutInvoice: mdl(part),
        purpose: c.purpose,
        balance: row.balance,
        decision: input.decisions?.get(c.id) ?? null,
      });
    }
  }
  out.sort((a, b) => b.withoutInvoice - a.withoutInvoice || b.date.localeCompare(a.date));
  return out;
}

export function openMoneyItems(items: readonly MoneyItem[]): MoneyItem[] {
  return items.filter((i) => !i.decision);
}

export function sumWithoutInvoice(items: readonly MoneyItem[]): number {
  return mdl(items.reduce((t, i) => t + cents(i.withoutInvoice), 0));
}

// ─── «Сегодня» ──────────────────────────────────────────────────────────────

/** Items shown per block (the «Все» link leads to the rest). */
export const TODAY_ITEMS = 5;

export interface TodayOverdueItem {
  idno: string;
  name: string;
  overdue: number;
  balance: number;
  /** Days of the oldest unpaid invoice. */
  days: number | null;
  /** Newest reminder, null = never reminded. */
  lastReminder: LastReminder | null;
}

export interface TodayCheckGroup {
  type: CheckType;
  count: number;
  amount: number;
}

export interface TodaySupplierItem {
  idno: string;
  name: string;
  amount: number;
  ageDays: number | null;
  invoices: number;
}

export interface TodayResponse {
  generatedAt: string;
  paymentTermDays: number;
  header: {
    /** «Нам должны»: the whole sum (current + prior + unsigned). */
    theyOwe: number;
    /** Current debt from «Дата начала учёта», signed by the buyer (the big number). */
    theyOweCurrent: number;
    /** «+ прошлые годы». */
    theyOwePrior: number;
    /** «+ не подписаны клиентом». */
    theyOweUnsigned: number;
    /** Part of theyOweUnsigned that looks like duplicates. */
    theyOweDuplicate: number;
    /** «Мы должны поставщикам». */
    weOweSuppliers: number;
    /** «Деньги без фактуры» (undecided). */
    moneyWithoutInvoice: number;
  };
  /** `old`: waiting payments before «Дата начала учёта» (not in `count`, shown collapsed). */
  queue: { count: number; suggested: number; unmatched: number; old?: number };
  /** «Дата начала учёта», YYYY-MM-DD (the queue is split by it). */
  settlementsStart?: string;
  money: { count: number; total: number; items: MoneyItem[] };
  /**
   * Overdue debts, companies on pause left out. `items`: the first of those to
   * remind (never reminded / interval passed); `recent`: reminded within the interval.
   */
  overdue: {
    count: number;
    total: number;
    items: TodayOverdueItem[];
    /** Companies to remind (items is the first TODAY_ITEMS of them). */
    dueCount: number;
    recent: TodayOverdueItem[];
    pausedCount: number;
    intervalDays: number;
  };
  /** null when the checks could not be built. */
  /**
   * `supplierUnpaid`: open «Не оплачено поставщику» left out (they are «Поставщикам к
   * оплате»); count + supplierUnpaid = the open problems on «Проверки».
   */
  checks: { count: number; groups: TodayCheckGroup[]; supplierUnpaid?: number } | null;
  suppliersToPay: { count: number; total: number; items: TodaySupplierItem[] } | null;
  /** «Срок оплаты поставщикам» behind «Поставщикам к оплате». */
  supplierTermDays?: number;
  /** Open purchase invoices; with the stage 3 review: their suppliers and those without a rule. */
  purchasesToReview: { count: number; suppliers?: number; withoutRule?: number };
  /** «Оплаты поставщикам на подтверждение» (payments with suggested invoice links); null = not built. */
  supplierPayments?: { count: number } | null;
  /** Stage 4: maib payment orders waiting for the owner's signature. */
  supplierOrdersWaiting?: { count: number; total: number } | null;
  questions: { open: number; answered: number };
}

/** Kinds shown in «Проверить ошибки» («Поставщикам к оплате» is its own block). */
export function isTodayCheck(s: CheckSignal): boolean {
  return !s.dismissal && s.type !== "supplier_unpaid";
}

export function groupChecksByType(signals: readonly CheckSignal[]): TodayCheckGroup[] {
  const by = new Map<CheckType, { count: number; amount: number }>();
  for (const s of signals) {
    if (!isTodayCheck(s)) continue;
    const g = by.get(s.type) ?? { count: 0, amount: 0 };
    g.count += 1;
    g.amount += cents(Math.abs(s.amount));
    by.set(s.type, g);
  }
  return [...by]
    .map(([type, g]) => ({ type, count: g.count, amount: mdl(g.amount) }))
    .sort((a, b) => b.count - a.count || b.amount - a.amount);
}

export function buildToday(input: {
  now: Date;
  paymentTermDays: number;
  rows: readonly SettlementRow[];
  summary: Pick<SettlementSummary, "theyOwe" | "weOwe"> &
    Partial<Pick<SettlementSummary, "theyOweCurrent" | "theyOwePrior" | "theyOweUnsigned" | "theyOweDuplicate">>;
  /** null: checks not built. */
  signals: readonly CheckSignal[] | null;
  money: readonly MoneyItem[];
  queue: { suggested: number; unmatched: number; old?: number };
  settlementsStart?: string;
  purchasesToReview: number | { invoices: number; suppliers: number; withoutRule: number };
  questions: { open: number; answered: number };
  /**
   * Stage 3: suppliers with invoices past «Срок оплаты поставщикам» (replaces the
   * «Не оплачено поставщику» signals in «Поставщикам к оплате» when given).
   */
  suppliersDue?: ReadonlyArray<{ idno: string; name: string; dueAmount: number; oldestDays: number | null; dueCount: number }> | null;
  supplierTermDays?: number;
  supplierPayments?: number | null;
  supplierOrdersWaiting?: { count: number; total: number } | null;
  /** Reminder state; omitted = nobody reminded, nobody paused, interval 7. */
  reminders?: { last: ReadonlyMap<string, LastReminder>; paused: ReadonlySet<string>; intervalDays: number };
}): TodayResponse {
  const money = openMoneyItems(input.money);
  const moneyTotal = sumWithoutInvoice(money);

  const allOverdue = input.rows
    .filter((r) => sideOf(r) === "clients" && r.overdue > ZERO)
    .sort((a, b) => b.overdue - a.overdue || a.name.localeCompare(b.name));
  const rem = input.reminders ?? { last: new Map<string, LastReminder>(), paused: new Set<string>(), intervalDays: 7 };
  const split = splitByReminder(allOverdue, { ...rem, now: input.now });
  const overdueRows = [...split.due, ...split.recent];
  const overdueItem = (r: SettlementRow): TodayOverdueItem => ({
    idno: r.idno,
    name: r.name,
    overdue: r.overdue,
    balance: r.balance,
    days: r.debtDays,
    lastReminder: rem.last.get(r.idno) ?? null,
  });

  const unpaid = input.signals
    ? input.signals
        .filter((s) => s.type === "supplier_unpaid" && !s.dismissal)
        .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    : null;
  const checkSignals = input.signals ? input.signals.filter(isTodayCheck) : null;

  return {
    generatedAt: input.now.toISOString(),
    paymentTermDays: input.paymentTermDays,
    header: {
      theyOwe: input.summary.theyOwe,
      theyOweCurrent: input.summary.theyOweCurrent ?? input.summary.theyOwe,
      theyOwePrior: input.summary.theyOwePrior ?? 0,
      theyOweUnsigned: input.summary.theyOweUnsigned ?? 0,
      theyOweDuplicate: input.summary.theyOweDuplicate ?? 0,
      weOweSuppliers: input.summary.weOwe,
      moneyWithoutInvoice: moneyTotal,
    },
    queue: {
      count: input.queue.suggested + input.queue.unmatched,
      suggested: input.queue.suggested,
      unmatched: input.queue.unmatched,
      ...(input.queue.old ? { old: input.queue.old } : {}),
    },
    ...(input.settlementsStart ? { settlementsStart: input.settlementsStart } : {}),
    money: { count: money.length, total: moneyTotal, items: money.slice(0, TODAY_ITEMS) },
    overdue: {
      count: overdueRows.length,
      total: mdl(overdueRows.reduce((t, r) => t + cents(r.overdue), 0)),
      items: split.due.slice(0, TODAY_ITEMS).map(overdueItem),
      dueCount: split.due.length,
      recent: split.recent.slice(0, 30).map(overdueItem),
      pausedCount: split.paused,
      intervalDays: rem.intervalDays,
    },
    checks: checkSignals
      ? { count: checkSignals.length, groups: groupChecksByType(checkSignals), supplierUnpaid: unpaid?.length ?? 0 }
      : null,
    suppliersToPay: input.suppliersDue
      ? {
          count: input.suppliersDue.length,
          total: mdl(input.suppliersDue.reduce((t, s) => t + cents(s.dueAmount), 0)),
          items: input.suppliersDue.slice(0, TODAY_ITEMS).map((s) => ({
            idno: s.idno,
            name: s.name,
            amount: s.dueAmount,
            ageDays: s.oldestDays,
            invoices: s.dueCount,
          })),
        }
      : unpaid
      ? {
          count: unpaid.length,
          total: mdl(unpaid.reduce((t, s) => t + cents(Math.abs(s.amount)), 0)),
          items: unpaid.slice(0, TODAY_ITEMS).map((s) => ({
            idno: s.idno ?? "",
            name: s.name ?? s.idno ?? "—",
            amount: Math.abs(s.amount),
            ageDays: s.ageDays ?? null,
            invoices: s.count ?? s.documents.length,
          })),
        }
      : null,
    ...(input.supplierTermDays !== undefined ? { supplierTermDays: input.supplierTermDays } : {}),
    purchasesToReview:
      typeof input.purchasesToReview === "number"
        ? { count: input.purchasesToReview }
        : {
            count: input.purchasesToReview.invoices,
            suppliers: input.purchasesToReview.suppliers,
            withoutRule: input.purchasesToReview.withoutRule,
          },
    ...(input.supplierPayments !== undefined
      ? { supplierPayments: input.supplierPayments === null ? null : { count: input.supplierPayments } }
      : {}),
    ...(input.supplierOrdersWaiting !== undefined ? { supplierOrdersWaiting: input.supplierOrdersWaiting } : {}),
    questions: input.questions,
  };
}
