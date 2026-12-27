/**
 * Bookkeeping Telegram bot («Из Telegram») — shared types and the entry summary (pure; safe
 * for client components and unit tests). See docs/telegram-book-bot.md.
 */
import type { PaperVatMode } from "@/lib/purchasing/paperInvoiceCore";

export const TG_KINDS = ["paper_invoice", "client_paid", "purchase_paid"] as const;
export type TgKind = (typeof TG_KINDS)[number];

export const TG_STATUSES = ["draft", "pending", "processing", "confirmed", "rejected", "cancelled"] as const;
export type TgStatus = (typeof TG_STATUSES)[number];

export function isTgKind(v: unknown): v is TgKind {
  return typeof v === "string" && (TG_KINDS as readonly string[]).includes(v);
}

/** Where the money for a purchase came from (asked on every purchase). */
export type TgPaySource = "firm_card" | "own" | "till";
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

  paySource?: TgPaySource;
  purchaseInvoiceId?: string;
  noInvoice?: boolean;
  /** YYYY-MM-DD (Chișinău) — the day the purchase was paid. */
  paidDay?: string;

  /** Sender is the owner (from the allow-list): «свои деньги» = owner, else staff. */
  senderIsOwner?: boolean;
  /** Telegram album id of the last photo (album photos join silently). */
  mediaGroupId?: string;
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
};

export const PAY_SOURCE_RU: Record<TgPaySource, string> = {
  firm_card: "Карта фирмы",
  own: "Свои деньги",
  till: "Касса",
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
  if (kind === "purchase_paid") {
    return `оплата ${d.supplierName ?? ""} · ${d.noInvoice ? d.number ?? "" : d.invoiceNumber ?? ""} · ${formatLei(d.amount)}`;
  }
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
}

export interface TgListResponse {
  pending: TgEntryDto[];
  checked: TgEntryDto[];
  pendingCount: number;
  /** Super admin only. */
  status?: TgBotStatus;
}
