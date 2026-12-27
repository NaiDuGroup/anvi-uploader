/**
 * «📋 Должники» in the bookkeeping bot (pure): the client side of the ONE debt book
 * (`bookkeeping/debtBookLoad.ts → loadDebtBook`, the same response the admin «Бухгалтерия →
 * Клиенты» page reads) → one Telegram HTML message with three view buttons.
 *
 * Numbers are never recomputed here: the header is `clients` (`summarizeClients`: the big
 * «Нам должны» tile = current debt + its companies, «+ прошлые годы» / «+ не подписаны клиентом»
 * apart, «Просрочено» past the payment term), the list is the page's own filter
 * (`matchesClientFilter` «owe_us» / «overdue»), order (`sortDebtRows` by amount / by age) and row
 * amount (`mainAmount`). Reminder ages and pauses are the ones the page shows.
 */
import { mainAmount, matchesClientFilter, sortDebtRows, type ClientSummary, type DebtSide } from "@/lib/bookkeeping/debtBook";
import { reminderAgeDays, type LastReminder } from "@/lib/bookkeeping/reminders";
import type { SettlementRow } from "@/lib/settlements/types";
import { pluralRu } from "@/lib/settlements/plural";
import type { Button } from "./flow";

/** What the report needs from `DebtBookResponse` (tests pass a hand-made one). */
export interface DebtorsBook {
  rows: ReadonlyArray<SettlementRow & { side: DebtSide }>;
  clients: ClientSummary;
  paymentTermDays: number;
  reminders: Record<string, LastReminder>;
  paused: readonly string[];
}

export type DebtorsView = "sum" | "old" | "over";
export const DEBTORS_VIEWS: readonly DebtorsView[] = ["sum", "old", "over"];

const DATA_PREFIX = "dbt:";
/** Inline button data «dbt:sum» → the view; anything else → null. */
export function parseDebtorsData(data: string): DebtorsView | null {
  if (!data.startsWith(DATA_PREFIX)) return null;
  const v = data.slice(DATA_PREFIX.length);
  return (DEBTORS_VIEWS as readonly string[]).includes(v) ? (v as DebtorsView) : null;
}

export const DEBTORS_TOP = 15;
/** Telegram allows 4096; the client clips at 4000 — the report never gets there (HTML must not be cut). */
export const DEBTORS_MAX_LENGTH = 4000;
const NAME_MAX = 60;
const ZERO = 0.005;

export const DEBTORS_TEXT = {
  failed: "Не получилось загрузить долги, попробуйте ещё раз.",
  buttons: { sum: "По сумме", old: "Самые старые", over: "Только просроченные" } satisfies Record<DebtorsView, string>,
  title: { sum: "По сумме:", old: "Самые старые долги:", over: "Только просроченные:" } satisfies Record<DebtorsView, string>,
  empty: { sum: "Никто не должен 🎉", old: "Никто не должен 🎉", over: "Просроченных долгов нет 🎉" } satisfies Record<DebtorsView, string>,
  allLink: "Все должники",
};

/** Telegram HTML: only «&», «<», «>» need escaping in text. */
export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** «12 345,00» (Russian grouping, always two decimals). */
export function moneyRu(n: number): string {
  return new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .format(n)
    .replace(/[\u00a0\u202f]/g, " ");
}

const firms = (n: number) => `${n} ${pluralRu(n, "фирма", "фирмы", "фирм")}`;
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The page's list for the view, in the page's order. */
export function debtorRows(book: DebtorsBook, view: DebtorsView): SettlementRow[] {
  const clients = book.rows.filter((r) => r.side === "clients");
  const rows = clients.filter((r) => matchesClientFilter(r, view === "over" ? "overdue" : "owe_us"));
  return sortDebtRows(rows, view === "old" ? "age" : "amount");
}

/** «1. PRUT SRL — 12 345,00 · 45 дн. ⚠️ · напомнили 3 дн. назад» (escaped). */
export function debtorLine(i: number, r: SettlementRow, book: DebtorsBook, now: Date): string {
  const main = mainAmount(r);
  // A debt only from prior years / unsigned invoices: the current part is 0, show the whole balance.
  const amount = main > ZERO ? main : r.balance;
  const parts = [`${i}. ${escapeHtml(cut(r.name || r.idno, NAME_MAX))} — ${moneyRu(amount)}`];
  if (r.debtDays !== null) parts.push(`${r.debtDays} дн.${r.overdue > ZERO ? " ⚠️" : ""}`);
  else if (r.overdue > ZERO) parts.push("⚠️");
  if (r.overdue > ZERO && Math.abs(r.overdue - amount) >= ZERO) parts.push(`просрочено ${moneyRu(r.overdue)}`);
  const last = book.reminders[r.idno];
  if (last) {
    const d = reminderAgeDays(last, now);
    parts.push(d === 0 ? "напомнили сегодня" : `напомнили ${d} дн. назад`);
  }
  if (book.paused.includes(r.idno)) parts.push("на паузе");
  return parts.join(" · ");
}

export function debtorsButtons(view: DebtorsView): Button[][] {
  return [DEBTORS_VIEWS.map((v) => ({ text: `${v === view ? "✓ " : ""}${DEBTORS_TEXT.buttons[v]}`, data: `${DATA_PREFIX}${v}` }))];
}

export function debtorsUrl(adminOrigin: string, view: DebtorsView): string {
  return `${adminOrigin}/admin/bookkeeping/clients${view === "over" ? "?filter=overdue" : ""}`;
}

/** The whole message (Telegram HTML, ≤ {@link DEBTORS_MAX_LENGTH}) and its view buttons. */
export function debtorsMessage(
  book: DebtorsBook,
  view: DebtorsView,
  opts: { now: Date; adminOrigin: string },
): { text: string; buttons: Button[][] } {
  const c = book.clients;
  const head = [`📋 <b>Нам должны: ${moneyRu(c.oweUsCurrent)} лей · ${firms(c.oweUsCurrentCount)}</b>`];
  const extras = [
    c.oweUsPrior > ZERO ? `+ прошлые годы: ${moneyRu(c.oweUsPrior)}` : null,
    c.oweUsUnsigned > ZERO ? `+ не подписаны клиентом: ${moneyRu(c.oweUsUnsigned)}` : null,
  ].filter(Boolean);
  if (extras.length) head.push(extras.join(" · "));
  head.push(`Просрочено (дольше ${book.paymentTermDays} дн.): ${moneyRu(c.overdue)} лей · ${firms(c.overdueCount)}`);

  const rows = debtorRows(book, view);
  const link = `<a href="${escapeHtml(debtorsUrl(opts.adminOrigin, view))}">${DEBTORS_TEXT.allLink}</a>`;
  const build = (shown: number): string => {
    const body: string[] = [];
    if (rows.length === 0) body.push(DEBTORS_TEXT.empty[view]);
    else {
      body.push(`<b>${DEBTORS_TEXT.title[view]}</b>`);
      rows.slice(0, shown).forEach((r, i) => body.push(debtorLine(i + 1, r, book, opts.now)));
      if (rows.length > shown) body.push(`… и ещё ${firms(rows.length - shown)}`);
    }
    return [...head, "", ...body, "", link].join("\n");
  };
  let shown = Math.min(DEBTORS_TOP, rows.length);
  let text = build(shown);
  while (text.length > DEBTORS_MAX_LENGTH && shown > 0) text = build(--shown);
  return { text, buttons: debtorsButtons(view) };
}
