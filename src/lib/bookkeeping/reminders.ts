/**
 * «Напоминания о долгах» (bookkeeping stage 2): the pure part.
 *
 * - Who is due for a reminder (the interval rule, paused companies).
 * - Moldovan phone numbers for WhatsApp / Viber, e-mail lists.
 * - The overdue invoices of a debtor, from the SAME FIFO run as the debt book
 *   (`computeSettlements` → `openSales`; nothing is re-derived here).
 * - The message text in RU / RO.
 *
 * No Prisma, no React: used by the API, the dialog and unit tests alike.
 */
import { chisinauDaysSince } from "@/lib/settlements/debtAge";
import { daysPastTerm, dueDateOf } from "@/lib/settlements/paymentTerm";
import { dayKeyOf } from "@/lib/shop/report/period";

// ─── Channels, languages, settings ─────────────────────────────────────────

export const REMINDER_CHANNELS = ["email", "whatsapp", "viber", "copy"] as const;
export type ReminderChannel = (typeof REMINDER_CHANNELS)[number];

export function isReminderChannel(v: unknown): v is ReminderChannel {
  return typeof v === "string" && (REMINDER_CHANNELS as readonly string[]).includes(v);
}

export const REMINDER_LANGS = ["ru", "ro"] as const;
export type ReminderLang = (typeof REMINDER_LANGS)[number];

export function isReminderLang(v: unknown): v is ReminderLang {
  return v === "ru" || v === "ro";
}

export const DEFAULT_REMINDER_INTERVAL_DAYS = 7;
export const MAX_REMINDER_INTERVAL_DAYS = 90;
/** The editable message is the only text the browser sends; longer is refused. */
export const REMINDER_TEXT_MAX = 4000;
export const MAX_REMINDER_EMAILS = 5;
export const SENDER_NAME_MAX = 80;
/** A second e-mail to the same company within this window needs a confirmation. */
export const EMAIL_REPEAT_GUARD_MS = 60 * 60 * 1000;

export interface ReminderSettings {
  intervalDays: number;
  defaultLang: ReminderLang;
  /** null = company profile name. */
  senderName: string | null;
}

export function normalizeIntervalDays(raw: unknown): number {
  const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_REMINDER_INTERVAL_DAYS
    ? n
    : DEFAULT_REMINDER_INTERVAL_DAYS;
}

/** Strips characters that would break an e-mail «From» header; empty → null. */
export function cleanSenderName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.replace(/[<>"\r\n\t]/g, " ").replace(/\s+/g, " ").trim().slice(0, SENDER_NAME_MAX);
  return s || null;
}

export function normalizeReminderSettings(raw: {
  reminderIntervalDays?: unknown;
  reminderDefaultLang?: unknown;
  reminderSenderName?: unknown;
} | null | undefined): ReminderSettings {
  return {
    intervalDays: normalizeIntervalDays(raw?.reminderIntervalDays),
    defaultLang: isReminderLang(raw?.reminderDefaultLang) ? raw!.reminderDefaultLang : "ru",
    senderName: cleanSenderName(raw?.reminderSenderName),
  };
}

// ─── Phones and e-mails ─────────────────────────────────────────────────────

/**
 * Phone → digits with the country code, for wa.me / viber links; null when it
 * is not a usable number. Moldova: `0XX XXX XXX`, `XX XXX XXX`, `+373 …`,
 * `00373 …` and the common `+373 0XX …` all become `373XXXXXXXX`. Other
 * international numbers (`+40…`, `+7…`) keep their digits.
 */
export function normalizeMdPhone(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Letters mean it is not a phone (an e-mail or a note pasted by mistake).
  if (/[a-zа-яăâîșşțţ@]/i.test(trimmed)) return null;
  let d = trimmed.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 9 && d.startsWith("0")) d = `373${d.slice(1)}`;
  else if (d.length === 8 && /^[2-9]/.test(d)) d = `373${d}`;
  else if (d.length === 12 && d.startsWith("3730")) d = `373${d.slice(4)}`;
  if (d.startsWith("373")) return d.length === 11 && /^373[2-9]/.test(d) ? d : null;
  if (d.startsWith("0")) return null;
  return d.length >= 10 && d.length <= 15 ? d : null;
}

/** `37379545631` → `+373 79 545 631`; other numbers get a `+`. */
export function formatReminderPhone(digits: string): string {
  if (digits.length === 11 && digits.startsWith("373")) {
    return `+373 ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
  }
  return `+${digits}`;
}

const EMAIL_RE = /^[^\s@,;<>()"]+@[^\s@,;<>()"]+\.[^\s@,;<>()"]{2,}$/;

/** Free text or a list → valid lower-case addresses (deduplicated) + what did not look like one. */
export function parseEmails(input: string | readonly string[] | null | undefined): { emails: string[]; invalid: string[] } {
  const parts = (Array.isArray(input) ? input : typeof input === "string" ? [input] : [])
    .flatMap((s) => String(s).split(/[\s,;]+/))
    .map((s) => s.trim().replace(/^mailto:/i, ""))
    .filter(Boolean);
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const p of parts) {
    const e = p.toLowerCase();
    if (e.length > 120 || !EMAIL_RE.test(e)) {
      invalid.push(p);
      continue;
    }
    if (!emails.includes(e)) emails.push(e);
  }
  return { emails, invalid };
}

export function whatsappReminderHref(phoneDigits: string, text: string): string {
  return `https://wa.me/${phoneDigits}?text=${encodeURIComponent(text)}`;
}

/** Viber cannot prefill text reliably: the dialog copies it to the clipboard first. */
export function viberReminderHref(phoneDigits: string): string {
  return `viber://chat?number=%2B${phoneDigits}`;
}

// ─── Contact suggestions (StudioCustomer rows with the same IDNO) ───────────

export interface ContactSource {
  email: string | null;
  phone: string | null;
  personName: string | null;
}

export interface ContactSuggestions {
  emails: string[];
  phones: string[];
  names: string[];
}

export function contactSuggestions(sources: readonly ContactSource[]): ContactSuggestions {
  const emails: string[] = [];
  const phones: string[] = [];
  const names: string[] = [];
  for (const s of sources) {
    for (const e of parseEmails(s.email ?? "").emails) if (!emails.includes(e)) emails.push(e);
    const p = normalizeMdPhone(s.phone);
    if (p && !phones.includes(p)) phones.push(p);
    const n = s.personName?.trim();
    if (n && !names.includes(n)) names.push(n);
  }
  return { emails: emails.slice(0, MAX_REMINDER_EMAILS), phones: phones.slice(0, 5), names: names.slice(0, 5) };
}

// ─── Reminder state ─────────────────────────────────────────────────────────

export interface LastReminder {
  /** ISO time. */
  at: string;
  channel: ReminderChannel;
  by: string | null;
}

/** Journal rows (newest first or any order) → newest successful reminder per IDNO. */
export function pickLastReminders(
  rows: ReadonlyArray<{ counterpartyIdno: string | null; at: Date; userName: string | null; details: unknown }>,
): Map<string, LastReminder> {
  const out = new Map<string, LastReminder>();
  for (const r of rows) {
    if (!r.counterpartyIdno) continue;
    const prev = out.get(r.counterpartyIdno);
    if (prev && new Date(prev.at).getTime() >= r.at.getTime()) continue;
    const d = r.details && typeof r.details === "object" ? (r.details as Record<string, unknown>) : {};
    out.set(r.counterpartyIdno, {
      at: r.at.toISOString(),
      channel: isReminderChannel(d.channel) ? d.channel : "copy",
      by: r.userName,
    });
  }
  return out;
}

/** Chișinău calendar days since the reminder (0 = today). */
export function reminderAgeDays(last: Pick<LastReminder, "at">, now: Date): number {
  return chisinauDaysSince(new Date(last.at), now);
}

/** Never reminded, or reminded `intervalDays` or more calendar days ago. */
export function isReminderDue(last: Pick<LastReminder, "at"> | null | undefined, now: Date, intervalDays: number): boolean {
  return !last || reminderAgeDays(last, now) >= intervalDays;
}

export interface ReminderSplit<T> {
  /** Never reminded or the interval has passed (the list to work through). */
  due: T[];
  /** Reminded within the interval («Уже напомнили»). */
  recent: T[];
  /** On pause: left out of both. */
  paused: number;
}

/** Keeps the input order inside each group. */
export function splitByReminder<T extends { idno: string }>(
  items: readonly T[],
  ctx: { last: ReadonlyMap<string, LastReminder>; paused: ReadonlySet<string>; now: Date; intervalDays: number },
): ReminderSplit<T> {
  const out: ReminderSplit<T> = { due: [], recent: [], paused: 0 };
  for (const i of items) {
    if (ctx.paused.has(i.idno)) {
      out.paused += 1;
      continue;
    }
    (isReminderDue(ctx.last.get(i.idno), ctx.now, ctx.intervalDays) ? out.due : out.recent).push(i);
  }
  return out;
}

// ─── Facts: what the debtor owes, by invoice ─────────────────────────────────

/** Open sales document as `computeSettlements` leaves it (amounts in cents). */
export interface OpenSalesDoc {
  date: Date;
  remainder: number;
  amount: number;
  opening: boolean;
  document?: string;
  /** Before «Дата начала учёта». */
  prior?: boolean;
  /** e-Factura status 7: not signed by the buyer. */
  unsigned?: boolean;
  /** Looks like a duplicate invoice: never listed in a reminder. */
  duplicate?: boolean;
}

export interface ReminderInvoice {
  /** Invoice number; null for a carried-over opening balance. */
  document: string | null;
  /** Chișinău day `YYYY-MM-DD`. */
  date: string;
  /** Whole document, MDL. */
  amount: number;
  /** Unpaid part, MDL. */
  remainder: number;
  opening: boolean;
  /** Not signed by the buyer in e-Factura (shown with a chip in the dialog). */
  unsigned?: boolean;
  /** Days past the payment term; null when not yet due. */
  daysOverdue: number | null;
  /** Due day `YYYY-MM-DD`. */
  dueDate: string;
}

export interface ReminderFacts {
  idno: string;
  name: string;
  /** Balance (they owe us) without invoices that look like duplicates, MDL. */
  balance: number;
  /** Sum of the overdue documents listed below, MDL. */
  overdue: number;
  termDays: number;
  /** Overdue documents, oldest first. */
  invoices: ReminderInvoice[];
  /** Open documents not yet due. */
  notDue: { count: number; total: number };
}

const cents = (n: number): number => Math.round(n * 100);

/**
 * The debtor's open documents split by the payment term. `row` is the debt
 * book row (balance); `open` the remainders behind it. Invoices that look like
 * duplicates («аннулировать в e-Factura») are never asked for: they are left
 * out of the list and of the balance in the text.
 */
export function reminderFacts(input: {
  row: { idno: string; name: string; balance: number; overdue: number };
  open: readonly OpenSalesDoc[];
  now: Date;
  termDays: number;
}): ReminderFacts {
  const invoices: ReminderInvoice[] = [];
  let notDueCount = 0;
  let notDueCents = 0;
  let overdueCents = 0;
  let duplicateCents = 0;
  const sorted = [...input.open].sort((a, b) => a.date.getTime() - b.date.getTime());
  for (const o of sorted) {
    if (o.remainder <= 0) continue;
    if (o.duplicate) {
      duplicateCents += o.remainder;
      continue;
    }
    const days = chisinauDaysSince(o.date, input.now);
    const past = daysPastTerm(days, input.termDays);
    if (past === null) {
      notDueCount += 1;
      notDueCents += o.remainder;
      continue;
    }
    invoices.push({
      document: o.opening ? null : o.document?.trim() || null,
      date: dayKeyOf(o.date),
      amount: o.amount / 100,
      remainder: o.remainder / 100,
      opening: o.opening,
      ...(o.unsigned ? { unsigned: true } : {}),
      daysOverdue: past,
      dueDate: dayKeyOf(dueDateOf(o.date, input.termDays)),
    });
    overdueCents += o.remainder;
  }
  return {
    idno: input.row.idno,
    name: input.row.name,
    balance: (cents(input.row.balance) - duplicateCents) / 100,
    overdue: overdueCents / 100,
    termDays: input.termDays,
    invoices,
    notDue: { count: notDueCount, total: notDueCents / 100 },
  };
}

/** Same numbers (to the cent)? The send API refuses a text built from stale figures. */
export function sameFigures(a: { balance: number; overdue: number }, b: { balance: number; overdue: number }): boolean {
  return cents(a.balance) === cents(b.balance) && cents(a.overdue) === cents(b.overdue);
}

// ─── Message ────────────────────────────────────────────────────────────────

/** `1234.5` → `1 234,50 MDL` (plain spaces: the text goes to WhatsApp / Viber / e-mail as is). */
export function formatMdl(n: number): string {
  const c = Math.round(Math.abs(n) * 100);
  const whole = Math.floor(c / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const frac = (c % 100).toString().padStart(2, "0");
  return `${n < 0 && c > 0 ? "−" : ""}${whole},${frac} MDL`;
}

/** `YYYY-MM-DD` → `DD.MM.YYYY`. */
export function formatDay(day: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(day) ? `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}` : day;
}

export interface ReminderBank {
  name: string;
  fiscalCode: string;
  iban: string;
  bankName: string;
}

export interface ReminderStudio {
  phones: string[];
  email: string | null;
}

export interface ReminderMessageInput {
  lang: ReminderLang;
  facts: ReminderFacts;
  bank: ReminderBank;
  studio: ReminderStudio;
  senderName: string;
  contactName?: string | null;
}

const ruDays = (n: number): string => {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} день`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} дня`;
  return `${n} дней`;
};
const roDays = (n: number): string => (n === 1 ? "1 zi" : n % 100 >= 20 || n % 100 === 0 ? `${n} de zile` : `${n} zile`);
const ruInvoices = (n: number): string => {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} счёт`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} счёта`;
  return `${n} счетов`;
};
const roInvoices = (n: number): string =>
  n === 1 ? "1 factură" : n % 100 >= 20 || n % 100 === 0 ? `${n} de facturi` : `${n} facturi`;

interface MessageWords {
  hello: (name: string | null) => string;
  intro: (company: string, idno: string, balance: string, overdue: string | null) => string;
  listTitle: (term: number) => string;
  invoice: (doc: string | null, date: string) => string;
  opening: (date: string) => string;
  left: (remainder: string, amount: string) => string;
  late: (days: number) => string;
  notDue: (count: number, total: string) => string;
  payTo: string;
  purpose: string;
  alreadyPaid: string;
  questions: (contacts: string) => string;
  bye: string;
  subject: (sender: string) => string;
  actLine: (from: string, to: string) => string;
}

const WORDS: Record<ReminderLang, MessageWords> = {
  ru: {
    hello: (n) => (n ? `Здравствуйте, ${n}!` : "Здравствуйте!"),
    intro: (c, idno, b, o) =>
      `Напоминаем, что по нашим данным за ${c} (IDNO ${idno}) числится задолженность ${b}` +
      (o ? `, из них с истёкшим сроком оплаты — ${o}.` : "."),
    listTitle: (t) => `Неоплаченные счета (срок оплаты ${ruDays(t)}):`,
    invoice: (doc, date) => (doc ? `№ ${doc} от ${date}` : `Счёт от ${date}`),
    opening: (date) => `Остаток долга на ${date}`,
    left: (r, a) => `осталось ${r} из ${a}`,
    late: (d) => `просрочено ${ruDays(d)}`,
    notDue: (n, t) => `Ещё ${ruInvoices(n)} на ${t} — срок оплаты пока не наступил.`,
    payTo: "Просим оплатить по реквизитам:",
    purpose: "В назначении платежа, пожалуйста, укажите номера счетов.",
    alreadyPaid: "Если вы уже оплатили — спасибо! Пришлите, пожалуйста, платёжное поручение, и мы сверим расчёты.",
    questions: (c) => `По всем вопросам: ${c}.`,
    bye: "С уважением,",
    subject: (s) => `${s} — акт сверки и напоминание об оплате`,
    actLine: (f, t) => `Во вложении — акт сверки взаиморасчётов за период с ${f} по ${t}.`,
  },
  ro: {
    hello: (n) => (n ? `Bună ziua, ${n}!` : "Bună ziua!"),
    intro: (c, idno, b, o) =>
      `Vă reamintim că, potrivit datelor noastre, ${c} (IDNO ${idno}) are o datorie de ${b}` +
      (o ? `, din care cu termenul de plată depășit — ${o}.` : "."),
    listTitle: (t) => `Facturi neachitate (termen de plată ${roDays(t)}):`,
    invoice: (doc, date) => (doc ? `Nr. ${doc} din ${date}` : `Factura din ${date}`),
    opening: (date) => `Sold datorie la ${date}`,
    left: (r, a) => `rămas ${r} din ${a}`,
    late: (d) => `întârziere ${roDays(d)}`,
    notDue: (n, t) => `Încă ${roInvoices(n)} în sumă de ${t} — termenul de plată nu a expirat.`,
    payTo: "Vă rugăm să efectuați plata conform rechizitelor:",
    purpose: "În destinația plății indicați, vă rugăm, numerele facturilor.",
    alreadyPaid: "Dacă ați achitat deja — vă mulțumim! Vă rugăm să ne trimiteți ordinul de plată, ca să verificăm decontările.",
    questions: (c) => `Pentru orice întrebări: ${c}.`,
    bye: "Cu stimă,",
    subject: (s) => `${s} — act de verificare și memento de plată`,
    actLine: (f, t) => `În anexă — actul de verificare a decontărilor pentru perioada ${f} – ${t}.`,
  },
};

/** Default message (the admin edits it before sending). */
export function buildReminderText(input: ReminderMessageInput): string {
  const W = WORDS[input.lang];
  const f = input.facts;
  const lines: string[] = [];
  lines.push(W.hello(input.contactName?.trim() || null), "");
  const overdueText = f.overdue > 0.005 && cents(f.overdue) !== cents(f.balance) ? formatMdl(f.overdue) : null;
  lines.push(W.intro(f.name, f.idno, formatMdl(f.balance), overdueText), "");
  if (f.invoices.length > 0) {
    lines.push(W.listTitle(f.termDays));
    for (const i of f.invoices) {
      const head = i.opening ? W.opening(formatDay(i.date)) : W.invoice(i.document, formatDay(i.date));
      const sum = cents(i.remainder) < cents(i.amount) ? W.left(formatMdl(i.remainder), formatMdl(i.amount)) : formatMdl(i.remainder);
      lines.push(`• ${head} — ${sum}${i.daysOverdue !== null ? `, ${W.late(i.daysOverdue)}` : ""}`);
    }
    if (f.notDue.count > 0) lines.push(W.notDue(f.notDue.count, formatMdl(f.notDue.total)));
    lines.push("");
  }
  const b = input.bank;
  lines.push(W.payTo);
  lines.push(
    [b.name, b.fiscalCode ? `IDNO ${b.fiscalCode}` : null, b.iban ? `IBAN ${b.iban}` : null, b.bankName || null]
      .filter(Boolean)
      .join(", "),
  );
  lines.push(W.purpose, "");
  lines.push(W.alreadyPaid);
  const contacts = [...input.studio.phones.map(formatReminderPhone), input.studio.email].filter(Boolean).join(", ");
  if (contacts) lines.push(W.questions(contacts));
  lines.push("", W.bye, input.senderName);
  return lines.join("\n");
}

export function buildReminderSubject(lang: ReminderLang, senderName: string): string {
  return WORDS[lang].subject(senderName);
}

/** Line the server appends to the e-mail (the act is attached there only). */
export function buildActLine(lang: ReminderLang, fromDay: string, toDay: string): string {
  return WORDS[lang].actLine(formatDay(fromDay), formatDay(toDay));
}

/** Text from the browser: trimmed, CR LF → LF, control characters out; null when empty or too long. */
export function cleanReminderText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim();
  if (!s || s.length > REMINDER_TEXT_MAX) return null;
  return s;
}
