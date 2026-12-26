/**
 * «Итоги» (bookkeeping stage 5): profit by month, money by bank, top clients.
 * Truth for companies = e-Factura + bank, not orders. Pure: the loader
 * (`resultsLoad.ts`) brings the rows, this file sums them in cents.
 *
 *   Доходы  = продажи по e-Factura без НДС (total − VAT, by issue date)
 *           + розница по банку ÷ 1.2 (maib card / P2B, EVS cash on delivery)
 *   Расходы = закупки без НДС (purchase invoices, by issue date, by category)
 *           + bank outflows with no e-Factura behind them (COST_KINDS)
 *   Прибыль = Доходы − Расходы
 */
import { dayKeyOf, isDayKey } from "@/lib/shop/report/period";
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/lib/purchasing/expenseCategories";
import {
  BANK_IN_KINDS,
  BANK_OUT_KINDS,
  COST_KINDS,
  OWN_KINDS,
  RETAIL_VAT_DIVISOR,
  type BankInKind,
  type BankKind,
  type BankOutKind,
  type CostKind,
} from "./bankKinds";

export type PurchaseCategoryKey = ExpenseCategory | "none";
export const PURCHASE_CATEGORY_KEYS: readonly PurchaseCategoryKey[] = [...EXPENSE_CATEGORIES, "none"];

/** Longest allowed period (a custom range is cut to this many months from its start). */
export const MAX_RESULT_MONTHS = 60;

// ─── Period ─────────────────────────────────────────────────────────────────

export interface ResultsPeriod {
  from: string;
  to: string;
}

/** `?from&to` (YYYY-MM-DD, inclusive) → a valid period; default = the current Chișinău year. */
export function parseResultsPeriod(from: unknown, to: unknown, now: Date = new Date()): ResultsPeriod {
  const year = dayKeyOf(now).slice(0, 4);
  let f = isDayKey(from) ? from : `${year}-01-01`;
  let t = isDayKey(to) ? to : isDayKey(from) ? `${from.slice(0, 4)}-12-31` : `${year}-12-31`;
  if (f > t) [f, t] = [t, f];
  const months = monthsBetween(f, t);
  if (months.length > MAX_RESULT_MONTHS) {
    const last = months[MAX_RESULT_MONTHS - 1]!;
    t = lastDayOfMonth(last);
  }
  return { from: f, to: t };
}

export function lastDayOfMonth(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(d).padStart(2, "0")}`;
}

/** `YYYY-MM` keys from the month of `from` to the month of `to`, inclusive. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number) as [number, number];
  const end = to.slice(0, 7);
  for (let i = 0; i < 1000; i++) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    if (key > end) break;
    out.push(key);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** Days between two `YYYY-MM-DD` keys (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

// ─── Inputs ─────────────────────────────────────────────────────────────────

export interface ResultsSale {
  id: string;
  buyerIdno: string | null;
  buyerName: string | null;
  /** With VAT. */
  total: number;
  vat: number;
  /** Chișinău issue day. */
  day: string;
  /** Paid on the spot by fiscal receipt (B/f), Chișinău day. */
  receiptDay: string | null;
}

export interface ResultsAllocation {
  invoiceId: string;
  /** Linked amount + the bank fee written off with it. */
  amount: number;
  /** Bank booking day of the payment. */
  day: string;
}

export interface ResultsPurchase {
  id: string;
  exVat: number;
  day: string;
  /** Effective category (own, else «materials» when posted to stock), null = not decided. */
  category: ExpenseCategory | null;
}

export interface ResultsBankRow {
  day: string;
  amount: number;
  kind: BankKind;
}

export interface ResultsBalance {
  name: string;
  /** Settlements balance, + they owe us. */
  balance: number;
  /** Which debt list the firm is in (`debtBook.sideOf`): a supplier-side minus is OUR debt, not a client advance. */
  side?: "clients" | "suppliers" | null;
}

export interface ResultsInput {
  period: ResultsPeriod;
  sales: readonly ResultsSale[];
  allocations: readonly ResultsAllocation[];
  purchases: readonly ResultsPurchase[];
  /** MDL rows of the period, already classified. */
  bank: readonly ResultsBankRow[];
  balances: ReadonlyMap<string, ResultsBalance>;
  paymentTermDays: number;
  /** «Дата начала учёта» (settlements start). */
  settlementsStart: string;
}

// ─── Output ─────────────────────────────────────────────────────────────────

export interface ProfitRow {
  /** `YYYY-MM`; null on the total row. */
  month: string | null;
  salesExVat: number;
  retailCardExVat: number;
  retailCodExVat: number;
  revenue: number;
  purchasesExVat: number;
  purchasesByCategory: Record<PurchaseCategoryKey, number>;
  bankCosts: Record<CostKind, number>;
  costs: number;
  profit: number;
}

export interface MoneyRow {
  month: string | null;
  in: Record<BankInKind, number>;
  out: Record<BankOutKind, number>;
  /** Without own transfers. */
  inTotal: number;
  outTotal: number;
  net: number;
}

export interface ClientResultRow {
  idno: string;
  name: string;
  /** Issued in the period, with VAT. */
  invoiced: number;
  /** Paid on those invoices (bank allocations at any time + B/f receipts). */
  paid: number;
  /**
   * Settlements balance now (+ they owe); null when the firm has no row. The firm's
   * WHOLE balance: sales and purchases both ways plus the opening balance.
   */
  owedNow: number | null;
  /**
   * Which list the firm is in («Клиенты» / «Поставщики», like /debts): on the supplier
   * side a minus means «мы должны им», never a client overpayment.
   */
  owedSide: "clients" | "suppliers" | null;
  /** Amount-weighted days from issue to payment; null without payments. */
  avgDays: number | null;
  invoices: number;
  /** Share of all invoiced in the period, %. */
  share: number;
  /** avgDays > payment term. */
  slow: boolean;
}

export interface PurchaseCategoryTotal {
  category: PurchaseCategoryKey;
  amount: number;
  count: number;
}

export interface ResultsResponse {
  period: ResultsPeriod & { months: string[] };
  settlementsStart: string;
  /** The period starts before the settlements start: bank / purchases history may be incomplete. */
  beforeStart: boolean;
  paymentTermDays: number;
  profit: {
    months: ProfitRow[];
    total: ProfitRow;
    categories: PurchaseCategoryTotal[];
    purchasesCount: number;
    uncategorizedCount: number;
  };
  money: { months: MoneyRow[]; total: MoneyRow };
  clients: {
    rows: ClientResultRow[];
    invoicedTotal: number;
    /** Invoices without a buyer IDNO (left out of the list). */
    withoutIdno: { count: number; amount: number };
  };
  /** Filled by the loader. */
  now: {
    clientsOweUs: number;
    /** Of clientsOweUs: current period (signed), prior years, not signed by the buyer — as on «Сегодня». */
    clientsOweUsCurrent?: number;
    clientsOweUsPrior?: number;
    clientsOweUsUnsigned?: number;
    clientsOverdue: number;
    clientsAdvance: number;
    suppliersWeOwe: number;
    suppliersPrepaid: number;
  };
  /** Bank rows in another currency (not summed). */
  foreignCurrency: { count: number };
  generatedAt: string;
}

// ─── Build ──────────────────────────────────────────────────────────────────

const c = (n: number): number => Math.round(n * 100);
const m = (cents: number): number => cents / 100;

function zero<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
}

interface ProfitAcc {
  sales: number;
  card: number;
  cod: number;
  purchases: Record<PurchaseCategoryKey, number>;
  costs: Record<CostKind, number>;
}

const newProfitAcc = (): ProfitAcc => ({
  sales: 0,
  card: 0,
  cod: 0,
  purchases: zero(PURCHASE_CATEGORY_KEYS),
  costs: zero(COST_KINDS),
});

/** Retail with VAT → without (cents). */
const exVat = (cents: number): number => Math.round(cents / RETAIL_VAT_DIVISOR);

/** `retailExVat`: the acc already holds retail without VAT (the total row sums the months). */
function profitRow(month: string | null, a: ProfitAcc, retailExVat = false): ProfitRow {
  const card = retailExVat ? a.card : exVat(a.card);
  const cod = retailExVat ? a.cod : exVat(a.cod);
  const revenue = a.sales + card + cod;
  const purchases = PURCHASE_CATEGORY_KEYS.reduce((t, k) => t + a.purchases[k], 0);
  const bank = COST_KINDS.reduce((t, k) => t + a.costs[k], 0);
  const costs = purchases + bank;
  return {
    month,
    salesExVat: m(a.sales),
    retailCardExVat: m(card),
    retailCodExVat: m(cod),
    revenue: m(revenue),
    purchasesExVat: m(purchases),
    purchasesByCategory: Object.fromEntries(PURCHASE_CATEGORY_KEYS.map((k) => [k, m(a.purchases[k])])) as Record<
      PurchaseCategoryKey,
      number
    >,
    bankCosts: Object.fromEntries(COST_KINDS.map((k) => [k, m(a.costs[k])])) as Record<CostKind, number>,
    costs: m(costs),
    profit: m(revenue - costs),
  };
}

interface MoneyAcc {
  in: Record<BankInKind, number>;
  out: Record<BankOutKind, number>;
}

const newMoneyAcc = (): MoneyAcc => ({ in: zero(BANK_IN_KINDS), out: zero(BANK_OUT_KINDS) });

function moneyRow(month: string | null, a: MoneyAcc): MoneyRow {
  const inTotal = BANK_IN_KINDS.reduce((t, k) => t + (OWN_KINDS.has(k) ? 0 : a.in[k]), 0);
  const outTotal = BANK_OUT_KINDS.reduce((t, k) => t + (OWN_KINDS.has(k) ? 0 : a.out[k]), 0);
  return {
    month,
    in: Object.fromEntries(BANK_IN_KINDS.map((k) => [k, m(a.in[k])])) as Record<BankInKind, number>,
    out: Object.fromEntries(BANK_OUT_KINDS.map((k) => [k, m(a.out[k])])) as Record<BankOutKind, number>,
    inTotal: m(inTotal),
    outTotal: m(outTotal),
    net: m(inTotal - outTotal),
  };
}

const isIn = (k: BankKind): k is BankInKind => (BANK_IN_KINDS as readonly string[]).includes(k);

export function buildResults(input: ResultsInput, generatedAt: Date = new Date()): ResultsResponse {
  const { period } = input;
  const months = monthsBetween(period.from, period.to);
  const inPeriod = (day: string) => day >= period.from && day <= period.to;
  const profit = new Map(months.map((mo) => [mo, newProfitAcc()]));
  const money = new Map(months.map((mo) => [mo, newMoneyAcc()]));
  const profitOf = (day: string) => profit.get(day.slice(0, 7));
  const moneyOf = (day: string) => money.get(day.slice(0, 7));

  // Sales (e-Factura, without VAT).
  const sales = input.sales.filter((s) => inPeriod(s.day));
  for (const s of sales) {
    const acc = profitOf(s.day);
    if (acc) acc.sales += c(s.total) - c(s.vat);
  }

  // Purchases by category.
  let purchasesCount = 0;
  let uncategorizedCount = 0;
  const categoryCount = zero(PURCHASE_CATEGORY_KEYS);
  for (const p of input.purchases) {
    if (!inPeriod(p.day)) continue;
    const acc = profitOf(p.day);
    if (!acc) continue;
    const key: PurchaseCategoryKey = p.category ?? "none";
    acc.purchases[key] += c(p.exVat);
    categoryCount[key] += 1;
    purchasesCount += 1;
    if (!p.category) uncategorizedCount += 1;
  }

  // Bank: profit lines + the money table.
  for (const b of input.bank) {
    if (!inPeriod(b.day)) continue;
    const cents = c(b.amount);
    const mAcc = moneyOf(b.day);
    const pAcc = profitOf(b.day);
    if (!mAcc || !pAcc) continue;
    if (isIn(b.kind)) {
      mAcc.in[b.kind] += cents;
      if (b.kind === "in_retail_card") pAcc.card += cents;
      else if (b.kind === "in_cod") pAcc.cod += cents;
    } else {
      mAcc.out[b.kind] += cents;
      if ((COST_KINDS as readonly string[]).includes(b.kind)) pAcc.costs[b.kind as CostKind] += cents;
    }
  }

  const totalProfit = newProfitAcc();
  const totalMoney = newMoneyAcc();
  const profitRows: ProfitRow[] = [];
  const moneyRows: MoneyRow[] = [];
  for (const mo of months) {
    const p = profit.get(mo)!;
    const mm = money.get(mo)!;
    profitRows.push(profitRow(mo, p));
    moneyRows.push(moneyRow(mo, mm));
    totalProfit.sales += p.sales;
    totalProfit.card += exVat(p.card);
    totalProfit.cod += exVat(p.cod);
    for (const k of PURCHASE_CATEGORY_KEYS) totalProfit.purchases[k] += p.purchases[k];
    for (const k of COST_KINDS) totalProfit.costs[k] += p.costs[k];
    for (const k of BANK_IN_KINDS) totalMoney.in[k] += mm.in[k];
    for (const k of BANK_OUT_KINDS) totalMoney.out[k] += mm.out[k];
  }
  // The total row = the sum of the month rows (retail rounded per month).
  const total = profitRow(null, totalProfit, true);

  const categories: PurchaseCategoryTotal[] = PURCHASE_CATEGORY_KEYS.map((k) => ({
    category: k,
    amount: m(totalProfit.purchases[k]),
    count: categoryCount[k],
  }))
    .filter((r) => r.count > 0 || r.category === "none")
    .sort((a, b) => (a.category === "none" ? -1 : b.category === "none" ? 1 : b.amount - a.amount));

  return {
    period: { ...period, months },
    settlementsStart: input.settlementsStart,
    beforeStart: period.from < input.settlementsStart,
    paymentTermDays: input.paymentTermDays,
    profit: { months: profitRows, total, categories, purchasesCount, uncategorizedCount },
    money: { months: moneyRows, total: moneyRow(null, totalMoney) },
    clients: topClients(sales, input.allocations, input.balances, input.paymentTermDays),
    now: { clientsOweUs: 0, clientsOverdue: 0, clientsAdvance: 0, suppliersWeOwe: 0, suppliersPrepaid: 0 },
    foreignCurrency: { count: 0 },
    generatedAt: generatedAt.toISOString(),
  };
}

/** Top clients of the period by buyer IDNO (sorted by invoiced, largest first). */
export function topClients(
  sales: readonly ResultsSale[],
  allocations: readonly ResultsAllocation[],
  balances: ReadonlyMap<string, ResultsBalance>,
  paymentTermDays: number,
): ResultsResponse["clients"] {
  const allocByInvoice = new Map<string, ResultsAllocation[]>();
  for (const a of allocations) {
    const list = allocByInvoice.get(a.invoiceId) ?? [];
    list.push(a);
    allocByInvoice.set(a.invoiceId, list);
  }

  interface Acc {
    name: string | null;
    invoiced: number;
    paid: number;
    weighted: number;
    weight: number;
    invoices: number;
  }
  const byIdno = new Map<string, Acc>();
  let total = 0;
  let withoutCount = 0;
  let withoutAmount = 0;
  for (const s of sales) {
    const amount = c(s.total);
    total += amount;
    const idno = s.buyerIdno?.trim();
    if (!idno) {
      withoutCount += 1;
      withoutAmount += amount;
      continue;
    }
    let acc = byIdno.get(idno);
    if (!acc) {
      acc = { name: null, invoiced: 0, paid: 0, weighted: 0, weight: 0, invoices: 0 };
      byIdno.set(idno, acc);
    }
    if (!acc.name && s.buyerName?.trim()) acc.name = s.buyerName.trim();
    acc.invoiced += amount;
    acc.invoices += 1;
    let allocated = 0;
    for (const a of allocByInvoice.get(s.id) ?? []) {
      const cents = c(a.amount);
      if (cents <= 0) continue;
      allocated += cents;
      acc.paid += cents;
      acc.weighted += cents * Math.max(0, daysBetween(s.day, a.day));
      acc.weight += cents;
    }
    // Paid on the spot by fiscal receipt: what the bank links did not cover.
    if (s.receiptDay && amount > allocated) {
      const rest = amount - allocated;
      acc.paid += rest;
      acc.weighted += rest * Math.max(0, daysBetween(s.day, s.receiptDay));
      acc.weight += rest;
    }
  }

  const rows: ClientResultRow[] = [...byIdno.entries()].map(([idno, a]) => {
    const bal = balances.get(idno);
    const avgDays = a.weight > 0 ? Math.round(a.weighted / a.weight) : null;
    return {
      idno,
      name: bal?.name?.trim() || a.name || idno,
      invoiced: m(a.invoiced),
      paid: m(a.paid),
      owedNow: bal ? bal.balance : null,
      owedSide: bal?.side ?? null,
      avgDays,
      invoices: a.invoices,
      share: total > 0 ? Math.round((a.invoiced / total) * 1000) / 10 : 0,
      slow: avgDays !== null && avgDays > paymentTermDays,
    };
  });
  rows.sort((x, y) => y.invoiced - x.invoiced || x.name.localeCompare(y.name));
  return { rows, invoicedTotal: m(total), withoutIdno: { count: withoutCount, amount: m(withoutAmount) } };
}

// ─── Client-side sorting of the top list ───────────────────────────────────

export type ClientSortKey = "name" | "invoiced" | "paid" | "owedNow" | "avgDays" | "invoices" | "share";

export function sortClientRows(
  rows: readonly ClientResultRow[],
  key: ClientSortKey,
  dir: "asc" | "desc",
): ClientResultRow[] {
  const sign = dir === "asc" ? 1 : -1;
  const val = (r: ClientResultRow): number | string | null => (key === "name" ? r.name.toLowerCase() : r[key]);
  return [...rows].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    // Empty values («—») always last.
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    if (typeof x === "string" || typeof y === "string") return sign * String(x).localeCompare(String(y));
    return sign * (x - y) || a.name.localeCompare(b.name);
  });
}

export function matchesClientQuery(r: ClientResultRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return r.name.toLowerCase().includes(q) || r.idno.includes(q);
}
