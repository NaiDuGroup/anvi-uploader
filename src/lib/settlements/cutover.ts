/**
 * «Дата начала учёта» (S): «Взаиморасчёты» count documents from S only.
 *
 * Owner's rule: bank money is a fact; old unpaid invoices are presumed paid in
 * cash. Each counterparty starts at S with an «входящее сальдо» = its
 * full-history balance at S minus a write-off, per side (sales / purchases):
 *
 *  - confirmed links first (allocations, B/f receipts, cash marks): an invoice
 *    covered by its own payments is paid;
 *  - then FIFO: the unallocated rest of the payments before S covers the
 *    still-uncovered invoices, oldest first;
 *  - the uncovered rest of invoices dated before the window start
 *    (S − carryMonths) is written off;
 *  - …except the part of an old invoice paid by a payment dated ≥ S through a
 *    confirmed link (allocation, B/f receipt, cash mark): that payment pays it;
 *  - net advances / overpayments at S carry over in full, whatever their age;
 *  - unpaid window invoices carry over.
 *
 * Documents before S are archived (counted only through the opening); every
 * document dated ≥ S — payments included — is in the period, whatever it is
 * linked to. A manual opening («Задать») dated on/after S wins for that party:
 * its date becomes the party's start. One dated before S is ignored.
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

export interface Cutover {
  /** S, YYYY-MM-DD. */
  start: string;
  /** S − carryMonths, YYYY-MM-DD (== start when carryMonths is 0): older unpaid invoices are written off. */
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

/** True when a document counts in the period (dated on/after the party's start; undated ones count). */
export function isLive(c: Cutover | null | undefined, idno: string | null, date: Date | string | null | undefined): boolean {
  if (!c) return true;
  const day = dayOf(date);
  return day === null || day >= startOf(c, idno);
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

/** Before the window start: an unpaid rest of such an invoice is written off. */
export function isOld(c: Cutover, date: Date | string | null | undefined): boolean {
  const day = dayOf(date);
  return day !== null && day < c.windowStart;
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
/* Opening at the start                                                 */
/* ------------------------------------------------------------------ */

export type CutoverSide = "sales" | "purchase";

/** A document dated before the party's start (cents, + they owe us). */
export interface PreStartItem {
  side: CutoverSide;
  date: Date | string | null;
  amount: number;
  /** Invoice id / key: lets a confirmed link from a payment ≥ S protect it. */
  invoiceKey?: string | null;
  /** Invoice number (open invoices / reminders). */
  document?: string | null;
  /** Payments: invoices they are confirmed against (key + cents), applied before FIFO. */
  links?: ReadonlyArray<{ key: string; amount: number }> | null;
}

/** Opening per side and its parts; cents, + they owe us (writtenOff: + = a debt to us written off). */
export interface OpeningSideBreakdown {
  opening: number;
  /** Net advance / overpayment carried over (sales: ≤ 0, purchases: ≥ 0). */
  advance: number;
  /** Unpaid window invoices (Oct–Dec), carried. */
  unpaidWindow: number;
  /** Old invoices paid after the start through a confirmed link: kept as debt. */
  linkedOld: number;
  /** Uncovered rest of old invoices, removed. */
  writtenOff: number;
}

export interface OpeningBreakdown {
  opening: number;
  sales: OpeningSideBreakdown;
  purchases: OpeningSideBreakdown;
  /**
   * Sales side by document (cents, + they owe us): what each pre-start
   * invoice carries into the opening and the part of it paid by payments ≥ S
   * through confirmed links. Σ carried − advance pool = sales.opening.
   */
  salesDocs?: OpeningSalesDoc[];
  /**
   * Part of the carried sales advance that pre-start payments are confirmed
   * against invoices from the start (a prepayment linked to a later invoice), cents by key.
   */
  salesAdvanceLinks?: Array<{ key: string; amount: number }>;
}

export interface OpeningSalesDoc {
  date: Date | string | null;
  key: string | null;
  document: string | null;
  /** Cents carried into the opening. */
  carried: number;
  /** Cents of it paid by payments ≥ S linked to this invoice. */
  linked: number;
}

const emptySide = (): OpeningSideBreakdown => ({ opening: 0, advance: 0, unpaidWindow: 0, linkedOld: 0, writtenOff: 0 });

/**
 * Opening at the start from the documents before it. `protectedByKey`: cents of
 * each pre-start invoice paid by payments dated ≥ S through confirmed links.
 */
export function computeOpening(
  c: Cutover,
  items: readonly PreStartItem[],
  protectedByKey: ReadonlyMap<string, number> = new Map(),
): OpeningBreakdown {
  const out: OpeningBreakdown = { opening: 0, sales: emptySide(), purchases: emptySide() };
  for (const side of ["sales", "purchase"] as const) {
    // Debt-positive orientation: sales + they owe us; purchases + we owe them.
    const o = side === "sales" ? 1 : -1;
    const list = items.filter((i) => i.side === side);
    const debts: Array<{ date: Date | string | null; amount: number; key: string | null; document: string | null }> = [];
    const credits: Array<{ amount: number; links: ReadonlyArray<{ key: string; amount: number }> }> = [];
    for (const i of list) {
      const a = i.amount * o;
      if (a > 0) debts.push({ date: i.date, amount: a, key: i.invoiceKey ?? null, document: i.document ?? null });
      else if (a < 0) credits.push({ amount: -a, links: i.links ?? [] });
    }
    debts.sort((x, y) => {
      const dx = x.date ? new Date(x.date).getTime() : Number.MAX_SAFE_INTEGER;
      const dy = y.date ? new Date(y.date).getTime() : Number.MAX_SAFE_INTEGER;
      return dx - dy;
    });
    // 1. Confirmed links: a payment pays the invoices it is linked to.
    const byKey = new Map<string, Array<{ amount: number }>>();
    for (const d of debts) if (d.key) byKey.set(d.key, [...(byKey.get(d.key) ?? []), d]);
    for (const cr of credits) {
      for (const l of cr.links) {
        for (const d of byKey.get(l.key) ?? []) {
          const take = Math.min(l.amount, d.amount, cr.amount);
          if (take <= 0) continue;
          d.amount -= take;
          cr.amount -= take;
          break;
        }
      }
    }
    // Links to invoices that are not before the start (a prepayment linked to a later invoice).
    const laterLinks: Array<{ key: string; amount: number }> = [];
    for (const cr of credits) {
      let left = cr.amount;
      for (const l of cr.links) {
        if (byKey.has(l.key) || left <= 0) continue;
        const take = Math.min(l.amount, left);
        if (take <= 0) continue;
        left -= take;
        laterLinks.push({ key: l.key, amount: take });
      }
    }
    // 2. FIFO: the unallocated rest covers the oldest still-open invoices.
    let pool = credits.reduce((t, cr) => t + cr.amount, 0);
    const docs: OpeningSalesDoc[] = [];
    const used = new Map<string, number>();
    let unpaidWindow = 0;
    let linkedOld = 0;
    let writtenOff = 0;
    for (const d of debts) {
      const left = d.key ? (protectedByKey.get(d.key) ?? 0) - (used.get(d.key) ?? 0) : 0;
      const prot = Math.max(0, Math.min(d.amount, left));
      if (d.key && prot > 0) used.set(d.key, (used.get(d.key) ?? 0) + prot);
      const free = d.amount - prot;
      const cover = Math.min(pool, free);
      pool -= cover;
      const rest = free - cover;
      if (isOld(c, d.date)) {
        writtenOff += rest;
        linkedOld += prot;
        if (prot > 0) docs.push({ date: d.date, key: d.key, document: d.document, carried: prot, linked: prot });
      } else {
        unpaidWindow += rest + prot;
        if (rest + prot > 0) docs.push({ date: d.date, key: d.key, document: d.document, carried: rest + prot, linked: prot });
      }
    }
    const z = (n: number) => (n === 0 ? 0 : n); // no −0
    const b: OpeningSideBreakdown = {
      opening: z((unpaidWindow + linkedOld - pool) * o),
      advance: z(-pool * o),
      unpaidWindow: z(unpaidWindow * o),
      linkedOld: z(linkedOld * o),
      writtenOff: z(writtenOff * o),
    };
    if (side === "sales") {
      out.sales = b;
      out.salesDocs = docs;
      // The carried advance can pay later invoices only up to what is left of it.
      let advance = pool;
      out.salesAdvanceLinks = [];
      for (const l of laterLinks) {
        const take = Math.min(l.amount, advance);
        if (take <= 0) break;
        advance -= take;
        out.salesAdvanceLinks.push({ key: l.key, amount: take });
      }
    } else {
      out.purchases = b;
    }
  }
  out.opening = out.sales.opening + out.purchases.opening;
  return out;
}

/* ------------------------------------------------------------------ */
/* Sales side: dated movements per buyer                                */
/* ------------------------------------------------------------------ */

export interface CutoverSalesInvoice {
  id?: string;
  buyerIdno: string;
  buyerName: string | null;
  totalAmount: number;
  issueDate: Date | null;
  receiptSettledAt: Date | null;
  /** Invoice number (seria + number): names the open invoices in a payment reminder. */
  document?: string;
  /** e-Factura status 7: not signed by the buyer. */
  unsigned?: boolean;
  /** Unsigned and looks like a duplicate (see unsigned.ts). */
  duplicate?: boolean;
}

export interface CutoverSalesCredit {
  id: string;
  amount: number;
  bookingDate: Date;
  counterpartyIdno: string | null;
  matchStatus: string;
  /** Allocations to fiscal invoices (whose buyer the money settles). */
  allocations: ReadonlyArray<{
    amount: number;
    /** Bank fee written off with the allocation (MDL): settles the buyer's invoice, not bank money. */
    feeWriteOff?: number;
    buyerIdno: string | null;
    invoiceId?: string | null;
    invoiceDate?: Date | null;
  }>;
}

export interface CutoverSalesRefund {
  ownerIdno: string;
  amount: number;
  date: Date;
}

/**
 * «Списать остаток» on one sales invoice (MDL): settles the buyer's invoice on
 * the write-off day like a payment linked to it, but it is not bank money.
 */
export interface CutoverSalesWriteOff {
  buyerIdno: string;
  invoiceId: string;
  invoiceDate: Date | null;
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
  invoiceDates: Array<{
    date: Date;
    amount: number;
    document?: string;
    key?: string;
    unsigned?: boolean;
    duplicate?: boolean;
  }>;
  /**
   * Historical synthetic debits counted live (dated, for the debt age).
   * `linked`: the part of it the same payment settles (the pair cancels out).
   */
  historicalDates: Array<{ date: Date; amount: number; linked?: number }>;
  /** Cents of live money confirmed against each live invoice (allocations + fees, B/f receipts). */
  linkedByKey: Map<string, number>;
  /** Documents before the start (for the opening). */
  pre: PreStartItem[];
  /** Pre-start invoices paid by live payments through confirmed links (cents by invoice key). */
  protectedByKey: Map<string, number>;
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
  writeOffs?: readonly CutoverSalesWriteOff[];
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
        linkedByKey: new Map(),
        pre: [],
        protectedByKey: new Map(),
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
  const receipts = new Map<string, Array<{ key: string | null; total: number; settledAt: Date; issueDate: Date | null }>>();
  /** Ids of invoices dated from the buyer's start. */
  const liveKeys = new Set<string>();
  const protect = (idno: string, key: string | null | undefined, amount: number) => {
    if (!key || amount <= 0) return;
    const p = side(idno).protectedByKey;
    p.set(key, (p.get(key) ?? 0) + amount);
  };

  for (const inv of input.invoices) {
    const total = cents(inv.totalAmount);
    const s = side(inv.buyerIdno);
    if (!s.clientName && inv.buyerName?.trim()) s.clientName = inv.buyerName.trim();
    at(inv.buyerIdno).debits += total;
    s.allInvoiceCount += 1;
    s.allInvoiced += total;
    if (inv.receiptSettledAt) {
      const list = receipts.get(inv.buyerIdno) ?? [];
      list.push({ key: inv.id ?? null, total, settledAt: inv.receiptSettledAt, issueDate: inv.issueDate });
      receipts.set(inv.buyerIdno, list);
    }
    if (!isLive(c, inv.buyerIdno, inv.issueDate)) {
      s.pre.push({ side: "sales", date: inv.issueDate, amount: total, invoiceKey: inv.id ?? null, document: inv.document ?? null });
      continue;
    }
    s.debits += total;
    s.invoiceCount += 1;
    if (inv.id) liveKeys.add(inv.id);
    if (inv.issueDate) {
      s.invoiceDates.push({
        date: inv.issueDate,
        amount: total,
        ...(inv.document ? { document: inv.document } : {}),
        ...(inv.id ? { key: inv.id } : {}),
        ...(inv.unsigned ? { unsigned: true } : {}),
        ...(inv.duplicate ? { duplicate: true } : {}),
      });
    }
  }
  /** Live money confirmed against a live invoice. */
  const linkLive = (idno: string, key: string | null | undefined, amount: number) => {
    if (!key || amount <= 0 || !liveKeys.has(key)) return;
    const m = side(idno).linkedByKey;
    m.set(key, (m.get(key) ?? 0) + amount);
  };

  const book = (
    idno: string,
    date: Date,
    signed: number,
    historical = false,
    links: Array<{ key: string; amount: number }> = [],
  ) => {
    if (signed === 0) return;
    const s = side(idno);
    if (!isLive(c, idno, date)) {
      s.pre.push({ side: "sales", date, amount: signed, links: links.length > 0 ? links : null });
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
    const portions = new Map<string, number>();
    const linksByOwner = new Map<string, Array<{ key: string; amount: number }>>();
    let allocated = 0;
    for (const a of cr.allocations) {
      const money = cents(a.amount);
      allocated += money;
      if (!a.buyerIdno) continue;
      // The written-off fee is booked with the payment: it closes the invoice
      // but never shrinks the payer's unallocated rest.
      const amt = money + cents(a.feeWriteOff ?? 0);
      portions.set(a.buyerIdno, (portions.get(a.buyerIdno) ?? 0) + amt);
      if (a.invoiceId) linksByOwner.set(a.buyerIdno, [...(linksByOwner.get(a.buyerIdno) ?? []), { key: a.invoiceId, amount: amt }]);
      // A payment ≥ S linked to an invoice before the start pays that invoice.
      if (isLive(c, a.buyerIdno, cr.bookingDate) && !isLive(c, a.buyerIdno, a.invoiceDate ?? null)) {
        protect(a.buyerIdno, a.invoiceId, amt);
      } else if (isLive(c, a.buyerIdno, cr.bookingDate)) {
        linkLive(a.buyerIdno, a.invoiceId, amt);
      }
    }
    const rest = amount - allocated;
    let historicalRest = 0;
    if (cr.counterpartyIdno && rest > 0) {
      portions.set(cr.counterpartyIdno, (portions.get(cr.counterpartyIdno) ?? 0) + rest);
      if (cr.matchStatus === "HISTORICAL") historicalRest = rest;
    }
    for (const [owner, amt] of portions) {
      at(owner).bankPaid += amt;
      book(owner, cr.bookingDate, -amt, false, linksByOwner.get(owner) ?? []);
      if (owner === cr.counterpartyIdno && historicalRest > 0) {
        at(owner).debits += historicalRest;
        book(owner, cr.bookingDate, historicalRest, true);
        // The synthetic debit and the payment's rest are one pair: it is settled by it.
        const h = isLive(c, owner, cr.bookingDate) ? side(owner).historicalDates.at(-1) : undefined;
        if (h) h.linked = historicalRest;
      }
    }
  }

  for (const r of input.refunds) {
    const amt = cents(r.amount);
    at(r.ownerIdno).bankPaid -= amt;
    book(r.ownerIdno, r.date, amt);
  }

  // A written-off remainder covers its invoice (all-time too, so the B/f cap
  // below does not count it as still open) and is booked on its own day.
  for (const w of input.writeOffs ?? []) {
    const amt = cents(w.amount);
    if (amt <= 0) continue;
    at(w.buyerIdno).bankPaid += amt;
    book(w.buyerIdno, w.date, -amt, false, [{ key: w.invoiceId, amount: amt }]);
    if (isLive(c, w.buyerIdno, w.date) && !isLive(c, w.buyerIdno, w.invoiceDate)) {
      protect(w.buyerIdno, w.invoiceId, amt);
    } else if (isLive(c, w.buyerIdno, w.date)) {
      linkLive(w.buyerIdno, w.invoiceId, amt);
    }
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
      book(idno, r.settledAt, -credit, false, r.key ? [{ key: r.key, amount: credit }] : []);
      if (isLive(c, idno, r.settledAt) && !isLive(c, idno, r.issueDate)) protect(idno, r.key, credit);
      else if (isLive(c, idno, r.settledAt)) linkLive(idno, r.key, credit);
    }
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* Ledger (counterparty card)                                           */
/* ------------------------------------------------------------------ */

/** A ledger entry as the split needs it (MDL, + they owe us). */
export interface SplittableEntry {
  date: string | null;
  amount: number;
  side: CutoverSide;
  /** Invoice entries: their invoice key. */
  invoiceKey?: string | null;
  /** Payment entries: invoices they are confirmed against (key + MDL). */
  links?: ReadonlyArray<{ key: string; amount: number }>;
}

/**
 * Splits a counterparty's entries at its start: counted entries, the archive
 * (everything before the start; `carried` = inside the window) and the opening
 * computed by the same rule as the list.
 */
export function splitLedgerEntries<T extends SplittableEntry>(
  c: Cutover,
  idno: string,
  entries: readonly T[],
): { live: T[]; archive: Array<T & { carried: boolean }>; opening: OpeningBreakdown } {
  const live: T[] = [];
  const archive: Array<T & { carried: boolean }> = [];
  const preKeys = new Set<string>();
  for (const e of entries) {
    if (isLive(c, idno, e.date)) live.push(e);
    else {
      archive.push({ ...e, carried: !isOld(c, e.date) });
      if (e.invoiceKey) preKeys.add(e.invoiceKey);
    }
  }
  const protectedByKey = new Map<string, number>();
  for (const e of live) {
    for (const l of e.links ?? []) {
      if (!preKeys.has(l.key)) continue;
      protectedByKey.set(l.key, (protectedByKey.get(l.key) ?? 0) + cents(l.amount));
    }
  }
  const opening = computeOpening(
    c,
    archive.map((e) => ({
      side: e.side,
      date: e.date,
      amount: cents(e.amount),
      invoiceKey: e.invoiceKey ?? null,
      links: e.links?.map((l) => ({ key: l.key, amount: cents(l.amount) })) ?? null,
    })),
    protectedByKey,
  );
  return { live, archive, opening };
}
