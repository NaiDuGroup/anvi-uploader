/**
 * «Оплачено наличными»: supplier invoices paid in cash at the supplier's shop
 * (from our till, the owner's pocket or an employee's own money — then the
 * company owes that employee), marked by hand or confirmed from the Telegram bot. A mark pays the whole
 * invoice; the accountant later books it as a till expense or as founder's money.
 *
 * Pure (no Prisma): eligibility, summary and the accountant list / CSV.
 */

export const CASH_SOURCES = ["till", "owner", "staff", "unknown"] as const;
export type CashSource = (typeof CASH_SOURCES)[number];

export function isCashSource(v: unknown): v is CashSource {
  return typeof v === "string" && (CASH_SOURCES as readonly string[]).includes(v);
}

/** Unknown / legacy values read as «не известно». */
export function asCashSource(v: string | null | undefined): CashSource {
  return isCashSource(v) ? v : "unknown";
}

/** Why an invoice cannot be marked as paid in cash (null = it can). */
export type CashMarkBlock =
  | "not_found"
  /** Draft / rejected / cancelled e-Factura, or no supplier / total yet. */
  | "not_live"
  /** Credit note or zero total. */
  | "not_positive"
  /** Already settled by a fiscal receipt (B/f). */
  | "receipt"
  | "already_cash"
  /** A confirmed bank / card link pays it (partly): marking would count it twice. */
  | "has_allocations"
  /** In a maib payment order that is not cancelled / refused: it is being paid by bank. */
  | "in_payment_order";

export interface CashMarkCandidate {
  live: boolean;
  total: number | null;
  receiptSettledAt: Date | null;
  cashPaidAt: Date | null;
  /** Sum of confirmed, non-stale payment links on the invoice (MDL). */
  confirmedAllocated: number;
  /** In an active maib payment order. */
  inPaymentOrder?: boolean;
}

export function cashMarkBlock(inv: CashMarkCandidate | null | undefined): CashMarkBlock | null {
  if (!inv) return "not_found";
  if (!inv.live || inv.total == null) return "not_live";
  if (Math.round(inv.total * 100) <= 0) return "not_positive";
  if (inv.receiptSettledAt) return "receipt";
  if (inv.cashPaidAt) return "already_cash";
  if (Math.round(inv.confirmedAllocated * 100) > 0) return "has_allocations";
  if (inv.inPaymentOrder) return "in_payment_order";
  return null;
}

/** «YYYY-MM-DD» → noon UTC of that day (stays the same calendar day in Chișinău); else null. */
export function parseCashDay(raw: unknown): Date | null {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const d = new Date(`${raw}T12:00:00.000Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw ? null : d;
}

export interface CashSourceTotals {
  count: number;
  sum: number;
}

export interface CashPaidSummary {
  count: number;
  sum: number;
  bySource: Record<CashSource, CashSourceTotals>;
  /** Part of the above on invoices dated before «Дата начала учёта» (not in the balances). */
  beforeStart: CashSourceTotals;
}

export function emptyCashSummary(): CashPaidSummary {
  return {
    count: 0,
    sum: 0,
    bySource: {
      till: { count: 0, sum: 0 },
      owner: { count: 0, sum: 0 },
      staff: { count: 0, sum: 0 },
      unknown: { count: 0, sum: 0 },
    },
    beforeStart: { count: 0, sum: 0 },
  };
}

/** Counts / sums by source; amounts summed in cents. Every mark counts, pre-start ones also in `beforeStart`. */
export function summarizeCash(
  items: ReadonlyArray<{ amount: number; source: string | null; beforeStart?: boolean }>,
): CashPaidSummary {
  const out = emptyCashSummary();
  const c = { all: 0, till: 0, owner: 0, staff: 0, unknown: 0, before: 0 };
  for (const it of items) {
    const cents = Math.round(it.amount * 100);
    const s = asCashSource(it.source);
    out.count += 1;
    out.bySource[s].count += 1;
    c.all += cents;
    c[s] += cents;
    if (it.beforeStart) {
      out.beforeStart.count += 1;
      c.before += cents;
    }
  }
  out.sum = c.all / 100;
  for (const s of CASH_SOURCES) out.bySource[s].sum = c[s] / 100;
  out.beforeStart.sum = c.before / 100;
  return out;
}

export interface CashPaidInvoiceDto {
  id: string;
  document: string;
  issueDate: string | null;
  total: number;
  /** ISO. */
  paidAt: string;
  source: CashSource;
  note: string | null;
  markedBy: string | null;
  markedAt: string | null;
  /** Invoice dated before «Дата начала учёта»: listed, not in the balances. */
  beforeStart?: boolean;
}

export interface CashPaidGroupDto {
  idno: string;
  name: string;
  count: number;
  sum: number;
  bySource: Record<CashSource, CashSourceTotals>;
  /** Oldest first. */
  invoices: CashPaidInvoiceDto[];
}

export interface CashPaidListResponse {
  summary: CashPaidSummary;
  /** Biggest sum first. */
  groups: CashPaidGroupDto[];
}

export function groupCashPaid(
  rows: ReadonlyArray<CashPaidInvoiceDto & { idno: string; name: string | null }>,
): CashPaidListResponse {
  const byIdno = new Map<string, { name: string | null; invoices: CashPaidInvoiceDto[] }>();
  for (const r of rows) {
    const { idno, name, ...inv } = r;
    let g = byIdno.get(idno);
    if (!g) {
      g = { name: null, invoices: [] };
      byIdno.set(idno, g);
    }
    if (!g.name && name?.trim()) g.name = name.trim();
    g.invoices.push(inv);
  }
  const groups: CashPaidGroupDto[] = [...byIdno].map(([idno, g]) => {
    const s = summarizeCash(g.invoices.map((i) => ({ amount: i.total, source: i.source, beforeStart: i.beforeStart })));
    return {
      idno,
      name: g.name ?? "—",
      count: s.count,
      sum: s.sum,
      bySource: s.bySource,
      invoices: [...g.invoices].sort(
        (a, b) => (a.issueDate ?? a.paidAt).localeCompare(b.issueDate ?? b.paidAt) || a.document.localeCompare(b.document),
      ),
    };
  });
  groups.sort((a, b) => b.sum - a.sum || a.name.localeCompare(b.name));
  return {
    summary: summarizeCash(rows.map((r) => ({ amount: r.total, source: r.source, beforeStart: r.beforeStart }))),
    groups,
  };
}

export interface CashCsvLabels {
  /** Поставщик | IDNO | Фактура | Дата фактуры | Сумма | Оплачено | Источник | Комментарий | Отметил */
  header: [string, string, string, string, string, string, string, string, string];
  sources: Record<CashSource, string>;
}

const ymd = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

/** One row per invoice, grouped by supplier, for the accountant. */
export function cashCsvRows(list: CashPaidListResponse, L: CashCsvLabels): string[][] {
  const rows: string[][] = [L.header];
  for (const g of list.groups) {
    for (const i of g.invoices) {
      rows.push([
        g.name,
        g.idno,
        i.document,
        ymd(i.issueDate),
        i.total.toFixed(2),
        ymd(i.paidAt),
        L.sources[i.source],
        i.note ?? "",
        i.markedBy ?? "",
      ]);
    }
  }
  return rows;
}
