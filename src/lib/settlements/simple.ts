/**
 * «Кто кому должен» + grouped «Проверить» + plain card statement: pure helpers
 * (no React, no Prisma). Sign convention as everywhere: + they owe us, − we owe them.
 */
import { SERVICE_CATEGORIES } from "./categories";
import { fifoDebtAge } from "./debtAge";
import type { CheckSignal, CheckType, LedgerEntry, LedgerEntryKind, SettlementRow } from "./types";

// ─── «Кто кому должен» ───────────────────────────────────────────────────────

export const WHO_BLOCKS = ["they_owe", "we_owe", "we_overpaid", "they_overpaid"] as const;
export type WhoBlockKey = (typeof WHO_BLOCKS)[number];

/** «По сумме» (largest first) or «По сроку» (oldest debt first). */
export type DebtSort = "amount" | "age";

export const DEBT_SORT_STORAGE_PREFIX = "settlements.debtSort.";

export function parseDebtSort(v: unknown): DebtSort {
  return v === "age" ? "age" : "amount";
}

/** Below a cent a balance is zero. */
const ZERO = 0.005;

/** A row belongs to «Кто кому должен»: a trading party with a non-zero balance in one of the four states. */
export function isWhoRow(row: SettlementRow): boolean {
  if (row.state === "service") return false;
  if (row.category && SERVICE_CATEGORIES.has(row.category)) return false;
  if (Math.abs(row.balance) < ZERO) return false;
  return (WHO_BLOCKS as readonly string[]).includes(row.state);
}

export function matchesWhoQuery(row: SettlementRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return row.name.toLowerCase().includes(q) || row.idno.includes(q);
}

/** Largest |balance| first, then name. */
export function compareByAmount(a: SettlementRow, b: SettlementRow): number {
  const d = Math.abs(b.balance) - Math.abs(a.balance);
  return Math.abs(d) >= ZERO ? d : a.name.localeCompare(b.name);
}

/** Oldest debt first; rows without a date go last (by amount). */
export function compareByAge(a: SettlementRow, b: SettlementRow): number {
  if (a.debtDays === null || b.debtDays === null) {
    if (a.debtDays !== b.debtDays) return a.debtDays === null ? 1 : -1;
  } else if (a.debtDays !== b.debtDays) {
    return b.debtDays - a.debtDays;
  }
  return compareByAmount(a, b);
}

export function sortWhoRows(rows: readonly SettlementRow[], sort: DebtSort): SettlementRow[] {
  return [...rows].sort(sort === "age" ? compareByAge : compareByAmount);
}

export interface WhoBlock {
  key: WhoBlockKey;
  /** Sorted by amount (callers re-sort the debt blocks by the toggle). */
  rows: SettlementRow[];
  /** Positive MDL. */
  total: number;
  count: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The four blocks after exclusions + search; totals follow the search. */
export function buildWhoBlocks(rows: readonly SettlementRow[], query = ""): Record<WhoBlockKey, WhoBlock> {
  const out = Object.fromEntries(
    WHO_BLOCKS.map((key) => [key, { key, rows: [] as SettlementRow[], total: 0, count: 0 }]),
  ) as Record<WhoBlockKey, WhoBlock>;
  for (const row of rows) {
    if (!isWhoRow(row) || !matchesWhoQuery(row, query)) continue;
    const b = out[row.state as WhoBlockKey];
    b.rows.push(row);
    b.total += Math.abs(row.balance);
  }
  for (const b of Object.values(out)) {
    b.rows.sort(compareByAmount);
    b.total = round2(b.total);
    b.count = b.rows.length;
  }
  return out;
}

/** Pieces of the one-line explanation of a balance; zero amounts are left out. */
export type WhoPartKind =
  /** Carried over from 1C: + they owed us, − we owed them. */
  | "opening"
  | "we_invoiced"
  | "they_paid"
  | "they_invoiced"
  /** Bank + card + B/f (cash marks left out: see `we_paid_cash`). */
  | "we_paid"
  /** Their invoices marked «Оплачено наличными». */
  | "we_paid_cash";

export interface WhoPart {
  kind: WhoPartKind;
  /** Positive except `opening` (signed). */
  amount: number;
}

/**
 * Client blocks (they_owe / they_overpaid) start with our invoices, supplier
 * blocks with theirs; the other side follows only for mutual parties.
 */
export function whoParts(row: SettlementRow): WhoPart[] {
  const client = row.state === "they_owe" || row.state === "they_overpaid";
  const sales: WhoPart[] = [
    { kind: "we_invoiced", amount: row.salesInvoiced },
    { kind: "they_paid", amount: row.receivedFromThem },
  ];
  const cash = row.paidByCash ?? 0;
  const purchases: WhoPart[] = [
    { kind: "they_invoiced", amount: row.purchasesInvoiced },
    { kind: "we_paid", amount: round2(row.paidToThem - cash) },
    { kind: "we_paid_cash", amount: cash },
  ];
  // Overpaid: the payment is the point, so it goes first.
  if (row.state === "we_overpaid") purchases.push(purchases.shift()!);
  if (row.state === "they_overpaid") sales.reverse();
  const opening: WhoPart[] = [{ kind: "opening", amount: row.openingBalance }];
  return [...opening, ...(client ? [...sales, ...purchases] : [...purchases, ...sales])].filter(
    (p) => Math.abs(p.amount) >= ZERO,
  );
}

// ─── «Проверить» grouped by firm ─────────────────────────────────────────────

export interface FirmCheckGroup {
  /** null = signals without a counterparty (company card purchases). */
  idno: string | null;
  name: string | null;
  signals: CheckSignal[];
  /** Sum of |amount| of the signals: what sorts the list. */
  atStake: number;
  types: CheckType[];
}

/** One card per firm, biggest money first; firms already asked about go to `withAccountant`. */
export function groupChecksByFirm(
  signals: readonly CheckSignal[],
  questionIdnos: ReadonlySet<string>,
): { active: FirmCheckGroup[]; withAccountant: FirmCheckGroup[] } {
  const byKey = new Map<string, FirmCheckGroup>();
  for (const s of signals) {
    const key = s.idno ?? "";
    let g = byKey.get(key);
    if (!g) {
      g = { idno: s.idno, name: s.name, signals: [], atStake: 0, types: [] };
      byKey.set(key, g);
    }
    if (!g.name && s.name) g.name = s.name;
    g.signals.push(s);
    g.atStake += Math.abs(s.amount);
    if (!g.types.includes(s.type)) g.types.push(s.type);
  }
  const all = [...byKey.values()].map((g) => ({
    ...g,
    atStake: round2(g.atStake),
    signals: [...g.signals].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)),
  }));
  all.sort((a, b) => b.atStake - a.atStake || (a.name ?? a.idno ?? "").localeCompare(b.name ?? b.idno ?? ""));
  const active: FirmCheckGroup[] = [];
  const withAccountant: FirmCheckGroup[] = [];
  for (const g of all) (g.idno && questionIdnos.has(g.idno) ? withAccountant : active).push(g);
  return { active, withAccountant };
}

/** IDNOs with an open / answered (not yet closed) accountant question. */
export function openQuestionIdnos(
  questions: ReadonlyArray<{ counterpartyIdno: string | null; status: string }>,
): Set<string> {
  const out = new Set<string>();
  for (const q of questions) {
    if (q.counterpartyIdno && (q.status === "open" || q.status === "answered")) out.add(q.counterpartyIdno);
  }
  return out;
}

// ─── Counterparty card: verdict + plain statement ────────────────────────────

export interface LedgerVerdict {
  /** they_owe = they owe us; we_owe = we owe them. */
  side: "they_owe" | "we_owe" | "settled";
  /** Positive MDL. */
  amount: number;
  /** ISO date of the oldest document not covered (FIFO); null when unknown. */
  since: string | null;
}

/**
 * Who owes whom by the ledger and since when: the oldest entry still not
 * covered, FIFO over the entries that raised that side (same rule as «Дней долга»).
 * Pass the full ledger (no period) for a meaningful date.
 */
export function ledgerVerdict(
  entries: readonly LedgerEntry[],
  balance: number,
  opening?: { amount: number; asOfDate: string | null } | null,
): LedgerVerdict {
  if (Math.abs(balance) < ZERO) return { side: "settled", amount: 0, since: null };
  const s = balance > 0 ? 1 : -1;
  const items: Array<{ date: Date; amount: number; opening?: boolean }> = [];
  if (opening && opening.asOfDate && opening.amount * s > 0) {
    items.push({ date: new Date(`${opening.asOfDate}T12:00:00Z`), amount: Math.round(Math.abs(opening.amount) * 100), opening: true });
  }
  for (const e of entries) {
    if (!e.date || e.kind === "opening_balance" || e.amount * s <= 0) continue;
    items.push({ date: new Date(e.date), amount: Math.round(Math.abs(e.amount) * 100) });
  }
  const age = fifoDebtAge(items, Math.round(Math.abs(balance) * 100));
  return {
    side: s > 0 ? "they_owe" : "we_owe",
    amount: round2(Math.abs(balance)),
    since: age ? age.since.toISOString() : null,
  };
}

/**
 * The card's state from all-time totals, same rule as the list (`stateOf` in
 * balance.ts): which side pushes the balance — an open debt or an overpayment.
 */
export function ledgerState(
  totals: { salesInvoiced: number; received: number; purchasesInvoiced: number; paid: number },
  opening: number,
  balance: number,
  /** Automatic opening per side (+ they owe us): a carried advance stays on its own side. */
  split?: { sales: number; purchases: number } | null,
): WhoBlockKey | "settled" {
  if (Math.abs(balance) < ZERO) return "settled";
  const carrySales = split ? split.sales : Math.max(opening, 0);
  const carryPurchases = split ? -split.purchases : Math.max(-opening, 0);
  const openSales = totals.salesInvoiced - totals.received + carrySales;
  const openPurchases = totals.purchasesInvoiced - totals.paid + carryPurchases;
  if (balance > 0) return Math.max(openSales, 0) >= Math.max(-openPurchases, 0) ? "they_owe" : "we_overpaid";
  return Math.max(openPurchases, 0) >= Math.max(-openSales, 0) ? "we_owe" : "they_overpaid";
}

export const INVOICE_KINDS: ReadonlySet<LedgerEntryKind> = new Set(["sale_invoice", "historical_invoice", "purchase_invoice"]);

/** Which plain column an entry goes to and on whose side. */
/**
 * A storno / correction invoice: one that LOWERS the debt on its own side — a
 * negative sales invoice (e-Factura «stornare», e.g. CRAFTI EBH000298659 −582) or a
 * positive supplier invoice. The balance already treats it right (signed amount);
 * screens and the act must name it «Сторно / корректировка» with a minus, never
 * «Наша фактура 582 — мы выставили».
 */
export function isStornoEntry(e: Pick<LedgerEntry, "kind" | "amount">): boolean {
  if (e.kind === "sale_invoice" || e.kind === "historical_invoice") return e.amount < -ZERO;
  if (e.kind === "purchase_invoice") return e.amount > ZERO;
  return false;
}

/** Ledger kind text with storno named as such. */
export function ledgerKindText(
  e: Pick<LedgerEntry, "kind" | "amount">,
  L: { ledgerKinds: Record<LedgerEntryKind, string>; stornoKind: string },
): string {
  return isStornoEntry(e) ? L.stornoKind : L.ledgerKinds[e.kind];
}

/**
 * Amount as shown in the «Фактура» column: unsigned for a normal invoice, with a
 * minus for a storno (it reduces the invoiced total).
 */
export function invoiceColumnAmount(e: Pick<LedgerEntry, "kind" | "amount">): number {
  return isStornoEntry(e) ? -Math.abs(e.amount) : Math.abs(e.amount);
}

export function entryColumn(e: Pick<LedgerEntry, "kind" | "amount">): {
  column: "invoice" | "payment" | "opening";
  /** invoice: ours / theirs; payment: from them / from us. */
  side: "ours" | "theirs";
} {
  if (e.kind === "opening_balance") return { column: "opening", side: e.amount >= 0 ? "ours" : "theirs" };
  if (INVOICE_KINDS.has(e.kind)) {
    return { column: "invoice", side: e.kind === "purchase_invoice" ? "theirs" : "ours" };
  }
  // Money: incoming lowers their debt (−), ours raises it (+). A refund to a client is ours.
  return { column: "payment", side: e.amount < 0 ? "theirs" : "ours" };
}

export interface StatementCsvLabels {
  header: [string, string, string, string, string, string, string, string];
  kinds: Record<LedgerEntryKind, string>;
  /** Kind text for a storno / correction invoice. */
  storno?: string;
  openingRow: string;
}

const num = (n: number) => (Math.abs(n) < ZERO ? "" : n.toFixed(2));
const ymd = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

/**
 * «Акт сверки» rows for CSV: Дата | Документ | Вид | Мы выставили | Нам выставили |
 * Оплата от них | Оплата от нас | Остаток. Amounts unsigned except the balance.
 */
export function statementCsvRows(
  data: { entries: readonly LedgerEntry[]; opening: number; openingDate: string | null },
  L: StatementCsvLabels,
): string[][] {
  const rows: string[][] = [L.header];
  if (Math.abs(data.opening) >= ZERO) {
    rows.push([data.openingDate ?? "", L.openingRow, "", "", "", "", "", data.opening.toFixed(2)]);
  }
  for (const e of data.entries) {
    const { column, side } = entryColumn(e);
    const a = Math.abs(e.amount);
    const cells = ["", "", "", ""];
    // A storno stays in its invoice column, with a minus.
    if (column === "invoice") cells[side === "ours" ? 0 : 1] = num(invoiceColumnAmount(e));
    else if (column === "payment") cells[side === "theirs" ? 2 : 3] = num(a);
    const kind = L.storno && isStornoEntry(e) ? L.storno : L.kinds[e.kind];
    rows.push([ymd(e.date), e.document, kind, ...cells, e.balance.toFixed(2)]);
  }
  return rows;
}

/** `;`-separated CSV (Excel in RU/RO locales), quoted where needed, with a BOM. */
export function toCsv(rows: readonly string[][]): string {
  const cell = (v: string) => (/[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return `﻿${rows.map((r) => r.map(cell).join(";")).join("\r\n")}\r\n`;
}
