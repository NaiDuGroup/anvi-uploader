/**
 * «Дней долга»: how old an open balance is, and which documents carry it.
 *
 * Links first: a document is covered by the money confirmed against it
 * (`linked`: bank allocations + written-off fees, its own B/f receipt, live
 * payments linked to a pre-start invoice). Whatever else reduced the side
 * (unlinked payments, advances, credit notes, storno and, for mutual parties,
 * the other side's netting) then covers the oldest still-open documents first
 * (FIFO). If the links cover more than the side's coverage (a refund, a supplier
 * overpayment on a mutual party), link coverage is reopened newest first.
 *
 * The pool of «coverage» is not summed from payments separately but derived as
 * sum(documents) − owed, so the result can never disagree with `balance`:
 * the open remainders always sum to the owed amount (capped at the documents).
 * Pure; amounts in cents.
 */
import { dayKeyOf } from "@/lib/shop/report/period";
import type { AgingBucket, AgingBucketKey } from "./types";

export interface DebtItem {
  date: Date;
  /** Cents; negative = credit note / storno / advance (adds to the coverage). */
  amount: number;
  /** Opening balance from 1C / start day: can set the age, not counted as an invoice. */
  opening?: boolean;
  document?: string;
  /** Cents confirmed against this document (allocations, fees, its B/f receipt). */
  linked?: number;
  /** Dated before «Дата начала учёта» (or the carried opening): «прошлые годы». */
  prior?: boolean;
  /** e-Factura status 7: sent, not signed by the buyer. */
  unsigned?: boolean;
  /** Unsigned and looks like a duplicate of a signed / cancelled invoice. */
  duplicate?: boolean;
  /** Fiscal invoice id. */
  key?: string;
}

export interface OpenDebtDoc {
  date: Date;
  remainder: number;
  opening: boolean;
  /** Whole document, cents. */
  amount: number;
  document?: string;
  prior?: boolean;
  unsigned?: boolean;
  duplicate?: boolean;
  key?: string;
}

export interface DebtAge {
  /** Date of the oldest document not fully covered. */
  since: Date;
  /** Oldest open current signed document, null when none. */
  currentSince: Date | null;
  openCount: number;
  /** Uncovered remainder per open document (oldest first), cents; `amount` = the whole document. */
  open: OpenDebtDoc[];
  /** Cents on open documents from the start, buyer-signed (or not from e-Factura). */
  current: number;
  /** Cents on open documents before the start / the carried opening. */
  prior: number;
  /** Cents on open current documents not signed by the buyer (status 7). */
  unsigned: number;
}

const isPrior = (i: { prior?: boolean; opening?: boolean }) => i.prior === true || i.opening === true;

/** null when nothing is owed or no dated document carries the debt. */
export function fifoDebtAge(items: readonly DebtItem[], owedCents: number): DebtAge | null {
  if (owedCents <= 0) return null;
  // Oldest first; on the same day the prior / opening item before the period's documents.
  const sorted = [...items].sort((a, b) => a.date.getTime() - b.date.getTime() || Number(isPrior(b)) - Number(isPrior(a)));
  const total = sorted.reduce((s, i) => s + i.amount, 0);
  // Coverage = everything already offset; credit notes add to it.
  let pool = Math.max(total - owedCents, 0);
  for (const i of sorted) if (i.amount < 0) pool -= i.amount;
  const docs = sorted.filter((i) => i.amount > 0);
  // 1. Links: each document is covered by its own money first.
  const cover = docs.map((i) => Math.max(0, Math.min(i.linked ?? 0, i.amount)));
  const linkedTotal = cover.reduce((s, c) => s + c, 0);
  if (linkedTotal > pool) {
    // Links cover more than the side's coverage: reopen the newest covered parts.
    let need = linkedTotal - pool;
    for (let k = docs.length - 1; k >= 0 && need > 0; k--) {
      const back = Math.min(need, cover[k]!);
      cover[k]! -= back;
      need -= back;
    }
    pool = 0;
  } else {
    pool -= linkedTotal;
  }
  // 2. FIFO: the unlinked rest covers the oldest still-open documents.
  const open: DebtAge["open"] = [];
  docs.forEach((i, k) => {
    const left = i.amount - cover[k]!;
    const take = Math.min(pool, left);
    pool -= take;
    const remainder = left - take;
    if (remainder > 0) {
      open.push({
        date: i.date,
        remainder,
        opening: i.opening === true,
        amount: i.amount,
        ...(i.document ? { document: i.document } : {}),
        ...(isPrior(i) ? { prior: true } : {}),
        ...(i.unsigned ? { unsigned: true } : {}),
        ...(i.duplicate ? { duplicate: true } : {}),
        ...(i.key ? { key: i.key } : {}),
      });
    }
  });
  if (open.length === 0) return null;
  let current = 0;
  let prior = 0;
  let unsigned = 0;
  for (const o of open) {
    if (o.prior) prior += o.remainder;
    else if (o.unsigned) unsigned += o.remainder;
    else current += o.remainder;
  }
  const firstCurrent = open.find((o) => !o.prior && !o.unsigned) ?? null;
  return {
    since: open[0]!.date,
    currentSince: firstCurrent ? firstCurrent.date : null,
    openCount: open.filter((o) => !o.opening).length,
    open,
    current,
    prior,
    unsigned,
  };
}

/**
 * Split of an owed balance: the open documents' parts plus whatever no dated
 * document carries (owed above the documents) on the prior side, so the three
 * always add up to `owedCents`.
 */
export function splitOwed(age: DebtAge | null, owedCents: number): { current: number; prior: number; unsigned: number } {
  if (owedCents <= 0) return { current: 0, prior: 0, unsigned: 0 };
  if (!age) return { current: 0, prior: owedCents, unsigned: 0 };
  const onDocs = age.current + age.prior + age.unsigned;
  return { current: age.current, prior: age.prior + Math.max(owedCents - onDocs, 0), unsigned: age.unsigned };
}

const keyMs = (key: string): number => Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10));

/** Calendar days between two instants, counted by Chișinău days (≥ 0). */
export function chisinauDaysSince(since: Date, now: Date): number {
  const diff = Math.round((keyMs(dayKeyOf(now)) - keyMs(dayKeyOf(since))) / 86_400_000);
  return diff > 0 ? diff : 0;
}

export const AGING_BUCKETS: readonly AgingBucketKey[] = ["0_30", "31_60", "61_90", "91_180", "180_plus"];

export function agingBucketOf(days: number): AgingBucketKey {
  if (days <= 30) return "0_30";
  if (days <= 60) return "31_60";
  if (days <= 90) return "61_90";
  if (days <= 180) return "91_180";
  return "180_plus";
}

export function emptyAging(): AgingBucket[] {
  return AGING_BUCKETS.map((key) => ({ key, count: 0, sum: 0 }));
}
