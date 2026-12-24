/**
 * «Дней долга»: how old an open balance is.
 *
 * FIFO: everything that reduced the side (payments, receipts, credit notes and,
 * for mutual parties, the other side's netting) covers the oldest documents
 * first. Equivalently the open balance sits on the newest documents, so
 * the remainders of the open documents always sum to the balance (capped at it).
 *
 * The pool of «coverage» is not summed from payments separately but derived as
 * sum(documents) − owed, so the result can never disagree with `balance`.
 * Pure; amounts in cents.
 */
import { dayKeyOf } from "@/lib/shop/report/period";
import type { AgingBucket, AgingBucketKey } from "./types";

export interface DebtItem {
  date: Date;
  /** Cents; negative = credit note / storno (adds to the coverage). */
  amount: number;
  /** Opening balance from 1C: can set the age, not counted as an invoice. */
  opening?: boolean;
  document?: string;
}

export interface DebtAge {
  /** Date of the oldest document not fully covered. */
  since: Date;
  openCount: number;
  /** Uncovered remainder per open document (oldest first), cents; `amount` = the whole document. */
  open: Array<{ date: Date; remainder: number; opening: boolean; amount: number; document?: string }>;
}

/** null when nothing is owed or no dated document carries the debt. */
export function fifoDebtAge(items: readonly DebtItem[], owedCents: number): DebtAge | null {
  if (owedCents <= 0) return null;
  const sorted = [...items].sort((a, b) => a.date.getTime() - b.date.getTime());
  const total = sorted.reduce((s, i) => s + i.amount, 0);
  // Coverage = everything already offset; credit notes add to it.
  let pool = Math.max(total - owedCents, 0);
  for (const i of sorted) if (i.amount < 0) pool -= i.amount;
  const open: DebtAge["open"] = [];
  for (const i of sorted) {
    if (i.amount <= 0) continue;
    const cover = Math.min(pool, i.amount);
    pool -= cover;
    const remainder = i.amount - cover;
    if (remainder > 0) {
      open.push({
        date: i.date,
        remainder,
        opening: i.opening === true,
        amount: i.amount,
        ...(i.document ? { document: i.document } : {}),
      });
    }
  }
  if (open.length === 0) return null;
  return {
    since: open[0]!.date,
    openCount: open.filter((o) => !o.opening).length,
    open,
  };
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
