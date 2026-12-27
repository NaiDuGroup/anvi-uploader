/**
 * Bookkeeping Telegram bot («Из Telegram») — shared types and the entry summary (pure; safe
 * for client components and unit tests). See docs/telegram-book-bot.md.
 */
import type { PaperVatMode } from "@/lib/purchasing/paperInvoiceCore";

/**
 * Kinds: the three of stage 1 + `purchase_note` («🛒 Купил» before the invoice exists; waits for
 * it, never reviewed itself) + `invoice_ask` (the bot's question about a new supplier invoice).
 */
export const TG_KINDS = ["paper_invoice", "client_paid", "purchase_paid", "purchase_note", "invoice_ask"] as const;
export type TgKind = (typeof TG_KINDS)[number];

/** + `waiting_invoice` (a note), `asking` / `answered` (a bot question). */
export const TG_STATUSES = [
  "draft",
  "pending",
  "processing",
  "confirmed",
  "rejected",
  "cancelled",
  "waiting_invoice",
  "asking",
  "answered",
] as const;
export type TgStatus = (typeof TG_STATUSES)[number];

export function isTgKind(v: unknown): v is TgKind {
  return typeof v === "string" && (TG_KINDS as readonly string[]).includes(v);
}

/**
 * Where the money for a purchase came from (asked on every purchase). `transfer` = «Нужно
 * перечисление»: nothing is paid yet, «Верно» only marks the invoice for «К оплате».
 */
export type TgPaySource = "firm_card" | "own" | "till" | "transfer";
export const TG_PAY_SOURCES: readonly TgPaySource[] = ["firm_card", "till", "own", "transfer"];

export function isTgPaySource(v: unknown): v is TgPaySource {
  return typeof v === "string" && (TG_PAY_SOURCES as readonly string[]).includes(v);
}

/** «Не спрашивать про поставщика»: not a purchase at all, or always paid by a bank transfer. */
export type TgMuteMode = "not_purchase" | "always_transfer";
/** Cash source of a paper invoice paid in cash (CASH_SOURCES minus «unknown»). */
export type TgCashSource = "till" | "owner" | "staff";

/**
 * Fields of an entry (`telegram_book_entries.data`). One flat object: each kind uses its part.
 * - paper_invoice: supplier*, number, issueDate, totalAmount, payment (+ cashSource), vatMode;
 * - client_paid: fiscalInvoiceId + snapshot (invoiceNumber, buyerName, buyerIdno, amount), method, noBon;
 * - purchase_paid: paySource, supplier*, purchaseInvoiceId + snapshot (invoiceNumber, amount, issueDate)
 *   OR noInvoice = true + number / issueDate / amount (then «Верно» enters a paid paper invoice), paidDay.
 */
export interface TgData {
  supplierIdno?: string;
  supplierName?: string;
  number?: string;
  /** YYYY-MM-DD. */
  issueDate?: string;
  totalAmount?: number;
  payment?: "unpaid" | "cash" | "card";
  cashSource?: TgCashSource;
  vatMode?: PaperVatMode;

  fiscalInvoiceId?: string;
  invoiceNumber?: string;
  buyerName?: string;
  buyerIdno?: string;
  amount?: number;
  method?: "cash" | "card";
  noBon?: boolean;
  /** client_paid: an unlinked bank transfer of the buyer looked like this invoice's payment when it was picked. */
  bankPaidHint?: { amount: number; day: string };

  paySource?: TgPaySource;
  purchaseInvoiceId?: string;
  noInvoice?: boolean;
  /** YYYY-MM-DD (Chișinău) — the day the purchase was paid. */
  paidDay?: string;

  /** Sender is the owner (from the allow-list): «свои деньги» = owner, else staff. */
  senderIsOwner?: boolean;
  /** Telegram album id of the last photo (album photos join silently). */
  mediaGroupId?: string;
  /** The album already told «Больше 10 фото не помещается» (told once per album). */
  overflowAlbum?: string;
  /** Message id of the summary sent in the chat (edited when album photos join after it). */
  summaryMessageId?: number;

  // ── Stage 2 ──
  /** «🛒 Купил» flow (supplier → invoice → how paid → photo); stage-1 purchase drafts lack it. */
  bought?: boolean;
  /** «🔎 Другой» pressed: the supplier is typed. */
  supplierSearch?: boolean;
  /** «Фактуры ещё нет»: the entry is a `purchase_note` waiting for the invoice. */
  noInvoiceYet?: boolean;
  /** «Без фото». */
  noPhoto?: boolean;
  /** Bot question this entry answers (`invoice_ask` id). */
  askId?: string;
  /** Who pressed «✅ Да» on «Похоже, это покупка …» (a note became this purchase). */
  confirmedByName?: string;

  /** invoice_ask: the matched note (`purchase_note` waiting for this invoice), if any. */
  noteId?: string;
  /** invoice_ask: «Нет, другое» pressed on the note match. */
  noteRejected?: boolean;
  /** invoice_ask: the text of the question (the answer is appended to it). */
  askText?: string;
  /** invoice_ask: who pressed «🙋 Я покупал» (the following buttons are his). */
  answeringUserId?: string;
  answeringName?: string;
  /** invoice_ask: ISO time of «🙋 Я покупал» / the payment way picked (2 h later the question reopens). */
  answeringAt?: string;
  /** invoice_ask: how it was answered. */
  answer?: "note" | "bought" | "not_purchase" | "always_transfer";
  answeredByName?: string;
  /** invoice_ask «Больше не спрашивать?»: what was answered (a second press gets «Уже ответили»). */
  muteAnswer?: "mute" | "keep";

  // ── «Верно» results ──
  /** purchase_paid «Нужно перечисление» on an invoice already in a maib payment order: no mark was put. */
  inPaymentOrder?: string;
  /** purchase_paid «Карта фирмы»: the card debits of the bank statement the invoice was linked to. */
  cardLinks?: TgCardLink[];
  /** purchase_paid «Карта фирмы» confirmed without a statement row («Отметить без выписки»: receipt mark). */
  cardMarkedWithoutStatement?: boolean;
}

/** One link «Карта фирмы» → card debit (confirmed supplier payment allocation). */
export interface TgCardLink {
  bankTransactionId: string;
  /** Linked to the invoice, MDL. */
  amount: number;
  /** Card date (YYYY-MM-DD). */
  day: string;
  merchant: string;
  /** The whole card debit, MDL. */
  cardAmount: number;
}

/** A card debit of the statement offered for a «Карта фирмы» entry. */
export interface TgCardCandidate {
  id: string;
  /** Card date from the purpose (YYYY-MM-DD). */
  day: string;
  /** Booking day of the statement row. */
  bookingDay: string;
  amount: number;
  /** Not linked to any invoice yet, MDL. */
  left: number;
  merchant: string;
  /** Not attributed to any supplier yet: picking it remembers the merchant as this supplier. */
  remember: boolean;
}

export interface TgCardCandidates {
  invoice: { id: string; document: string; supplierIdno: string; supplierName: string | null; total: number; left: number };
  window: { from: string; to: string };
  /** Already fully linked to payments (e.g. the auto-match did it): «Верно» only closes the entry. */
  alreadyPaid: boolean;
  candidates: TgCardCandidate[];
  /** A paper invoice paid by card: «Верно» enters it unpaid and links it to the chosen rows. */
  paper?: boolean;
}

/** «processing» older than this = the «Верно» was cut off (crash, timeout): pending again. */
export const PROCESSING_STALE_MS = 5 * 60 * 1000;

/** A «processing» entry whose «Верно» was cut off (no change for {@link PROCESSING_STALE_MS}). */
export function isStaleProcessing(row: { status: string; updatedAt: Date }, now: Date = new Date()): boolean {
  return row.status === "processing" && now.getTime() - row.updatedAt.getTime() > PROCESSING_STALE_MS;
}

/** Telegram group / supergroup ids are negative; private chat ids are the user's (positive) id. */
export function isGroupChatId(chatId: string | number): boolean {
  return String(chatId).trim().startsWith("-");
}

/**
 * «Виталий, что это?» — a bot message in the group starts with the sender's name. The first
 * letter is lowered only for an ordinary word («Что» → «что», but «IDNO», «EBN…», «✅» stay).
 */
export function addressRu(name: string, text: string): string {
  const first = text.charAt(0);
  const second = text.charAt(1);
  const lower = first !== first.toLowerCase() && second !== "" && second === second.toLowerCase() && second !== second.toUpperCase();
  return `${name}, ${lower ? first.toLowerCase() + text.slice(1) : text}`;
}

/** «1 234,50 лей» (Russian grouping, no trailing zeros). */
export function formatLei(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const s = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n);
  return `${s.replace(/[\u00a0\u202f]/g, " ")} лей`;
}

/** «2026-12-26» → «26.12.2026». */
export function dayRu(day: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day ?? "");
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "—";
}

export const KIND_TITLE_RU: Record<TgKind, string> = {
  paper_invoice: "Накладная поставщика",
  client_paid: "Клиент заплатил",
  purchase_paid: "Мы оплатили покупку",
  purchase_note: "Купил (фактуры ещё нет)",
  invoice_ask: "Вопрос бота о фактуре",
};

export const PAY_SOURCE_RU: Record<TgPaySource, string> = {
  firm_card: "Карта фирмы",
  own: "Свои деньги",
  till: "Касса",
  transfer: "Нужно перечисление",
};

/** «как платили» inside a sentence: «покупка у X, картой фирмы». */
export const PAY_SOURCE_LOWER_RU: Record<TgPaySource, string> = {
  firm_card: "картой фирмы",
  own: "своими деньгами",
  till: "наличными из кассы",
  transfer: "нужно перечисление",
};

export function paperPaymentRu(d: TgData, senderName: string): string {
  if (d.payment === "card") return "картой фирмы";
  if (d.payment === "cash") {
    if (d.cashSource === "till") return "наличными из кассы";
    if (d.cashSource === "owner") return "своими деньгами (владелец)";
    return `своими деньгами (${senderName})`;
  }
  return "не оплачена";
}

/** Summary lines of an entry (bot summary, owner notification, Russian). */
export function summaryLinesRu(kind: TgKind | null, d: TgData, senderName: string, photos: number): string[] {
  const out: string[] = [];
  if (kind === "paper_invoice") {
    out.push(`Поставщик: ${d.supplierName ?? "—"}${d.supplierIdno ? ` (IDNO ${d.supplierIdno})` : ""}`);
    out.push(`Сумма: ${formatLei(d.totalAmount)}`);
    out.push(`Номер: ${d.number ?? "—"}`);
    out.push(`Дата: ${dayRu(d.issueDate)}`);
    out.push(`Оплата: ${paperPaymentRu(d, senderName)}`);
  } else if (kind === "client_paid") {
    out.push(`Фактура: ${d.invoiceNumber ?? "—"}`);
    out.push(`Клиент: ${d.buyerName ?? "—"}${d.buyerIdno ? ` (IDNO ${d.buyerIdno})` : ""}`);
    out.push(`Сумма: ${formatLei(d.amount)}`);
    out.push(`Оплата: ${d.method === "card" ? "картой" : d.method === "cash" ? "наличными" : "—"}`);
    out.push(`Бон фискальный: ${d.noBon ? "без бона" : "есть фото"}`);
    if (d.bankPaidHint) out.push(`⚠️ Похоже, уже оплачена по банку: перевод ${formatLei(d.bankPaidHint.amount)} от ${dayRu(d.bankPaidHint.day)}`);
  } else if ((kind === "purchase_paid" && d.bought) || kind === "purchase_note") {
    // «🛒 Купил»: no number / sum / date questions — the invoice comes later (or was picked).
    out.push(`Поставщик: ${d.supplierName ?? "—"}${d.supplierIdno ? ` (IDNO ${d.supplierIdno})` : ""}`);
    if (kind === "purchase_note" || d.noInvoiceYet) out.push("Фактуры ещё нет — спрошу в группе, когда придёт");
    else out.push(`Фактура: ${d.invoiceNumber ?? "—"}${d.issueDate ? ` от ${dayRu(d.issueDate)}` : ""} · ${formatLei(d.amount)}`);
    out.push(`Как платили: ${d.paySource ? PAY_SOURCE_RU[d.paySource] : "—"}${d.paySource === "own" ? ` (${senderName})` : ""}`);
  } else if (kind === "purchase_paid") {
    out.push(`Чем платили: ${d.paySource ? PAY_SOURCE_RU[d.paySource] : "—"}${d.paySource === "own" ? ` (${senderName})` : ""}`);
    out.push(`Поставщик: ${d.supplierName ?? "—"}${d.supplierIdno ? ` (IDNO ${d.supplierIdno})` : ""}`);
    if (d.noInvoice) {
      out.push("Накладной в программе нет — будет добавлена бумажная накладная");
      out.push(`Номер: ${d.number ?? "—"}`);
      out.push(`Дата: ${dayRu(d.issueDate)}`);
    } else {
      out.push(`Накладная: ${d.invoiceNumber ?? "—"}${d.issueDate ? ` от ${dayRu(d.issueDate)}` : ""}`);
    }
    out.push(`Сумма: ${formatLei(d.amount)}`);
    out.push(`Оплачено: ${dayRu(d.paidDay)}`);
  }
  out.push(`Фото: ${photos}`);
  return out;
}

/** One line for the «✅ Проверено» / «❌ Отклонено» message and the admin list. */
export function shortSummaryRu(kind: TgKind | null, d: TgData): string {
  if (kind === "paper_invoice") return `накладная ${d.number ?? ""} · ${d.supplierName ?? ""} · ${formatLei(d.totalAmount)}`;
  if (kind === "client_paid") return `${d.invoiceNumber ?? "фактура"} · ${d.buyerName ?? ""} · ${formatLei(d.amount)}`;
  if (kind === "purchase_paid" && d.paySource === "transfer") {
    return `нужно перечисление ${d.supplierName ?? ""} · ${d.invoiceNumber ?? ""} · ${formatLei(d.amount)}`;
  }
  if (kind === "purchase_paid") {
    return `оплата ${d.supplierName ?? ""} · ${d.noInvoice ? d.number ?? "" : d.invoiceNumber ?? ""} · ${formatLei(d.amount)}`;
  }
  if (kind === "purchase_note") {
    return `покупка ${d.supplierName ?? ""} · ${d.paySource ? PAY_SOURCE_LOWER_RU[d.paySource] : ""}`;
  }
  if (kind === "invoice_ask") return `вопрос: ${d.supplierName ?? ""} · ${d.invoiceNumber ?? ""} · ${formatLei(d.amount)}`;
  return "запись";
}

/** What the admin page gets for one entry. */
export interface TgEntryDto {
  id: string;
  kind: TgKind | null;
  status: TgStatus;
  senderName: string;
  telegramUserId: string;
  createdAt: string;
  submittedAt: string | null;
  data: TgData;
  photoKeys: string[];
  resultRef: string | null;
  error: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  rejectReason: string | null;
  /** Pending purchase of an invoice that a maib payment order is paying meanwhile. */
  paymentOrder?: { documentNumber: string; status: string } | null;
  /** A «processing» left by a cut-off «Верно» (> 5 min): shown as pending with «прошлое подтверждение оборвалось». */
  staleProcessing?: boolean;
  /** «Клиент заплатил»: an unlinked bank transfer of the buyer looks like it paid this invoice already. */
  bankPaid?: { amount: number; day: string } | null;
}

/** A new invoice the bot will ask about on a next run. */
export interface TgWaitingAsk {
  id: string;
  supplierIdno: string;
  supplierName: string | null;
  document: string;
  amount: number | null;
  /** YYYY-MM-DD. */
  issueDate: string | null;
}

export interface TgBotUser {
  id: string;
  name: string;
  owner: boolean;
}

export interface TgBotStatus {
  hasToken: boolean;
  hasSecret: boolean;
  users: TgBotUser[];
  /** `TELEGRAM_BOOK_CHAT_ID` (the staff group; not a secret), null = private chats only. */
  groupChatId: string | null;
  /** Where «Подключить бота» points the webhook. */
  webhookUrl: string;
  /** The group became a supergroup: its new id (put it into TELEGRAM_BOOK_CHAT_ID and redeploy). */
  groupMigratedTo?: string | null;
}

export interface TgMuteDto {
  supplierIdno: string;
  supplierName: string | null;
  mode: TgMuteMode;
  createdByName: string | null;
  createdAt: string;
}

export interface TgListResponse {
  pending: TgEntryDto[];
  checked: TgEntryDto[];
  pendingCount: number;
  /** «Ждут фактуру»: «🛒 Купил» notes (purchase_note, waiting_invoice), newest first. */
  waiting: TgEntryDto[];
  /** «Вопросы бота по новым фактурам»: questions still unanswered (last 20). */
  asks: TgEntryDto[];
  /** «Не спрашивать про поставщиков». */
  mutes: TgMuteDto[];
  /** «Ждут вопроса»: new invoices the bot has not asked about yet (cap of 10 per run), first 20 + the count. */
  asksWaiting?: { total: number; invoices: TgWaitingAsk[] };
  /** Super admin only. */
  status?: TgBotStatus;
}
