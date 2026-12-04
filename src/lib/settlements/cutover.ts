/**
 * «Дата начала учёта» (S): «Взаиморасчёты» count documents from S only.
 *
 * The history before S is closed. Each counterparty starts at S with an
 * «входящее сальдо», computed from our own documents dated in the carry-over
 * window [S − N months, S) — the net of those documents, i.e. the part still
 * open at S (a December invoice paid in January is an opening debt that the
 * January payment closes; a window payment with no window invoice is an
 * advance carried over). Documents before the window are written off.
 *
 * Links: a payment tied to an invoice (B/f receipt, cash mark, confirmed
 * allocation) follows that invoice when the invoice is before the window —
 * paying an old, written-off invoice after S must not look like an advance.
 *
 * A manual opening balance («Задать») dated on/after S wins for that
 * counterparty: its date becomes that party's start and nothing before it
 * counts. One dated before S is ignored.
 *
 * Days are Chișinău calendar days (`YYYY-MM-DD`). Pure.
 */
import { dayKeyOf, isDayKey } from "@/lib/shop/report/period";

export const DEFAULT_SETTLEMENTS_START = "2026-01-01";
export const DEFAULT_CARRY_MONTHS = 3;
export const MAX_CARRY_MONTHS = 24;

export interface CutoverSettings {
  /** YYYY-MM-DD. */
  startDate: string;
  /** Months before the start whose documents make the automatic opening (0 = none). */
  carryMonths: number;
}

/** Where a document falls: written off, carried into the opening, or counted. */
export type CutoverPhase = "archive" | "window" | "live";

export interface Cutover {
  /** S, YYYY-MM-DD. */
  start: string;
  /** S − carryMonths, YYYY-MM-DD (== start when carryMonths is 0). */
  windowStart: string;
  carryMonths: number;
  /** Counterparties with a manual opening dated on/after S: their own start day. */
  manualStarts: ReadonlyMap<string, string>;
}

/** Calendar months back from a day key; clamps to the month's last day (31.05 − 3 → 28/29.02). */
export function shiftMonths(day: string, months: number): string {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7)) - 1 - months;
  const d = Number(day.slice(8, 10));
  const first = new Date(Date.UTC(y, m, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/** Validated settings (bad / missing values fall back to the defaults). */
export function normalizeCutoverSettings(raw: { startDate?: unknown; carryMonths?: unknown } | null | undefined): CutoverSettings {
  const start =
    raw?.startDate instanceof Date && !Number.isNaN(raw.startDate.getTime())
      ? raw.startDate.toISOString().slice(0, 10)
      : isDayKey(raw?.startDate)
        ? (raw!.startDate as string)
        : DEFAULT_SETTLEMENTS_START;
  const n = Number(raw?.carryMonths);
  const carryMonths = Number.isInteger(n) && n >= 0 && n <= MAX_CARRY_MONTHS ? n : DEFAULT_CARRY_MONTHS;
  return { startDate: start, carryMonths };
}

/**
 * Builds the cutover. `manualOpenings`: as-of days of the «Задать» balances by
 * IDNO; only those on/after S override the automatic opening.
 */
export function buildCutover(
  settings: CutoverSettings,
  manualOpenings: ReadonlyMap<string, string | Date> = new Map(),
): Cutover {
  const s = normalizeCutoverSettings(settings);
  const manualStarts = new Map<string, string>();
  for (const [idno, d] of manualOpenings) {
    const day = typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);
    if (isDayKey(day) && day >= s.startDate) manualStarts.set(idno, day);
  }
  return {
    start: s.startDate,
    windowStart: shiftMonths(s.startDate, s.carryMonths),
    carryMonths: s.carryMonths,
    manualStarts,
  };
}

const dayOf = (d: Date | string | null | undefined): string | null => {
  if (d == null) return null;
  const date = typeof d === "string" ? new Date(d) : d;
  return Number.isNaN(date.getTime()) ? null : dayKeyOf(date);
};

/** Phase of a day for a counterparty (no links). Undated documents count. */
export function phaseOfDay(c: Cutover, idno: string | null, day: string | null): CutoverPhase {
  if (day === null) return "live";
  const manual = idno ? c.manualStarts.get(idno) : undefined;
  if (manual) return day < manual ? "archive" : "live";
  if (day >= c.start) return "live";
  return day >= c.windowStart ? "window" : "archive";
}

/**
 * Phase of a document. `linked`: dates of the invoices a payment is tied to —
 * when every one of them is written off (archive), so is the payment.
 */
export function phaseOf(
  c: Cutover | null | undefined,
  idno: string | null,
  date: Date | string | null | undefined,
  linked?: ReadonlyArray<Date | string | null> | null,
): CutoverPhase {
  if (!c) return "live";
  if (linked && linked.length > 0) {
    const dated = linked.map(dayOf).filter((d): d is string => d !== null);
    if (dated.length === linked.length && dated.every((d) => phaseOfDay(c, idno, d) === "archive")) return "archive";
  }
  return phaseOfDay(c, idno, dayOf(date));
}

/** The day a counterparty's settlements start (its manual opening day, else S). */
export function startOf(c: Cutover, idno: string | null): string {
  return (idno ? c.manualStarts.get(idno) : undefined) ?? c.start;
}

/** Instant used for the opening as a dated document (start of the Chișinău day, like the 1C opening). */
export function dayToDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

/** True when a document is dated before the counterparty's start (shown as «до начала учёта»). */
export function isBeforeStart(c: Cutover | null | undefined, idno: string | null, date: Date | string | null | undefined): boolean {
  if (!c) return false;
  const day = dayOf(date);
  return day !== null && day < startOf(c, idno);
}

/** DTO for the screens. */
export interface CutoverDto {
  startDate: string;
  carryMonths: number;
  windowStart: string;
}

export function cutoverDto(c: Cutover): CutoverDto {
  return { startDate: c.start, carryMonths: c.carryMonths, windowStart: c.windowStart };
}

/* ------------------------------------------------------------------ */
/* Sales side: dated movements per buyer                                */
/* ------------------------------------------------------------------ */

export interface CutoverSalesInvoice {
  buyerIdno: string;
  buyerName: string | null;
  totalAmount: number;
  issueDate: Date | null;
  receiptSettledAt: Date | null;
}

export interface CutoverSalesCredit {
  id: string;
  amount: number;
  bookingDate: Date;
  counterpartyIdno: string | null;
  matchStatus: string;
  /** Allocations to fiscal invoices (whose buyer the money settles). */
  allocations: ReadonlyArray<{ amount: number; buyerIdno: string | null; invoiceDate: Date | null }>;
}

export interface CutoverSalesRefund {
  ownerIdno: string;
  amount: number;
  date: Date;
}

/** One buyer's sales position after the cutover (cents). */
export interface CutoverSalesSide {
  buyerIdno: string;
  clientName: string | null;
  /** Live (from the start) sales invoices + pre-e-Factura synthetic debits. */
  debits: number;
  /** Live payments (net of refunds) + live B/f receipts. */
  paid: number;
  invoiceCount: number;
  invoiceDates: Array<{ date: Date; amount: number }>;
  /** Historical synthetic debits counted live (dated, for the debt age). */
  historicalDates: Array<{ date: Date; amount: number }>;
  /** Net of the carry-over window documents, + they owe us. */
  windowNet: number;
  /** All sales invoices whatever their date: category hint (who the party is). */
  allInvoiceCount: number;
  allInvoiced: number;
}

const cents = (n: number): number => Math.round(n * 100);

/**
 * Sales movements of every buyer, cut at the start. Mirrors the act
 * (computeClientStatement) and «Должники»: allocations move money to the
 * invoice's buyer, the unallocated rest stays with the payer, HISTORICAL rest
 * is also a synthetic debit, refunds raise the debt, B/f receipts are capped
 * by what the bank has not covered (all-time, FIFO by receipt date) and then
 * dated on the receipt day.
 */
export function salesCutover(input: {
  cutover: Cutover | null;
  invoices: readonly CutoverSalesInvoice[];
  credits: readonly CutoverSalesCredit[];
  refunds: readonly CutoverSalesRefund[];
}): Map<string, CutoverSalesSide> {
  const c = input.cutover;
  const out = new Map<string, CutoverSalesSide>();
  const side = (idno: string): CutoverSalesSide => {
    let s = out.get(idno);
    if (!s) {
      s = {
        buyerIdno: idno,
        clientName: null,
        debits: 0,
        paid: 0,
        invoiceCount: 0,
        invoiceDates: [],
        historicalDates: [],
        windowNet: 0,
        allInvoiceCount: 0,
        allInvoiced: 0,
      };
      out.set(idno, s);
    }
    return s;
  };
  /** All-time figures for the B/f cap. */
  const allTime = new Map<string, { debits: number; bankPaid: number }>();
  const at = (idno: string) => {
    let a = allTime.get(idno);
    if (!a) {
      a = { debits: 0, bankPaid: 0 };
      allTime.set(idno, a);
    }
    return a;
  };
  const receipts = new Map<string, Array<{ total: number; settledAt: Date; issueDate: Date | null }>>();

  for (const inv of input.invoices) {
    const total = cents(inv.totalAmount);
    const s = side(inv.buyerIdno);
    if (!s.clientName && inv.buyerName?.trim()) s.clientName = inv.buyerName.trim();
    at(inv.buyerIdno).debits += total;
    s.allInvoiceCount += 1;
    s.allInvoiced += total;
    if (inv.receiptSettledAt) {
      const list = receipts.get(inv.buyerIdno) ?? [];
      list.push({ total, settledAt: inv.receiptSettledAt, issueDate: inv.issueDate });
      receipts.set(inv.buyerIdno, list);
    }
    const phase = phaseOf(c, inv.buyerIdno, inv.issueDate);
    if (phase === "archive") continue;
    if (phase === "window") {
      s.windowNet += total;
      continue;
    }
    s.debits += total;
    s.invoiceCount += 1;
    if (inv.issueDate) s.invoiceDates.push({ date: inv.issueDate, amount: total });
  }

  const book = (idno: string, phase: CutoverPhase, signed: number, date: Date, historical = false) => {
    if (signed === 0 || phase === "archive") return;
    const s = side(idno);
    if (phase === "window") {
      s.windowNet += signed;
      return;
    }
    if (signed > 0) {
      s.debits += signed;
      if (historical) s.historicalDates.push({ date, amount: signed });
    } else {
      s.paid -= signed;
    }
  };

  for (const cr of input.credits) {
    const amount = cents(cr.amount);
    // Per receiving buyer: the share of this payment and the invoices it is tied to.
    const portions = new Map<string, { amount: number; linked: Array<Date | null> }>();
    let allocated = 0;
    for (const a of cr.allocations) {
      const amt = cents(a.amount);
      allocated += amt;
      if (!a.buyerIdno) continue;
      const p = portions.get(a.buyerIdno) ?? { amount: 0, linked: [] };
      p.amount += amt;
      p.linked.push(a.invoiceDate);
      portions.set(a.buyerIdno, p);
    }
    const rest = amount - allocated;
    let historicalRest = 0;
    if (cr.counterpartyIdno && rest > 0) {
      const p = portions.get(cr.counterpartyIdno) ?? { amount: 0, linked: [] };
      p.amount += rest;
      portions.set(cr.counterpartyIdno, p);
      if (cr.matchStatus === "HISTORICAL") historicalRest = rest;
    }
    for (const [owner, p] of portions) {
      at(owner).bankPaid += p.amount;
      const phase = phaseOf(c, owner, cr.bookingDate, p.linked);
      book(owner, phase, -p.amount, cr.bookingDate);
      if (owner === cr.counterpartyIdno && historicalRest > 0) {
        at(owner).debits += historicalRest;
        book(owner, phase, historicalRest, cr.bookingDate, true);
      }
    }
  }

  for (const r of input.refunds) {
    const amt = cents(r.amount);
    at(r.ownerIdno).bankPaid -= amt;
    book(r.ownerIdno, phaseOf(c, r.ownerIdno, r.date), amt, r.date);
  }

  for (const [idno, list] of receipts) {
    const a = at(idno);
    const eligible = list.reduce((t, r) => t + r.total, 0);
    const uncovered = a.debits - a.bankPaid;
    let allowance = uncovered <= 0 ? 0 : Math.min(eligible, uncovered);
    for (const r of [...list].sort((x, y) => x.settledAt.getTime() - y.settledAt.getTime())) {
      if (allowance <= 0) break;
      const credit = Math.min(r.total, allowance);
      allowance -= credit;
      book(idno, phaseOf(c, idno, r.settledAt, [r.issueDate]), -credit, r.settledAt);
    }
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* Ledger (counterparty card)                                           */
/* ------------------------------------------------------------------ */

/**
 * Splits a counterparty's dated entries at its start: counted entries, the
 * archive (everything before the start, window ones marked `carried`) and the
 * automatic opening (net of the window entries, MDL).
 */
export function splitLedgerEntries<T extends { date: string | null; amount: number; linkedDates?: ReadonlyArray<string | null> }>(
  c: Cutover,
  idno: string,
  entries: readonly T[],
): { live: T[]; archive: Array<T & { carried: boolean }>; windowNet: number } {
  const live: T[] = [];
  const archive: Array<T & { carried: boolean }> = [];
  let windowNet = 0;
  for (const e of entries) {
    const phase = phaseOf(c, idno, e.date, e.linkedDates ?? null);
    if (phase === "live") live.push(e);
    else {
      archive.push({ ...e, carried: phase === "window" });
      if (phase === "window") windowNet += cents(e.amount);
    }
  }
  return { live, archive, windowNet: windowNet / 100 };
}
