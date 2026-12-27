/**
 * «💰 Оплаты от должников» (pure): after a real bank import, the new incoming rows from
 * clients who owed us money before them, as one short Telegram message per run.
 *
 * Debt before = the settlements balance now (the new rows already counted) + what this
 * party paid in the new rows of the run, so two new rows of one client count once.
 * Server side (loading, sending, «Журнал»): `debtorPaidNoticeServer.ts`.
 */
import { escapeTelegramHtml, formatMdlRu } from "@/lib/notify/telegram";
import { dayKeyOf } from "@/lib/shop/report/period";

/** ANVI-STUDIO GROUP: own-account transfers are never a client payment. */
export const OWN_IDNO = "1023600000396";
/** «Напоминали DD.MM» only for a reminder of the last 60 days. */
export const REMINDER_RECENT_DAYS = 60;
/** Rows booked earlier than this (a long manual period) are old news: not told. */
export const PAYMENT_MAX_AGE_DAYS = 10;

const ZERO = 0.005;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface NewCreditRow {
  id: string;
  idno: string | null;
  name: string | null;
  amount: number;
  bookingDate: Date;
  /** After the auto-match: IGNORED = operational / set aside. */
  matchStatus?: string | null;
}

/** One party in the settlements report, AFTER the import (the new rows counted). */
export interface PartyBalance {
  name: string | null;
  /** + they owe us, − they overpaid / we owe them. */
  balance: number;
  /** Taxes, bank, own, people…: never a debtor. */
  service?: boolean;
}

export interface DebtorPayment {
  idno: string;
  name: string;
  /** In booking order; `day` = YYYY-MM-DD (Chișinău). */
  payments: Array<{ amount: number; day: string }>;
  paid: number;
  debtBefore: number;
  balanceAfter: number;
  /** YYYY-MM-DD of the newest reminder of the last 60 days, else null. */
  remindedDay: string | null;
}

export interface PickDebtorPaymentsInput {
  credits: readonly NewCreditRow[];
  balances: ReadonlyMap<string, PartyBalance>;
  /** Newest reminder per IDNO (ISO time or Date). */
  reminders: ReadonlyMap<string, string | Date>;
  /** Operational counterparties (acquiring, courier COD, director, own…). */
  ignoredIdnos: ReadonlySet<string>;
  now: Date;
  ownIdno?: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The new incoming rows worth telling about, grouped per client who owed us before them. */
export function pickDebtorPayments(input: PickDebtorPaymentsInput): DebtorPayment[] {
  const own = (input.ownIdno ?? OWN_IDNO).trim();
  const oldest = input.now.getTime() - PAYMENT_MAX_AGE_DAYS * DAY_MS;
  const byIdno = new Map<string, NewCreditRow[]>();
  const sorted = [...input.credits].sort((a, b) => a.bookingDate.getTime() - b.bookingDate.getTime());
  for (const c of sorted) {
    const idno = c.idno?.trim();
    if (!idno || idno === own || input.ignoredIdnos.has(idno)) continue;
    if (c.matchStatus === "IGNORED") continue;
    if (!(c.amount > ZERO)) continue;
    if (c.bookingDate.getTime() < oldest) continue;
    const list = byIdno.get(idno) ?? [];
    list.push(c);
    byIdno.set(idno, list);
  }

  const out: DebtorPayment[] = [];
  for (const [idno, rows] of byIdno) {
    const party = input.balances.get(idno);
    if (!party || party.service) continue;
    const paid = round2(rows.reduce((n, r) => n + r.amount, 0));
    const balanceAfter = round2(party.balance);
    const debtBefore = round2(balanceAfter + paid);
    if (debtBefore <= ZERO) continue;
    out.push({
      idno,
      name: party.name?.trim() || rows.find((r) => r.name?.trim())?.name?.trim() || idno,
      payments: rows.map((r) => ({ amount: round2(r.amount), day: dayKeyOf(r.bookingDate) })),
      paid,
      debtBefore,
      balanceAfter,
      remindedDay: recentReminderDay(input.reminders.get(idno), input.now),
    });
  }
  return out;
}

function recentReminderDay(at: string | Date | undefined, now: Date): string | null {
  if (!at) return null;
  const t = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(t.getTime())) return null;
  const age = now.getTime() - t.getTime();
  if (age < 0 || age > REMINDER_RECENT_DAYS * DAY_MS) return null;
  return dayKeyOf(t);
}

/** «28.12». */
function ddmm(day: string): string {
  const [, m, d] = day.split("-");
  return `${d}.${m}`;
}

/** «5 085» (the app's lei format without the word). */
function num(n: number): string {
  return formatMdlRu(n).replace(/ лей$/, "");
}

/** One line: «M-KARA TRANS — 660 лей (28.12). Напоминали 26.12. Долг закрыт.» */
export function debtorPaymentLine(p: DebtorPayment): string {
  const paid = p.payments.map((x) => `${formatMdlRu(x.amount)} (${ddmm(x.day)})`).join(" + ");
  const parts = [`${p.name} — ${paid}.`];
  if (p.remindedDay) parts.push(`Напоминали ${ddmm(p.remindedDay)}.`);
  if (Math.abs(p.balanceAfter) <= ZERO) parts.push("Долг закрыт.");
  else if (p.balanceAfter > 0) parts.push(`Осталось ${num(p.balanceAfter)}.`);
  else parts.push(`Долг был ${num(p.debtBefore)} → переплата ${num(-p.balanceAfter)}.`);
  return parts.join(" ");
}

export const DEBTOR_PAID_TITLE = "💰 Оплаты от должников";

/**
 * The whole message; null when there is nothing to tell. `html` = Telegram HTML (staff
 * alerts chat: names escaped, bold title); otherwise plain text (bookkeeping bot).
 */
export function formatDebtorPaidNotice(items: readonly DebtorPayment[], opts: { html: boolean }): string | null {
  if (items.length === 0) return null;
  const esc = opts.html ? escapeTelegramHtml : (s: string) => s;
  const title = opts.html ? `<b>${DEBTOR_PAID_TITLE}</b>` : DEBTOR_PAID_TITLE;
  return [title, ...items.map((p) => `• ${esc(debtorPaymentLine(p))}`)].join("\n");
}
