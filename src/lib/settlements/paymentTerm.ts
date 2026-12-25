/**
 * «Срок оплаты»: the one rule for «просрочено» in «Бухгалтерия».
 *
 * An invoice (or the part of it still unpaid) is overdue when more than
 * `paymentTermDays` Chișinău calendar days have passed since its issue date.
 * The term lives in the accounting settings (`AccountingSettings.paymentTermDays`,
 * edited next to «Дата начала учёта»); every screen and report reads it from
 * there — never a hard-coded number. Pure: no Prisma (safe for client code).
 */
import { chisinauDaysSince } from "./debtAge";

export const DEFAULT_PAYMENT_TERM_DAYS = 14;
export const MAX_PAYMENT_TERM_DAYS = 365;
/** A term of 0 days would make every invoice overdue the day it is issued. */
export const MIN_PAYMENT_TERM_DAYS = 1;

/** Validated term (bad / missing values fall back to the default). */
export function normalizePaymentTermDays(raw: unknown): number {
  const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  return typeof n === "number" && Number.isInteger(n) && n >= MIN_PAYMENT_TERM_DAYS && n <= MAX_PAYMENT_TERM_DAYS
    ? n
    : DEFAULT_PAYMENT_TERM_DAYS;
}

/** True when a document `days` old is past the term. */
export function isOverdueAge(days: number | null | undefined, termDays: number): boolean {
  return typeof days === "number" && days > termDays;
}

/** Days past the term for a document `days` old; null when not overdue. */
export function daysPastTerm(days: number | null | undefined, termDays: number): number | null {
  return isOverdueAge(days, termDays) ? (days as number) - termDays : null;
}

/** Due date (issue date + term) as an instant. */
export function dueDateOf(issueDate: Date, termDays: number): Date {
  return new Date(issueDate.getTime() + termDays * 86_400_000);
}

/**
 * Overdue part of an open balance: the uncovered remainders (cents, from
 * `fifoDebtAge(...).open`) whose document is older than the term.
 */
export function overdueCents(
  open: ReadonlyArray<{ date: Date; remainder: number }>,
  now: Date,
  termDays: number,
): number {
  let sum = 0;
  for (const o of open) if (isOverdueAge(chisinauDaysSince(o.date, now), termDays)) sum += o.remainder;
  return sum;
}
