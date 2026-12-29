import type { Locale } from "@/lib/i18n/types";
import { expenseCategoryLabels } from "@/lib/purchasing/expenseCategories";
import { countEn, countRo, countRu, pluralRo, pluralRu } from "./plural";
import type { AuditAction } from "./auditTypes";
import { formatChisinauShort, jobRunState } from "@/lib/jobs/jobStatus";
import { formatMoney } from "@/lib/reconciliation/labels";
import type { InvoicePaymentStatus } from "./supplierMatch";
import { PAYMENT_STATUS_EN, PAYMENT_STATUS_RO, PAYMENT_STATUS_RU } from "@/lib/bookkeeping/supplierPaymentLabels";
import type { CheckSignal, CheckType, CounterpartyCategoryCode, VatAnomalyReason } from "./types";
import { supplierReasonText } from "./supplierReasonText";

export type SettlementsView = "who" | "balances" | "checks" | "journal";

type Money = (n: number) => string;
type DateFmt = (iso: string | null) => string;

export interface SettlementExtraLabels {
  views: Record<SettlementsView, string>;
  checks: {
    hint: string;
    allTypes: string;
    types: Record<CheckType, string>;
    text: (s: CheckSignal, money: Money, date: DateFmt) => string;
    action: Record<CheckType, string>;
    open: string;
    dismiss: string;
    dismissTitle: string;
    note: string;
    notePlaceholder: string;
    save: string;
    cancel: string;
    restore: string;
    showDismissed: (n: number) => string;
    hideDismissed: string;
    dismissedBy: (by: string | null, at: string, note: string | null) => string;
    empty: string;
    emptyAll: string;
    unavailable: string;
    matchingNotRun: string;
    runMatching: string;
    running: (done: number, total: number) => string;
    runDone: (suggested: number, confirmed: number) => string;
    error: string;
    count: (n: number) => string;
  };
  match: {
    title: string;
    hint: string;
    status: Record<InvoicePaymentStatus, string>;
    staleTitle: string;
    staleHint: string;
    staleReason: Record<"payment_moved" | "invoice_gone", string>;
    creditOffset: (money: string) => string;
    overAllocated: (money: string) => string;
    invoices: string;
    payments: string;
    suggestions: string;
    noSuggestions: string;
    autoRun: string;
    autoRunning: string;
    autoDone: (suggested: number, confirmed: number) => string;
    confirm: string;
    reject: string;
    confirmAll: (n: number) => string;
    link: string;
    linkTitle: string;
    linkHint: string;
    linkSave: string;
    linkAmount: string;
    linkOpen: (money: string) => string;
    /** Sum of the rows is above the payment's unallocated rest. */
    linkOverPayment: string;
    /** A row is above that invoice's unpaid rest. */
    linkOverInvoice: string;
    undo: string;
    undoConfirm: string;
    rejectedTitle: string;
    rejectedHint: string;
    rejectedAt: (date: string) => string;
    restore: string;
    paidOf: (paid: string, total: string) => string;
    linkedTo: string;
    auto: string;
    manual: string;
    bank: string;
    card: string;
    left: (money: string) => string;
    noInvoices: string;
    noPayments: string;
    error: string;
    saved: string;
    skipped: (n: number) => string;
    showAll: (n: number) => string;
    confidence: (n: number) => string;
  };
  journal: {
    title: string;
    recentTitle: string;
    hint: string;
    allActions: string;
    allUsers: string;
    autoUser: string;
    idnoFilter: string;
    actions: Record<AuditAction, string>;
    unrejectAction: string;
    /** supplier_payment_failed with status send_unknown: the bank did not answer, the order may exist. */
    sendUnknownAction: string;
    /** cutover_set when only the clients' payment term changed. */
    paymentTermAction: string;
    colAt: string;
    colUser: string;
    colAction: string;
    colParty: string;
    colAmount: string;
    colDetails: string;
    empty: string;
    prev: string;
    next: string;
    page: (page: number, pages: number, total: number) => string;
    details: (action: string, d: Record<string, unknown> | null) => string;
    openFull: string;
  };
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** Words used by the journal «Подробности» column, per language. */
interface DetailsDict {
  /** «8 700,00 MDL» */
  money: (n: number) => string;
  /** Check type names (journal «Проверено» entries carry the raw key). */
  checkTypes: () => Record<string, string>;
  /** Technical error texts → words («This operation was aborted» → «прервано (таймаут)»). */
  aborted: string;
  /** A stored (Russian) supplier-match reason in this language. */
  reasonText: (reason: string) => string;
  categories: Record<string, string>;
  categoryReset: string;
  cardReset: string;
  notSupplier: string;
  /** Prefix of a payment order number (п/п). */
  pp: string;
  asOf: (date: string) => string;
  cutover: (startDate: string, carryMonths: unknown) => string;
  /** «Оплачено наличными»: till / owner / unknown. */
  cashSources: Record<string, string>;
  cashPaidOn: (date: string) => string;
  startedBy: (name: string) => string;
  /** Automatic «Подобрать»: what started it (`details.trigger`). */
  autoTrigger: Record<string, string>;
  supplierRun: (processed: unknown, confirmed: unknown, suggested: unknown, remaining: unknown) => string;
  paymentsRun: (scanned: unknown, applied: unknown, created: unknown) => string;
  /** «Удалил выписку»: payments removed + invoices whose «оплачено» was taken off. */
  statementDeleted: (transactions: unknown, reopened: string[]) => string;
  /** «Выписка из банка (API maib)» run: rows added, or the failure kind. */
  bankApiImport: (ok: boolean, inserted: unknown, errorKind: string | null) => string;
  /** «Старый период» (history mode) bank import. */
  bankApiHistory: string;
  /** «Закрыть остаток»: how the remainder was closed (`details.kind`). */
  writeOffKinds: Record<string, string>;
  /** Nightly job names (e-Factura sales / purchases, MAIB statements). */
  jobNames: Record<string, string>;
  /** Nightly job run: «повтор» slot, failure prefix. */
  jobRetry: string;
  /** Extra weekday MAIB statement pulls (11:00 / 16:00 UTC). */
  jobSlots: { midday: string; evening: string };
  /** «Оплаты от должников» notice: where it went (bookkeeping group / staff chat), not sent. */
  debtorPaid: { book: string; staff: string; failed: string };
  jobFailed: (error: string) => string;
  /** Run still going (its «started» row, younger than 10 min). */
  jobRunning: string;
  /** Run killed at the 5-minute limit: «started» row never finished. */
  jobAborted: string;
  jobStale: (lastOkAt: string | null) => string;
  /** «Срок оплаты» changed with the start date. */
  paymentTerm: (days: number) => string;
  /** «Деньги без фактуры»: advance / refund / taken back. */
  moneyDecision: (decision: string | null) => string;
  /** «Напомнить»: channel names (email / whatsapp / viber / copy). */
  reminderChannels: Record<string, string>;
  /** Overdue part named in a reminder. */
  reminderOverdue: (amount: string) => string;
  /** Contact block: paused + reason. */
  reminderPaused: (reason: string | null) => string;
  /** Settings: interval, language, sender. */
  reminderSettings: (interval: unknown, lang: unknown, sender: string | null) => string;
  /** «Разбор по поставщикам»: rule mode words (expense / stock / mixed / removed). */
  ruleModes: Record<string, string>;
  /** Expense category names (`src/lib/purchasing/expenseCategories.ts`). */
  expenseCategories: Record<string, string>;
  /** Rule applied: lines ignored / re-opened / posted. */
  ruleApplied: (ignored: unknown, reopened: unknown, posted: unknown) => string;
  /** «До начала учёта склада»: new day (null = cleared) + lines moved. */
  stockCutoff: (day: string | null, ignored: unknown, reopened: unknown) => string;
  /** Bulk confirm: threshold + done / skipped. */
  bulkConfirm: (min: unknown, done: unknown, skipped: unknown) => string;
  /** «Срок оплаты поставщикам». */
  supplierTerm: (days: unknown) => string;
  /** Stage 4 payment orders: status word, maib id, «created by» note. */
  paymentStatus: Record<string, string>;
  paymentInstruction: (id: string) => string;
  paymentDoc: (n: string) => string;
  paymentLinked: (done: unknown) => string;
  paymentLocal: string;
}

/** «2026-12-07» / ISO → «07.12.2026»; anything else as is. */
export function journalDay(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(v.trim());
  if (!m) return v;
  if (v.length > 10) {
    // A timestamp: the Chișinău day.
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) {
      const day = d.toLocaleDateString("en-CA", { timeZone: "Europe/Chisinau" });
      const [y, mo, dd] = day.split("-");
      return `${dd}.${mo}.${y}`;
    }
  }
  return `${m[3]}.${m[2]}.${m[1]}`;
}

/**
 * Dates inside free journal text (a job summary, a stored reason, an error) as people
 * read them: «2026-12-18» → «18.12.2026», an ISO timestamp → its Chișinău day.
 */
export function journalText(v: string): string {
  return v.replace(/\b\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?(?![\d-])/g, (m) => journalDay(m));
}

/** Fetch/undici abort and timeout messages are not for people. */
export function isAbortText(e: string | null | undefined): boolean {
  return !!e && /operation was aborted|aborterror|timed? ?out|timeout/i.test(e);
}

/** Journal title of one entry: the action name, made precise by its details. */
export function journalTitle(
  J: Pick<SettlementExtraLabels["journal"], "actions" | "unrejectAction" | "sendUnknownAction" | "paymentTermAction">,
  e: { action: string; details: Record<string, unknown> | null },
): string {
  const d = e.details;
  if (e.action === "unconfirm" && d?.previousStatus === "rejected") return J.unrejectAction;
  if (e.action === "supplier_payment_failed" && d?.status === "send_unknown") return J.sendUnknownAction;
  if (e.action === "cutover_set" && d && cutoverDatesUnchanged(d) && typeof d.paymentTermDays === "number") {
    return J.paymentTermAction;
  }
  return (J.actions as Record<string, string>)[e.action] ?? e.action;
}

/** «Дата начала учёта» / перенос were saved again but did not change. */
function cutoverDatesUnchanged(d: Record<string, unknown>): boolean {
  return (
    d.previousStartDate !== undefined &&
    d.previousStartDate === d.startDate &&
    d.previousCarryMonths === d.carryMonths
  );
}

function makeDetails(w: DetailsDict): SettlementExtraLabels["journal"]["details"] {
  return (action, d) => {
    if (!d) return "";
    const day = (v: string) => journalDay(v);
    const parts: string[] = [];
    const doc = str(d.document);
    if (doc) parts.push(doc);
    if (Array.isArray(d.documents)) parts.push(d.documents.filter((x) => typeof x === "string").join(", "));
    const pay = str(d.paymentDocument);
    if (pay) parts.push(`${w.pp} ${pay}`);
    if (action === "category_set") {
      parts.push(d.category ? w.categories[String(d.category)] ?? String(d.category) : w.categoryReset);
    }
    if (action === "card_alias_set") {
      parts.push(str(d.merchantKey) ?? "");
      parts.push(d.reset ? w.cardReset : d.idno ? `→ IDNO ${d.idno}` : w.notSupplier);
    }
    if (action === "opening_balance_set" && str(d.asOfDate)) parts.push(w.asOf(day(String(d.asOfDate))));
    if (action === "cutover_set" && str(d.startDate) && !cutoverDatesUnchanged(d)) {
      parts.push(w.cutover(day(String(d.startDate)), d.carryMonths));
    }
    if (action === "cutover_set" && typeof d.paymentTermDays === "number") parts.push(w.paymentTerm(d.paymentTermDays));
    if (action === "statement_deleted") {
      const file = str(d.fileName);
      if (file) parts.push(file);
      const from = str(d.periodFrom);
      const to = str(d.periodTo);
      if (from || to) parts.push(`${from ? day(from) : "…"} – ${to ? day(to) : "…"}`);
      const reopened = Array.isArray(d.reopened) ? d.reopened.filter((x): x is string => typeof x === "string") : [];
      parts.push(w.statementDeleted(d.transactions ?? 0, reopened));
    }
    if (action === "bank_api_import") {
      const from = str(d.from);
      const to = str(d.to);
      if (from || to) parts.push(`${from ? day(from) : "…"} – ${to ? day(to) : "…"}`);
      if (d.history === true) parts.push(w.bankApiHistory);
      parts.push(w.bankApiImport(d.ok === true, d.inserted ?? 0, str(d.errorKind)));
    }
    if (action === "job_run" || action === "job_stale_alert") {
      const job = str(d.job) ?? str(d.jobKey);
      if (job) parts.push(w.jobNames[job] ?? job);
    }
    if (action === "job_run") {
      if (d.slot === "retry") parts.push(w.jobRetry);
      if (d.slot === "midday" || d.slot === "evening") parts.push(w.jobSlots[d.slot]);
      const state = jobRunState(d, null);
      if (state === "ok") {
        const summary = str(d.summary);
        if (summary) parts.push(journalText(summary));
      } else if (state === "running") {
        parts.push(w.jobRunning);
      } else if (state === "aborted") {
        parts.push(w.jobAborted);
      } else {
        const err = str(d.error);
        parts.push(w.jobFailed(isAbortText(err) ? w.aborted : journalText(err ?? "—")));
      }
    }
    if (action === "job_stale_alert") parts.push(w.jobStale(str(d.lastOkAt)));
    if (action === "debtor_paid_notice") {
      const items = Array.isArray(d.items) ? d.items : [];
      const list = items.flatMap((x) => {
        const it = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
        const name = str(it.name) ?? str(it.idno);
        return name && typeof it.paid === "number" ? [`${name} ${w.money(it.paid)}`] : [];
      });
      if (list.length) parts.push(list.length > 5 ? `${list.slice(0, 5).join(", ")} +${list.length - 5}` : list.join(", "));
      parts.push(d.telegram === "failed" ? w.debtorPaid.failed : d.sentTo === "book" ? w.debtorPaid.book : w.debtorPaid.staff);
    }
    if (action === "invoice_write_off" || action === "invoice_write_off_undo") {
      const kind = str(d.kind);
      if (kind) parts.push(w.writeOffKinds[kind] ?? kind);
      const reason = str(d.reason);
      if (reason) parts.push(reason);
    }
    if (action === "payment_ignored" || action === "payment_unignored") {
      const payer = str(d.payer);
      if (payer) parts.push(payer);
      const date = str(d.date);
      if (date) parts.push(day(date));
    }
    if (action === "money_decision") {
      const payer = str(d.payer);
      if (payer) parts.push(payer);
      const date = str(d.date);
      if (date) parts.push(day(date));
      parts.push(w.moneyDecision(str(d.decision)));
    }
    if (action === "debt_reminder" || action === "debt_reminder_failed") {
      const ch = str(d.channel);
      if (ch) parts.push(w.reminderChannels[ch] ?? ch);
      const to = Array.isArray(d.recipients) ? d.recipients.filter((x) => typeof x === "string").join(", ") : str(d.recipient);
      if (to) parts.push(to);
      if (typeof d.overdue === "number" && d.overdue > 0) parts.push(w.reminderOverdue(w.money(d.overdue)));
      if (Array.isArray(d.invoices)) {
        const inv = d.invoices.filter((x) => typeof x === "string");
        if (inv.length) parts.push(inv.length > 4 ? `${inv.slice(0, 4).join(", ")} +${inv.length - 4}` : inv.join(", "));
      }
      const lang = str(d.lang);
      if (lang) parts.push(lang.toUpperCase());
      const err = str(d.error);
      if (action === "debt_reminder_failed" && err) parts.push(isAbortText(err) ? w.aborted : journalText(err));
    }
    if (action === "debt_contact_set") {
      const emails = Array.isArray(d.emails) ? d.emails.filter((x) => typeof x === "string").join(", ") : null;
      if (emails) parts.push(emails);
      const phone = str(d.phone);
      if (phone) parts.push(`+${phone}`);
      if (d.paused === true) parts.push(w.reminderPaused(str(d.pauseReason)));
    }
    if (action === "reminder_settings_set") parts.push(w.reminderSettings(d.intervalDays, d.defaultLang, str(d.senderName)));
    if (action === "supplier_rule_set") {
      const name = str(d.supplierName);
      if (name) parts.push(name);
      const mode = str(d.mode) ?? "none";
      const cat = str(d.category);
      parts.push(`${w.ruleModes[mode] ?? mode}${cat ? `: ${w.expenseCategories[cat] ?? cat}` : ""}`);
      parts.push(w.ruleApplied(d.ignored ?? 0, d.reopened ?? 0, d.posted ?? 0));
    }
    if (action === "purchases_cutoff_set") {
      const cutDay = str(d.day);
      parts.push(w.stockCutoff(cutDay ? day(cutDay) : null, d.ignored ?? 0, d.reopened ?? 0));
    }
    if (action === "supplier_alloc_bulk_confirm") parts.push(w.bulkConfirm(d.minConfidence, d.done ?? 0, d.skipped ?? 0));
    if (action === "supplier_term_set") parts.push(w.supplierTerm(d.days));
    if (action === "supplier_payment_created" || action === "supplier_payment_failed" || action === "supplier_payment_status" || action === "supplier_pay_again") {
      const name = str(d.supplierName);
      if (name) parts.push(name);
      const st = str(d.status);
      if (st) parts.push(`${str(d.previousStatus) ? `${w.paymentStatus[String(d.previousStatus)] ?? d.previousStatus} → ` : ""}${w.paymentStatus[st] ?? st}`);
      const docNo = str(d.documentNumber);
      if (docNo) parts.push(w.paymentDoc(docNo));
      if (Array.isArray(d.invoices)) {
        const inv = d.invoices.filter((x) => typeof x === "string");
        if (inv.length) parts.push(inv.length > 4 ? `${inv.slice(0, 4).join(", ")} +${inv.length - 4}` : inv.join(", "));
      }
      const iid = str(d.instructionId);
      if (iid) parts.push(w.paymentInstruction(iid));
      if (d.linked === true) parts.push(w.paymentLinked(d.done ?? 0));
      if (d.local === true) parts.push(w.paymentLocal);
      const err = str(d.error);
      if (err) parts.push(isAbortText(err) ? w.aborted : journalText(err));
    }
    if (action === "supplier_bic_set") {
      const name = str(d.supplierName);
      if (name) parts.push(name);
      parts.push(str(d.bic) ?? "—");
    }
    if (action === "telegram_confirm" || action === "telegram_reject" || action === "telegram_cancel" || action === "card_paid_marked") {
      const sender = str(d.sender);
      if (sender) parts.push(`Telegram · ${sender}`);
      const why = str(d.rejectReason);
      if (why) parts.push(why);
    }
    if (action === "cash_paid_marked" || action === "cash_paid_unmarked") {
      const src = str(d.source);
      if (src) parts.push(w.cashSources[src] ?? src);
      const paidAt = str(d.paidAt);
      if (paidAt) parts.push(w.cashPaidOn(day(paidAt.slice(0, 10))));
    }
    if (typeof d.confidence === "number") parts.push(`${d.confidence}%`);
    const reason = str(d.reason);
    if (reason) parts.push(journalText(w.reasonText(reason)));
    const note = str(d.note);
    if (note) parts.push(`«${note}»`);
    const startedBy = str(d.startedBy);
    if (startedBy) parts.push(w.startedBy(startedBy));
    const trigger = str(d.trigger);
    if (trigger && (action === "supplier_auto_match" || action === "auto_confirm")) parts.push(w.autoTrigger[trigger] ?? trigger);
    if (d.processed != null && action === "supplier_auto_match") {
      parts.push(w.supplierRun(d.processed, d.confirmed ?? 0, d.suggested ?? 0, d.remaining));
    }
    if (action === "auto_match" && d.scanned != null) {
      parts.push(w.paymentsRun(d.scanned, d.applied ?? 0, d.created ?? 0));
    }
    const key = str(d.key);
    if (key && action.startsWith("check_")) {
      const type = key.split(":")[0] ?? "";
      parts.push(w.checkTypes()[type] ?? type);
    }
    return parts.filter(Boolean).join(" · ");
  };
}

const docsOf = (s: CheckSignal): string => s.documents.filter((d) => d && d !== "—").join(", ");

// ─── RU ──────────────────────────────────────────────────────────────────────

const VAT_RU: Record<VatAnomalyReason, string> = {
  vat_negative: "НДС отрицательный",
  vat_over_total: "НДС больше суммы фактуры",
  vat_over_rate: "НДС больше 20 % от суммы — так не бывает",
  sum_mismatch: "сумма без НДС + НДС ≠ итог фактуры",
  lines_mismatch: "НДС по строкам не совпадает с НДС фактуры",
};

const CATEGORY_RU: Record<CounterpartyCategoryCode, string> = {
  supplier: "Поставщик",
  customer: "Клиент",
  tax: "Налоги",
  own: "Свои счета",
  bank: "Банк",
  staff: "Сотрудник / директор",
  courier: "Курьер",
  no_efactura: "Без e-Factura (аренда, акты, бумажные фактуры)",
  other: "Прочее",
};

const RU: SettlementExtraLabels = {
  views: { who: "Кто кому должен", balances: "Сальдо", checks: "Проверить", journal: "Журнал" },
  checks: {
    hint: "Автоматические подсказки, где в расчётах может быть ошибка. «Проверено» скрывает подсказку, пока документы за ней не изменятся.",
    allTypes: "Все",
    types: {
      duplicate_sale: "Дубль нашей фактуры",
      payment_without_invoice: "Оплата без фактуры",
      supplier_overpaid: "Заплатили вперёд поставщику",
      duplicate_payment: "Двойной платёж",
      supplier_unpaid: "Не оплачено поставщику в срок",
      payment_unmatched: "Платёж без фактуры",
      card_unattributed: "Карта не разобрана",
      low_confidence_sales: "Слабое автосопоставление",
      vat_anomaly: "НДС",
      receipt_and_bank: "B/f + перевод",
      over_allocated: "Привязано больше суммы фактуры",
      stale_link: "Устаревшая привязка",
      receipt_early: "Чек раньше фактуры",
      receipt_shared: "Один чек на две фактуры",
      paper_like_efactura: "Бумажная накладная похожа на e-Factura",
    },
    text: (s, money, date) => {
      const docList = docsOf(s);
      const n = s.count ?? 1;
      switch (s.type) {
        case "duplicate_sale":
          return `Две наши фактуры по ${money(s.amount)} (${docList}), а оплата такой суммы одна — возможен дубль.`;
        case "payment_without_invoice":
          return `Клиент заплатил ${money(s.amount)} (${countRu(n, "платёж", "платежа", "платежей")}), а нашей фактуры рядом (±60 дней) нет.`;
        case "supplier_overpaid":
          return `Заплатили вперёд: по общему сальдо фирмы мы заплатили на ${money(s.amount)} больше, чем она выставила фактур (аванс или нет их фактуры).`;
        case "duplicate_payment":
          return `Одна и та же сумма ${money(s.amount)} ушла дважды за 7 дней (п/п ${docList}), а фактур на неё меньше двух.`;
        case "supplier_unpaid":
          return `${countRu(n, "фактура", "фактуры", "фактур")} поставщика ${pluralRu(n, "не оплачена", "не оплачены", "не оплачены")} на ${money(s.amount)}; самая старая — ${s.ageDays != null ? countRu(s.ageDays, "день", "дня", "дней") : "?"} (${date(s.date)}).${docList ? ` ${docList}` : ""}`;
        case "payment_unmatched":
          return `${n} ${pluralRu(n, "наш платёж", "наших платежа", "наших платежей")} на ${money(s.amount)} старше 30 дней ${pluralRu(n, "не привязан", "не привязаны", "не привязаны")} ни к одной фактуре.${docList ? ` П/п: ${docList}` : ""}`;
        case "card_unattributed": {
          const c = s.count ?? 0;
          return `${countRu(c, "покупка", "покупки", "покупок")} картой на ${money(s.amount)} ${pluralRu(c, "не привязана", "не привязаны", "не привязаны")} ни к поставщику, ни к «не поставщик».`;
        }
        case "low_confidence_sales":
          return `${countRu(n, "автосопоставление", "автосопоставления", "автосопоставлений")} оплат на ${money(s.amount)} с уверенностью от ${s.confidence ?? 0}% — никто не подтвердил.${docList ? ` Фактуры: ${docList}` : ""}`;
        case "vat_anomaly":
          return `${s.side === "sales" ? "Наша фактура" : "Фактура поставщика"} ${docList}: ${s.vatReason ? VAT_RU[s.vatReason] : "странный НДС"} (НДС ${money(s.amount)}).`;
        case "receipt_and_bank":
          return `Фактура ${s.documents[0] ?? ""} оплачена на месте (B/f), и ещё есть перевод той же суммы ${money(s.amount)} (п/п ${s.documents[1] ?? "—"}) — возможна двойная оплата.`;
        case "over_allocated":
          return `К фактуре ${docList} привязано платежей на ${money(s.amount)} больше её суммы (сумма фактуры уменьшилась?). Лишнее не учитывается — отвяжите или перепривяжите платёж.`;
        case "receipt_early":
          return `Фактура ${s.documents[0] ?? ""} от ${date(s.date)} на ${money(s.amount)} отмечена оплаченной чеком «${s.documents[1] ?? ""}» — чек на ${countRu(s.ageDays ?? 0, "день", "дня", "дней")} раньше фактуры. Если чек от другой продажи, настоящая оплата может висеть в «Деньги без фактуры».`;
        case "receipt_shared":
          return `Один и тот же чек «${s.documents[0] ?? ""}» указан в ${countRu(n, "фактуре", "фактурах", "фактурах")} (${s.documents.slice(1).join(", ")}) на ${money(s.amount)}. Проверьте, оплатил ли он их все.`;
        case "paper_like_efactura":
          return `Бумажная накладная ${s.documents[0] ?? ""} от ${date(s.date)} на ${money(s.amount)} похожа на e-Factura ${s.documents[1] ?? ""} того же поставщика (та же сумма, даты рядом). Если это одна поставка, она считается дважды — удалите бумажную накладную.`;
        case "stale_link":
          return `${n} ${pluralRu(n, "подтверждённая связь", "подтверждённые связи", "подтверждённых связей")} на ${money(s.amount)} больше не ${pluralRu(n, "действует", "действуют", "действуют")}: платёж теперь отнесён к другому поставщику или фактура отменена.${docList ? ` Фактуры: ${docList}` : ""} ${n === 1 ? "Она не учитывается — отвяжите её." : "Они не учитываются — отвяжите их."}`;
      }
    },
    action: {
      duplicate_sale: "Открыть карточку",
      payment_without_invoice: "Открыть карточку",
      supplier_overpaid: "Открыть карточку",
      duplicate_payment: "Открыть карточку",
      supplier_unpaid: "Сопоставить оплаты",
      payment_unmatched: "Связать платежи",
      card_unattributed: "К «Оплатам картой»",
      low_confidence_sales: "Открыть в «Сверке»",
      vat_anomaly: "Открыть карточку",
      receipt_and_bank: "Открыть карточку",
      over_allocated: "Сопоставить оплаты",
      stale_link: "Сопоставить оплаты",
      receipt_early: "Открыть карточку",
      receipt_shared: "Открыть карточку",
      paper_like_efactura: "Открыть карточку",
    },
    open: "Открыть",
    dismiss: "Проверено",
    dismissTitle: "Отметить как проверенное",
    note: "Комментарий",
    notePlaceholder: "Почему всё в порядке (необязательно)",
    save: "Сохранить",
    cancel: "Отмена",
    restore: "Вернуть",
    showDismissed: (n) => `Показать проверенные (${n})`,
    hideDismissed: "Скрыть проверенные",
    dismissedBy: (by, at, note) => `Проверено${by ? `: ${by}` : ""}, ${at}${note ? ` — ${note}` : ""}`,
    empty: "Под этот фильтр подсказок нет.",
    emptyAll: "Всё чисто — подсказок нет.",
    unavailable: "Подсказки сейчас не собрались. Попробуйте обновить страницу.",
    matchingNotRun:
      "Сопоставление оплат поставщикам ещё не запускалось — проверки «не оплачено» и «платёж без фактуры» включатся после него.",
    runMatching: "Сопоставить оплаты поставщикам",
    running: (done, total) => `Сопоставляю… ${done} из ${total}`,
    runDone: (s, c) => `Готово: подтверждено автоматически — ${c}, подсказок на проверку — ${s}.`,
    error: "Не удалось сохранить.",
    count: (n) => countRu(n, "подсказка", "подсказки", "подсказок"),
  },
  match: {
    title: "Оплаты поставщику по фактурам",
    hint: "Какой наш платёж закрыл какую фактуру. Сальдо считается по IDNO в целом — эти связи только объясняют его по документам.",
    status: {
      paid: "Оплачена",
      partial: "Частично",
      unpaid: "Не оплачена",
      receipt: "Оплачена на месте (B/f)",
      cash: "Наличными",
      credit: "Сторно",
      before_start: "До начала учёта",
    },
    staleTitle: "Связь устарела",
    staleHint: "Платёж теперь отнесён к другому поставщику или фактура отменена — эти связи не учитываются.",
    staleReason: { payment_moved: "платёж у другого поставщика", invoice_gone: "фактура отменена / не действует" },
    creditOffset: (m) => `сторно −${m}`,
    overAllocated: (m) => `привязано больше на ${m}`,
    invoices: "Фактуры поставщика",
    payments: "Наши платежи",
    suggestions: "Подсказки",
    noSuggestions: "Подсказок нет. Нажмите «Подобрать», чтобы поискать связи.",
    autoRun: "Подобрать",
    autoRunning: "Подбираю…",
    autoDone: (s, c) => `Подтверждено автоматически: ${c}, подсказок: ${s}.`,
    confirm: "Подтвердить",
    reject: "Отклонить",
    confirmAll: (n) => `Подтвердить все ≥ 80% (${n})`,
    link: "Связать",
    linkTitle: "Связать платёж с фактурами",
    linkHint: "Отметьте фактуры и суммы. Больше платежа или остатка фактуры не распределится.",
    linkSave: "Связать",
    linkAmount: "Сумма",
    linkOpen: (m) => `не оплачено ${m}`,
    linkOverPayment: "Больше остатка платежа",
    linkOverInvoice: "Больше остатка фактуры",
    undo: "Отвязать",
    undoConfirm: "Отвязать платёж от фактуры?",
    rejectedTitle: "Отклонённые",
    rejectedHint: "«Вернуть» снимает отказ и сразу заново подбирает связи — подсказка снова появится в списке.",
    rejectedAt: (d) => `отклонено ${d}`,
    restore: "Вернуть",
    paidOf: (paid, total) => `${paid} из ${total}`,
    linkedTo: "Связи",
    auto: "авто",
    manual: "вручную",
    bank: "Перевод",
    card: "Карта",
    left: (m) => `не распределено ${m}`,
    noInvoices: "Фактур от этого поставщика нет.",
    noPayments: "Наших платежей этому IDNO нет.",
    error: "Не удалось выполнить действие.",
    saved: "Сохранено",
    skipped: (n) => `Пропущено: ${n} (уже распределено)`,
    showAll: (n) => `Показать все (${n})`,
    confidence: (n) => `${n}%`,
  },
  journal: {
    title: "Журнал действий",
    recentTitle: "Последние действия",
    hint: "Кто и когда сопоставлял оплаты, менял категории, привязки карты и начальные сальдо.",
    allActions: "Все действия",
    allUsers: "Все пользователи",
    autoUser: "Автоматически",
    unrejectAction: "Вернул отклонённую подсказку",
    sendUnknownAction: "Банк не ответил — проверьте платёжку в maib",
    paymentTermAction: "Изменил срок оплаты клиентов",
    idnoFilter: "IDNO",
    actions: {
      match: "Сопоставил оплату",
      unmatch: "Снял сопоставление",
      auto_match: "Автосопоставление (Сверка)",
      auto_confirm: "Автоподтверждение оплаты поставщику",
      supplier_auto_match: "Подбор оплат поставщикам",
      confirm: "Подтвердил связь",
      reject: "Отклонил подсказку",
      unconfirm: "Отвязал платёж",
      manual_allocate: "Связал вручную",
      category_set: "Категория",
      card_alias_set: "Привязка карты",
      opening_balance_set: "Начальное сальдо",
      opening_balance_removed: "Удалил начальное сальдо",
      check_dismissed: "Проверено",
      check_restored: "Вернул подсказку",
      cash_paid_marked: "Оплачено наличными",
      cash_paid_unmarked: "Снял «наличными»",
      cutover_set: "Изменил дату начала учёта",
      statement_deleted: "Удалил выписку банка",
      bank_api_import: "Выписка из банка (API maib)",
      job_run: "Ночная загрузка",
      job_stale_alert: "Данные устарели (предупреждение)",
      auto_replan: "Автоперенос: платёж с номером фактуры занял свою фактуру",
      replan: "Перенёс оплату на фактуру из назначения",
      money_decision: "Деньги без фактуры",
      debt_reminder: "Напомнил о долге",
      debt_reminder_failed: "Письмо-напоминание не ушло",
      debt_contact_set: "Контакты для напоминаний",
      reminder_settings_set: "Настройки напоминаний",
      supplier_rule_set: "Правило поставщика",
      purchases_cutoff_set: "Дата начала учёта склада",
      supplier_alloc_bulk_confirm: "Подтвердил оплаты поставщикам пачкой",
      supplier_term_set: "Срок оплаты поставщикам",
      supplier_payment_created: "Платёжка создана в maib",
      supplier_payment_failed: "Платёжка не создана",
      supplier_payment_status: "Статус платёжки",
      supplier_bic_set: "BIC поставщика",
      paper_invoice_create: "Добавил бумажную накладную",
      paper_invoice_update: "Изменил бумажную накладную",
      paper_invoice_delete: "Удалил бумажную накладную",
      paper_invoice_confirm: "Бумажная накладная проверена («Верно»)",
      supplier_pay_again: "Платёжка по фактуре, которая уже казалась оплаченной (выбрано вручную)",
      payment_ignored: "Платёж отмечен «Игнорировать»",
      payment_unignored: "Платёж возвращён из «Игнорировать»",
      card_paid_marked: "Оплачено картой фирмы",
      telegram_confirm: "Запись из Telegram проверена («Верно»)",
      telegram_reject: "Запись из Telegram отклонена",
      telegram_cancel: "Запись из Telegram закрыта",
      telegram_unmute: "Бот снова спрашивает про поставщика",
      telegram_group_migrated: "Группа Telegram сменила номер (супергруппа) — обновите TELEGRAM_BOOK_CHAT_ID",
      debtor_paid_notice: "Должники оплатили (сообщение в Telegram)",
      invoice_write_off: "Закрыт остаток фактуры",
      invoice_write_off_undo: "Закрытие остатка отменено",
    },
    colAt: "Когда",
    colUser: "Кто",
    colAction: "Действие",
    colParty: "Контрагент",
    colAmount: "Сумма",
    colDetails: "Подробности",
    empty: "Записей нет.",
    prev: "Назад",
    next: "Дальше",
    page: (p, n, t) => `стр. ${p} из ${n} · ${countRu(t, "запись", "записи", "записей")}`,
    details: makeDetails({
      money: (n) => formatMoney(n.toFixed(2), "MDL", "ru"),
      checkTypes: () => RU.checks.types,
      aborted: "прервано (таймаут)",
      reasonText: (r) => r,
      categories: CATEGORY_RU,
      categoryReset: "сброшена (авто)",
      cardReset: "сброс (авто)",
      notSupplier: "не поставщик",
      pp: "п/п",
      asOf: (d) => `на ${d}`,
      cutover: (d, n) => `с ${d} · перенос ${n} мес.`,
      cashSources: { till: "из кассы", owner: "лично владелец", staff: "свои деньги сотрудника", unknown: "источник не известен" },
      cashPaidOn: (d) => `оплачено ${d}`,
      startedBy: (name) => `запустил ${name}`,
      autoTrigger: {
        bank_import: "само, после загрузки выписки",
        category: "само, после смены категории",
        purchase_sync: "само, после загрузки фактур",
        payables: "само, перед подтверждением оплаты на «Кому мы должны»",
      },
      supplierRun: (p, c, s, r) =>
        `поставщиков: ${p}, подтверждено: ${c}, подсказок: ${s}${Number(r) > 0 ? `, осталось: ${r}` : ""}`,
      paymentsRun: (sc, a, c) => `платежей: ${sc}, применено: ${a}, новых связей: ${c}`,
      statementDeleted: (n, r) =>
        `платежей: ${n}${r.length ? ` · снята оплата: ${r.join(", ")}` : ""}`,
      bankApiImport: (ok, n, kind) =>
        ok
          ? `новых операций: ${n}`
          : `не загружено: ${
              kind === "invalid_keys"
                ? "банк не принял ключи"
                : kind === "forbidden"
                  ? "банк отказал в доступе"
                  : kind === "unavailable"
                    ? "банк не ответил"
                    : "ошибка банка"
            }`,
      jobNames: { efactura_sales: "e-Factura продажи", efactura_purchases: "e-Factura закупки", maib_statements: "Банк maib" },
      jobRetry: "повтор",
      jobSlots: { midday: "дневная (13:00)", evening: "вечерняя (18:00)" },
      debtorPaid: { book: "в группу бухгалтерии", staff: "в чат сотрудников", failed: "сообщение не ушло" },
      bankApiHistory: "старый период (по дате и сумме)",
      writeOffKinds: { cash_pko: "через кассу (ПКО)", write_off: "без денег" },
      jobFailed: (e) => `не прошла: ${e}`,
      jobRunning: "идёт…",
      jobAborted: "оборвана: не закончила за 5 минут, остаток — в следующий запуск",
      jobStale: (at) => (at ? `нет успешной загрузки с ${formatChisinauShort(at)}` : "ещё ни разу не загружалось"),
      paymentTerm: (n) => `срок оплаты ${n} дн.`,
      moneyDecision: (v) => (v === "advance" ? "аванс — фактура будет" : v === "refund" ? "вернуть деньги" : "снова на «Сегодня»"),
      reminderChannels: { email: "e-mail", whatsapp: "WhatsApp", viber: "Viber", copy: "текст скопирован" },
      reminderOverdue: (a) => `просрочено ${a}`,
      reminderPaused: (r) => `на паузе${r ? `: ${r}` : ""}`,
      reminderSettings: (i, l, sname) => `раз в ${i} дн. · ${String(l ?? "ru").toUpperCase()}${sname ? ` · ${sname}` : ""}`,
      ruleModes: { expense: "Расход", stock: "Склад", mixed: "Смешанный", none: "правило снято" },
      expenseCategories: expenseCategoryLabels("ru"),
      ruleApplied: (ig, re, po) =>
        [Number(ig) > 0 ? `не складских строк: ${ig}` : "", Number(re) > 0 ? `снова на разбор: ${re}` : "", Number(po) > 0 ? `проведено на склад: ${po}` : ""]
          .filter(Boolean)
          .join(" · ") || "строки не менялись",
      stockCutoff: (day, ig, re) =>
        `${day ? `до ${day}` : "дата снята"}${Number(ig) > 0 ? ` · отложено строк: ${ig}` : ""}${Number(re) > 0 ? ` · вернул на разбор: ${re}` : ""}`,
      bulkConfirm: (min, done, sk) => `уверенность ≥ ${min}% · подтверждено: ${done}${Number(sk) > 0 ? ` · пропущено: ${sk}` : ""}`,
      supplierTerm: (n) => `${n} дн.`,
      paymentStatus: PAYMENT_STATUS_RU,
      paymentInstruction: (id) => `maib ${id}`,
      paymentDoc: (n) => `№ ${n}`,
      paymentLinked: (n) => `найдена в выписке, фактур связано: ${n}`,
      paymentLocal: "отмечено вручную, без банка",
    }),
    openFull: "Весь журнал",
  },
};

// ─── RO ──────────────────────────────────────────────────────────────────────

const VAT_RO: Record<VatAnomalyReason, string> = {
  vat_negative: "TVA negativ",
  vat_over_total: "TVA mai mare decât suma facturii",
  vat_over_rate: "TVA peste 20 % din sumă — așa ceva nu există",
  sum_mismatch: "suma fără TVA + TVA ≠ totalul facturii",
  lines_mismatch: "TVA pe rânduri nu coincide cu TVA facturii",
};

const CATEGORY_RO: Record<CounterpartyCategoryCode, string> = {
  supplier: "Furnizor",
  customer: "Client",
  tax: "Impozite",
  own: "Conturi proprii",
  bank: "Bancă",
  staff: "Angajat / director",
  courier: "Curier",
  no_efactura: "Fără e-Factura (chirie, acte, facturi pe hârtie)",
  other: "Altele",
};

const RO: SettlementExtraLabels = {
  views: { who: "Cine cui datorează", balances: "Sold", checks: "De verificat", journal: "Jurnal" },
  checks: {
    hint: "Indicii automate despre locurile unde decontările pot conține o greșeală. «Verificat» ascunde indiciul până când documentele din spatele lui se schimbă.",
    allTypes: "Toate",
    types: {
      duplicate_sale: "Factură proprie dublată",
      payment_without_invoice: "Plată fără factură",
      supplier_overpaid: "Plătit în avans furnizorului",
      duplicate_payment: "Plată dublă",
      supplier_unpaid: "Neachitat furnizorului la termen",
      payment_unmatched: "Plată nelegată de factură",
      card_unattributed: "Card nerepartizat",
      low_confidence_sales: "Asociere automată slabă",
      vat_anomaly: "TVA",
      receipt_and_bank: "B/f + transfer",
      over_allocated: "Legat peste suma facturii",
      stale_link: "Legătură învechită",
      receipt_early: "Bon fiscal înaintea facturii",
      receipt_shared: "Un bon pe două facturi",
      paper_like_efactura: "Factura pe hârtie seamănă cu o e-Factura",
    },
    text: (s, money, date) => {
      const docList = docsOf(s);
      const n = s.count ?? 1;
      switch (s.type) {
        case "duplicate_sale":
          return `Două facturi ale noastre de ${money(s.amount)} (${docList}), dar o singură plată de această sumă — posibil dublură.`;
        case "payment_without_invoice":
          return `Clientul a plătit ${money(s.amount)} (${countRo(n, "plată", "plăți")}), dar nu există o factură de-a noastră în apropiere (±60 de zile).`;
        case "supplier_overpaid":
          return `I-am plătit furnizorului cu ${money(s.amount)} mai mult decât a facturat.`;
        case "duplicate_payment":
          return `Aceeași sumă ${money(s.amount)} a fost plătită de două ori în 7 zile (OP ${docList}), dar facturi pentru ea sunt mai puțin de două.`;
        case "supplier_unpaid":
          return `${countRo(n, "factură", "facturi")} de la furnizor ${pluralRo(n, "neachitată", "neachitate")} în sumă de ${money(s.amount)}; cea mai veche — ${s.ageDays != null ? countRo(s.ageDays, "zi", "zile") : "?"} (${date(s.date)}).${docList ? ` ${docList}` : ""}`;
        case "payment_unmatched":
          return `${countRo(n, "plată", "plăți")} de-ale noastre în sumă de ${money(s.amount)}, mai vechi de 30 de zile, ${pluralRo(n, "nu este legată", "nu sunt legate")} de nicio factură.${docList ? ` OP: ${docList}` : ""}`;
        case "card_unattributed": {
          const c = s.count ?? 0;
          return `${countRo(c, "cumpărătură", "cumpărături")} cu cardul în sumă de ${money(s.amount)} ${pluralRo(c, "nu este legată", "nu sunt legate")} nici de un furnizor, nici de «nu e furnizor».`;
        }
        case "low_confidence_sales":
          return `${countRo(n, "asociere automată", "asocieri automate")} de plăți în sumă de ${money(s.amount)} cu încredere de la ${s.confidence ?? 0}% — nimeni nu ${pluralRo(n, "a confirmat-o", "le-a confirmat")}.${docList ? ` Facturi: ${docList}` : ""}`;
        case "vat_anomaly":
          return `${s.side === "sales" ? "Factura noastră" : "Factura furnizorului"} ${docList}: ${s.vatReason ? VAT_RO[s.vatReason] : "TVA neobișnuit"} (TVA ${money(s.amount)}).`;
        case "receipt_and_bank":
          return `Factura ${s.documents[0] ?? ""} a fost achitată pe loc (B/f), dar există și un transfer de aceeași sumă ${money(s.amount)} (OP ${s.documents[1] ?? "—"}) — posibil plată dublă.`;
        case "over_allocated":
          return `De factura ${docList} sunt legate plăți cu ${money(s.amount)} peste suma ei (suma facturii s-a micșorat?). Surplusul nu se ia în calcul — dezlegați sau relegați plata.`;
        case "receipt_early":
          return `Factura ${s.documents[0] ?? ""} din ${date(s.date)} pe ${money(s.amount)} e marcată achitată cu bonul «${s.documents[1] ?? ""}» — bonul e cu ${s.ageDays ?? 0} zile înaintea facturii. Dacă bonul e de la altă vânzare, plata reală poate fi în «Bani fără factură».`;
        case "receipt_shared":
          return `Același bon «${s.documents[0] ?? ""}» e scris în ${n} facturi (${s.documents.slice(1).join(", ")}) pe ${money(s.amount)}. Verificați dacă le-a achitat pe toate.`;
        case "paper_like_efactura":
          return `Factura pe hârtie ${s.documents[0] ?? ""} din ${date(s.date)} pe ${money(s.amount)} seamănă cu e-Factura ${s.documents[1] ?? ""} a aceluiași furnizor (aceeași sumă, date apropiate). Dacă e aceeași livrare, se numără de două ori — ștergeți factura pe hârtie.`;
        case "stale_link":
          return `${countRo(n, "legătură confirmată", "legături confirmate")} în sumă de ${money(s.amount)} nu mai ${pluralRo(n, "este valabilă", "sunt valabile")}: plata este acum atribuită altui furnizor sau factura a fost anulată.${docList ? ` Facturi: ${docList}` : ""} ${n === 1 ? "Nu se ia în calcul — dezlegați-o." : "Nu se iau în calcul — dezlegați-le."}`;
      }
    },
    action: {
      duplicate_sale: "Deschide fișa",
      payment_without_invoice: "Deschide fișa",
      supplier_overpaid: "Deschide fișa",
      duplicate_payment: "Deschide fișa",
      supplier_unpaid: "Asociază plățile",
      payment_unmatched: "Leagă plățile",
      card_unattributed: "La «Plăți cu cardul»",
      low_confidence_sales: "Deschide în «Reconciliere»",
      vat_anomaly: "Deschide fișa",
      receipt_and_bank: "Deschide fișa",
      over_allocated: "Asociază plățile",
      stale_link: "Asociază plățile",
      receipt_early: "Deschide fișa",
      receipt_shared: "Deschide fișa",
      paper_like_efactura: "Deschide fișa",
    },
    open: "Deschide",
    dismiss: "Verificat",
    dismissTitle: "Marchează ca verificat",
    note: "Comentariu",
    notePlaceholder: "De ce totul e în regulă (opțional)",
    save: "Salvează",
    cancel: "Renunță",
    restore: "Restabilește",
    showDismissed: (n) => `Arată cele verificate (${n})`,
    hideDismissed: "Ascunde cele verificate",
    dismissedBy: (by, at, note) => `Verificat${by ? `: ${by}` : ""}, ${at}${note ? ` — ${note}` : ""}`,
    empty: "Niciun indiciu pentru acest filtru.",
    emptyAll: "Totul e în regulă — niciun indiciu.",
    unavailable: "Indiciile nu au putut fi încărcate acum. Încercați să reîmprospătați pagina.",
    matchingNotRun:
      "Asocierea plăților cu furnizorii nu a fost încă pornită — verificările «neachitat» și «plată nelegată de factură» se activează după ea.",
    runMatching: "Asociază plățile cu furnizorii",
    running: (done, total) => `Se asociază… ${done} din ${total}`,
    runDone: (s, c) => `Gata: confirmate automat — ${c}, indicii de verificat — ${s}.`,
    error: "Nu s-a putut salva.",
    count: (n) => countRo(n, "indiciu", "indicii"),
  },
  match: {
    title: "Plăți către furnizor pe facturi",
    hint: "Care plată a noastră a achitat care factură. Soldul se calculează pe IDNO în ansamblu — aceste legături doar îl explică pe documente.",
    status: {
      paid: "Achitată",
      partial: "Parțial",
      unpaid: "Neachitată",
      receipt: "Achitată pe loc (B/f)",
      cash: "În numerar",
      credit: "Stornare",
      before_start: "Înainte de începutul evidenței",
    },
    staleTitle: "Legătură învechită",
    staleHint: "Plata este acum atribuită altui furnizor sau factura a fost anulată — aceste legături nu se iau în calcul.",
    staleReason: { payment_moved: "plata e la alt furnizor", invoice_gone: "factura e anulată / nu e valabilă" },
    creditOffset: (m) => `stornare −${m}`,
    overAllocated: (m) => `legat în plus cu ${m}`,
    invoices: "Facturile furnizorului",
    payments: "Plățile noastre",
    suggestions: "Sugestii",
    noSuggestions: "Nicio sugestie. Apăsați «Caută», ca să căutați legături.",
    autoRun: "Caută",
    autoRunning: "Se caută…",
    autoDone: (s, c) => `Confirmate automat: ${c}, sugestii: ${s}.`,
    confirm: "Confirmă",
    reject: "Respinge",
    confirmAll: (n) => `Confirmă toate ≥ 80% (${n})`,
    link: "Leagă",
    linkTitle: "Leagă plata de facturi",
    linkHint: "Bifați facturile și sumele. Peste plată sau peste restul facturii nu se va repartiza.",
    linkSave: "Leagă",
    linkAmount: "Suma",
    linkOpen: (m) => `neachitat ${m}`,
    linkOverPayment: "Peste restul plății",
    linkOverInvoice: "Peste restul facturii",
    undo: "Dezleagă",
    undoConfirm: "Dezlegați plata de factură?",
    rejectedTitle: "Respinse",
    rejectedHint: "«Restabilește» anulează respingerea și caută din nou legăturile — sugestia va reapărea în listă.",
    rejectedAt: (d) => `respinsă ${d}`,
    restore: "Restabilește",
    paidOf: (paid, total) => `${paid} din ${total}`,
    linkedTo: "Legături",
    auto: "auto",
    manual: "manual",
    bank: "Transfer",
    card: "Card",
    left: (m) => `nerepartizat ${m}`,
    noInvoices: "Nu există facturi de la acest furnizor.",
    noPayments: "Nu există plăți de-ale noastre către acest IDNO.",
    error: "Acțiunea nu a putut fi executată.",
    saved: "Salvat",
    skipped: (n) => `Omise: ${n} (deja repartizate)`,
    showAll: (n) => `Arată toate (${n})`,
    confidence: (n) => `${n}%`,
  },
  journal: {
    title: "Jurnalul acțiunilor",
    recentTitle: "Ultimele acțiuni",
    hint: "Cine și când a asociat plăți, a schimbat categorii, legături de card și solduri inițiale.",
    allActions: "Toate acțiunile",
    allUsers: "Toți utilizatorii",
    autoUser: "Automat",
    unrejectAction: "A restabilit o sugestie respinsă",
    sendUnknownAction: "Banca nu a răspuns — verificați ordinul de plată în maib",
    paymentTermAction: "A schimbat termenul de plată al clienților",
    idnoFilter: "IDNO",
    actions: {
      match: "A asociat o plată",
      unmatch: "A anulat asocierea",
      auto_match: "Asociere automată (Reconciliere)",
      auto_confirm: "Confirmare automată a plății către furnizor",
      supplier_auto_match: "Căutarea plăților către furnizori",
      confirm: "A confirmat legătura",
      reject: "A respins sugestia",
      unconfirm: "A dezlegat plata",
      manual_allocate: "A legat manual",
      category_set: "Categorie",
      card_alias_set: "Legătură card",
      opening_balance_set: "Sold inițial",
      opening_balance_removed: "A șters soldul inițial",
      check_dismissed: "Verificat",
      check_restored: "A restabilit indiciul",
      cash_paid_marked: "Achitat în numerar",
      cash_paid_unmarked: "A anulat «în numerar»",
      cutover_set: "A schimbat data începutului evidenței",
      statement_deleted: "A șters extrasul bancar",
      bank_api_import: "Extras din bancă (API maib)",
      job_run: "Încărcare de noapte",
      job_stale_alert: "Date învechite (avertizare)",
      auto_replan: "Redistribuire automată: plata cu numărul facturii și-a luat factura",
      replan: "Plata mutată pe factura din destinație",
      money_decision: "Bani fără factură",
      debt_reminder: "A amintit de datorie",
      debt_reminder_failed: "E-mailul de reamintire nu a plecat",
      debt_contact_set: "Contacte pentru mementouri",
      reminder_settings_set: "Setări mementouri",
      supplier_rule_set: "Regula furnizorului",
      purchases_cutoff_set: "Data începerii evidenței stocului",
      supplier_alloc_bulk_confirm: "A confirmat plăți către furnizori în bloc",
      supplier_term_set: "Termen de plată furnizori",
      supplier_payment_created: "Ordin de plată creat în maib",
      supplier_payment_failed: "Ordinul de plată nu a fost creat",
      supplier_payment_status: "Starea ordinului de plată",
      supplier_bic_set: "BIC furnizor",
      paper_invoice_create: "A adăugat o factură pe hârtie",
      paper_invoice_update: "A modificat factura pe hârtie",
      paper_invoice_delete: "A șters factura pe hârtie",
      paper_invoice_confirm: "Factura pe hârtie verificată",
      supplier_pay_again: "Ordin de plată pentru o factură care părea deja plătită (ales manual)",
      payment_ignored: "Plată marcată «Ignoră»",
      payment_unignored: "Plată scoasă din «Ignorate»",
      card_paid_marked: "Achitat cu cardul firmei",
      telegram_confirm: "Înregistrare din Telegram verificată",
      telegram_reject: "Înregistrare din Telegram respinsă",
      telegram_cancel: "Înregistrare din Telegram închisă",
      telegram_unmute: "Botul întreabă din nou despre furnizor",
      telegram_group_migrated: "Grupul Telegram și-a schimbat id-ul (supergrup) — actualizați TELEGRAM_BOOK_CHAT_ID",
      debtor_paid_notice: "Datornicii au plătit (mesaj în Telegram)",
      invoice_write_off: "Sold de factură închis",
      invoice_write_off_undo: "Închiderea soldului revocată",
    },
    colAt: "Când",
    colUser: "Cine",
    colAction: "Acțiune",
    colParty: "Contragent",
    colAmount: "Suma",
    colDetails: "Detalii",
    empty: "Nicio înregistrare.",
    prev: "Înapoi",
    next: "Înainte",
    page: (p, n, t) => `pag. ${p} din ${n} · ${countRo(t, "înregistrare", "înregistrări")}`,
    details: makeDetails({
      money: (n) => formatMoney(n.toFixed(2), "MDL", "ro"),
      checkTypes: () => RO.checks.types,
      aborted: "întrerupt (timp expirat)",
      reasonText: (r) => supplierReasonText(r, "ro"),
      categories: CATEGORY_RO,
      categoryReset: "resetată (auto)",
      cardReset: "resetare (auto)",
      notSupplier: "nu e furnizor",
      pp: "OP",
      asOf: (d) => `la ${d}`,
      cutover: (d, n) => `de la ${d} · transfer ${n} luni`,
      cashSources: { till: "din casă", owner: "personal proprietarul", staff: "banii angajatului", unknown: "sursă necunoscută" },
      cashPaidOn: (d) => `achitat ${d}`,
      startedBy: (name) => `pornit de ${name}`,
      autoTrigger: {
        bank_import: "automat, după încărcarea extrasului",
        category: "automat, după schimbarea categoriei",
        purchase_sync: "automat, după încărcarea facturilor",
        payables: "automat, înainte de confirmarea plății pe «Cui datorăm»",
      },
      supplierRun: (p, c, s, r) =>
        `furnizori: ${p}, confirmate: ${c}, sugestii: ${s}${Number(r) > 0 ? `, rămase: ${r}` : ""}`,
      paymentsRun: (sc, a, c) => `plăți: ${sc}, aplicate: ${a}, legături noi: ${c}`,
      statementDeleted: (n, r) =>
        `plăți: ${n}${r.length ? ` · achitare anulată: ${r.join(", ")}` : ""}`,
      bankApiImport: (ok, n, kind) =>
        ok
          ? `operații noi: ${n}`
          : `neîncărcat: ${
              kind === "invalid_keys"
                ? "banca nu a acceptat cheile"
                : kind === "forbidden"
                  ? "banca a refuzat accesul"
                  : kind === "unavailable"
                    ? "banca nu a răspuns"
                    : "eroare a băncii"
            }`,
      jobNames: { efactura_sales: "e-Factura vânzări", efactura_purchases: "e-Factura achiziții", maib_statements: "Banca maib" },
      jobRetry: "reîncercare",
      jobSlots: { midday: "de zi (13:00)", evening: "de seară (18:00)" },
      debtorPaid: { book: "în grupul contabilității", staff: "în chatul angajaților", failed: "mesajul nu a plecat" },
      bankApiHistory: "perioadă veche (după dată și sumă)",
      writeOffKinds: { cash_pko: "prin casă (PKO)", write_off: "fără bani" },
      jobFailed: (e) => `eșuat: ${e}`,
      jobRunning: "în curs…",
      jobAborted: "întreruptă: nu s-a terminat în 5 minute, restul — la următoarea rulare",
      jobStale: (at) => (at ? `nicio încărcare reușită din ${formatChisinauShort(at)}` : "nu s-a încărcat niciodată"),
      paymentTerm: (n) => `termen de plată ${n} zile`,
      moneyDecision: (v) => (v === "advance" ? "avans — factura va fi" : v === "refund" ? "de returnat banii" : "din nou pe «Azi»"),
      reminderChannels: { email: "e-mail", whatsapp: "WhatsApp", viber: "Viber", copy: "text copiat" },
      reminderOverdue: (a) => `restant ${a}`,
      reminderPaused: (r) => `în pauză${r ? `: ${r}` : ""}`,
      reminderSettings: (i, l, sname) => `o dată la ${i} zile · ${String(l ?? "ru").toUpperCase()}${sname ? ` · ${sname}` : ""}`,
      ruleModes: { expense: "Cheltuială", stock: "Stoc", mixed: "Mixt", none: "regulă scoasă" },
      expenseCategories: expenseCategoryLabels("ro"),
      ruleApplied: (ig, re, po) =>
        [Number(ig) > 0 ? `rânduri fără stoc: ${ig}` : "", Number(re) > 0 ? `din nou de analizat: ${re}` : "", Number(po) > 0 ? `înregistrate pe stoc: ${po}` : ""]
          .filter(Boolean)
          .join(" · ") || "rândurile nu s-au schimbat",
      stockCutoff: (day, ig, re) =>
        `${day ? `până la ${day}` : "data scoasă"}${Number(ig) > 0 ? ` · rânduri amânate: ${ig}` : ""}${Number(re) > 0 ? ` · întoarse la analiză: ${re}` : ""}`,
      bulkConfirm: (min, done, sk) => `încredere ≥ ${min}% · confirmate: ${done}${Number(sk) > 0 ? ` · sărite: ${sk}` : ""}`,
      supplierTerm: (n) => `${n} zile`,
      paymentStatus: PAYMENT_STATUS_RO,
      paymentInstruction: (id) => `maib ${id}`,
      paymentDoc: (n) => `nr. ${n}`,
      paymentLinked: (n) => `găsit în extras, facturi legate: ${n}`,
      paymentLocal: "marcat manual, fără bancă",
    }),
    openFull: "Tot jurnalul",
  },
};

// ─── EN ──────────────────────────────────────────────────────────────────────

const VAT_EN: Record<VatAnomalyReason, string> = {
  vat_negative: "VAT is negative",
  vat_over_total: "VAT exceeds the invoice total",
  vat_over_rate: "VAT above 20 % of the amount — impossible",
  sum_mismatch: "amount ex. VAT + VAT ≠ invoice total",
  lines_mismatch: "line VAT does not match the invoice VAT",
};

const CATEGORY_EN: Record<CounterpartyCategoryCode, string> = {
  supplier: "Supplier",
  customer: "Client",
  tax: "Taxes",
  own: "Own accounts",
  bank: "Bank",
  staff: "Staff / director",
  courier: "Courier",
  no_efactura: "No e-Factura (rent, acts, paper invoices)",
  other: "Other",
};

const EN: SettlementExtraLabels = {
  views: { who: "Who owes whom", balances: "Balances", checks: "To check", journal: "Journal" },
  checks: {
    hint: "Automatic hints where the settlements may contain an error. «Checked» hides a hint until the documents behind it change.",
    allTypes: "All",
    types: {
      duplicate_sale: "Duplicate own invoice",
      payment_without_invoice: "Payment without invoice",
      supplier_overpaid: "Paid a supplier ahead",
      duplicate_payment: "Double payment",
      supplier_unpaid: "Supplier unpaid past term",
      payment_unmatched: "Payment not linked",
      card_unattributed: "Card not sorted",
      low_confidence_sales: "Weak auto-match",
      vat_anomaly: "VAT",
      receipt_and_bank: "B/f + transfer",
      over_allocated: "Linked above invoice total",
      stale_link: "Stale link",
      receipt_early: "Receipt before the invoice",
      receipt_shared: "One receipt on two invoices",
      paper_like_efactura: "Paper invoice looks like an e-Factura",
    },
    text: (s, money, date) => {
      const docList = docsOf(s);
      const n = s.count ?? 1;
      switch (s.type) {
        case "duplicate_sale":
          return `Two of our invoices of ${money(s.amount)} (${docList}) but only one payment of that amount — possible duplicate.`;
        case "payment_without_invoice":
          return `The client paid ${money(s.amount)} (${countEn(n, "payment", "payments")}) with no invoice of ours nearby (±60 days).`;
        case "supplier_overpaid":
          return `We paid the supplier ${money(s.amount)} more than they invoiced.`;
        case "duplicate_payment":
          return `The same amount ${money(s.amount)} was paid twice within 7 days (PO ${docList}) with fewer than two invoices for it.`;
        case "supplier_unpaid":
          return `${countEn(n, "supplier invoice", "supplier invoices")} unpaid for ${money(s.amount)}; the oldest — ${s.ageDays != null ? countEn(s.ageDays, "day", "days") : "?"} (${date(s.date)}).${docList ? ` ${docList}` : ""}`;
        case "payment_unmatched":
          return `${countEn(n, "payment", "payments")} of ours for ${money(s.amount)} older than 30 days ${n === 1 ? "is" : "are"} not linked to any invoice.${docList ? ` PO: ${docList}` : ""}`;
        case "card_unattributed": {
          const c = s.count ?? 0;
          return `${countEn(c, "card purchase", "card purchases")} for ${money(s.amount)} ${c === 1 ? "is" : "are"} linked neither to a supplier nor to «not a supplier».`;
        }
        case "low_confidence_sales":
          return `${countEn(n, "auto-match", "auto-matches")} of payments for ${money(s.amount)} with confidence from ${s.confidence ?? 0}% — nobody confirmed.${docList ? ` Invoices: ${docList}` : ""}`;
        case "vat_anomaly":
          return `${s.side === "sales" ? "Our invoice" : "Supplier invoice"} ${docList}: ${s.vatReason ? VAT_EN[s.vatReason] : "odd VAT"} (VAT ${money(s.amount)}).`;
        case "receipt_and_bank":
          return `Invoice ${s.documents[0] ?? ""} was paid on the spot (B/f) and there is also a transfer of the same ${money(s.amount)} (PO ${s.documents[1] ?? "—"}) — possible double payment.`;
        case "over_allocated":
          return `Invoice ${docList} has ${money(s.amount)} more payments linked than its total (did the invoice shrink?). The excess is ignored — unlink or relink the payment.`;
        case "receipt_early":
          return `Invoice ${s.documents[0] ?? ""} of ${date(s.date)} for ${money(s.amount)} is marked paid by receipt «${s.documents[1] ?? ""}» — ${s.ageDays ?? 0} days before the invoice. If the receipt is from another sale, the real payment may sit in «Money without an invoice».`;
        case "receipt_shared":
          return `The same receipt «${s.documents[0] ?? ""}» is on ${n} invoices (${s.documents.slice(1).join(", ")}) for ${money(s.amount)}. Check that it paid them all.`;
        case "paper_like_efactura":
          return `Paper invoice ${s.documents[0] ?? ""} of ${date(s.date)} for ${money(s.amount)} looks like e-Factura ${s.documents[1] ?? ""} of the same supplier (same total, close dates). If it is one delivery, it counts twice — delete the paper invoice.`;
        case "stale_link":
          return `${countEn(n, "confirmed link", "confirmed links")} for ${money(s.amount)} no longer ${n === 1 ? "applies" : "apply"}: the payment now belongs to another supplier or the invoice was cancelled.${docList ? ` Invoices: ${docList}` : ""} ${n === 1 ? "It is ignored — unlink it." : "They are ignored — unlink them."}`;
      }
    },
    action: {
      duplicate_sale: "Open card",
      payment_without_invoice: "Open card",
      supplier_overpaid: "Open card",
      duplicate_payment: "Open card",
      supplier_unpaid: "Match payments",
      payment_unmatched: "Link payments",
      card_unattributed: "To «Card payments»",
      low_confidence_sales: "Open in «Reconciliation»",
      vat_anomaly: "Open card",
      receipt_and_bank: "Open card",
      over_allocated: "Match payments",
      stale_link: "Match payments",
      receipt_early: "Open card",
      receipt_shared: "Open card",
      paper_like_efactura: "Open card",
    },
    open: "Open",
    dismiss: "Checked",
    dismissTitle: "Mark as checked",
    note: "Comment",
    notePlaceholder: "Why it is fine (optional)",
    save: "Save",
    cancel: "Cancel",
    restore: "Restore",
    showDismissed: (n) => `Show checked (${n})`,
    hideDismissed: "Hide checked",
    dismissedBy: (by, at, note) => `Checked${by ? `: ${by}` : ""}, ${at}${note ? ` — ${note}` : ""}`,
    empty: "No hints for this filter.",
    emptyAll: "All clean — no hints.",
    unavailable: "Hints could not be built right now. Try reloading the page.",
    matchingNotRun:
      "Supplier payment matching has not run yet — the «unpaid» and «payment not linked» checks start after it.",
    runMatching: "Match supplier payments",
    running: (done, total) => `Matching… ${done} of ${total}`,
    runDone: (s, c) => `Done: auto-confirmed — ${c}, hints to review — ${s}.`,
    error: "Could not save.",
    count: (n) => countEn(n, "hint", "hints"),
  },
  match: {
    title: "Supplier payments by invoice",
    hint: "Which of our payments closed which invoice. The balance is per IDNO as a whole — these links only explain it by document.",
    status: {
      paid: "Paid",
      partial: "Partly",
      unpaid: "Unpaid",
      receipt: "Paid on the spot (B/f)",
      cash: "In cash",
      credit: "Credit note",
      before_start: "Before accounting start",
    },
    staleTitle: "Stale link",
    staleHint: "The payment now belongs to another supplier or the invoice was cancelled — these links are ignored.",
    staleReason: { payment_moved: "payment belongs to another supplier", invoice_gone: "invoice cancelled / not valid" },
    creditOffset: (m) => `credit −${m}`,
    overAllocated: (m) => `over-linked by ${m}`,
    invoices: "Supplier invoices",
    payments: "Our payments",
    suggestions: "Suggestions",
    noSuggestions: "No suggestions. Press «Find» to look for links.",
    autoRun: "Find",
    autoRunning: "Finding…",
    autoDone: (s, c) => `Auto-confirmed: ${c}, suggestions: ${s}.`,
    confirm: "Confirm",
    reject: "Reject",
    confirmAll: (n) => `Confirm all ≥ 80% (${n})`,
    link: "Link",
    linkTitle: "Link payment to invoices",
    linkHint: "Tick invoices and amounts. Nothing above the payment or the invoice rest is allocated.",
    linkSave: "Link",
    linkAmount: "Amount",
    linkOpen: (m) => `unpaid ${m}`,
    linkOverPayment: "Above the payment rest",
    linkOverInvoice: "Above the invoice rest",
    undo: "Unlink",
    undoConfirm: "Unlink the payment from the invoice?",
    rejectedTitle: "Rejected",
    rejectedHint: "«Restore» lifts the rejection and re-runs matching — the suggestion shows up in the list again.",
    rejectedAt: (d) => `rejected ${d}`,
    restore: "Restore",
    paidOf: (paid, total) => `${paid} of ${total}`,
    linkedTo: "Links",
    auto: "auto",
    manual: "manual",
    bank: "Transfer",
    card: "Card",
    left: (m) => `unallocated ${m}`,
    noInvoices: "No invoices from this supplier.",
    noPayments: "No payments of ours to this IDNO.",
    error: "Could not complete the action.",
    saved: "Saved",
    skipped: (n) => `Skipped: ${n} (already allocated)`,
    showAll: (n) => `Show all (${n})`,
    confidence: (n) => `${n}%`,
  },
  journal: {
    title: "Action log",
    recentTitle: "Recent actions",
    hint: "Who matched payments, changed categories, card links and opening balances, and when.",
    allActions: "All actions",
    allUsers: "All users",
    autoUser: "Automatic",
    unrejectAction: "Restored a rejected suggestion",
    sendUnknownAction: "The bank did not answer — check the payment order in maib",
    paymentTermAction: "Changed the clients' payment term",
    idnoFilter: "IDNO",
    actions: {
      match: "Matched a payment",
      unmatch: "Removed a match",
      auto_match: "Auto-match (Reconciliation)",
      auto_confirm: "Auto-confirmed supplier payment",
      supplier_auto_match: "Supplier payment matching",
      confirm: "Confirmed a link",
      reject: "Rejected a suggestion",
      unconfirm: "Unlinked a payment",
      manual_allocate: "Linked manually",
      category_set: "Category",
      card_alias_set: "Card link",
      opening_balance_set: "Opening balance",
      opening_balance_removed: "Deleted opening balance",
      check_dismissed: "Checked",
      check_restored: "Restored a hint",
      cash_paid_marked: "Paid in cash",
      cash_paid_unmarked: "Removed «in cash»",
      cutover_set: "Changed the accounting start date",
      statement_deleted: "Deleted a bank statement",
      bank_api_import: "Bank statement (maib API)",
      job_run: "Nightly load",
      job_stale_alert: "Data out of date (warning)",
      auto_replan: "Auto re-plan: payment citing its invoice took it back",
      replan: "Moved payment to the invoice cited in the purpose",
      money_decision: "Money without an invoice",
      debt_reminder: "Sent a payment reminder",
      debt_reminder_failed: "Reminder e-mail not sent",
      debt_contact_set: "Reminder contacts",
      reminder_settings_set: "Reminder settings",
      supplier_rule_set: "Supplier rule",
      purchases_cutoff_set: "Stock accounting start date",
      supplier_alloc_bulk_confirm: "Confirmed supplier payments in bulk",
      supplier_term_set: "Supplier payment term",
      supplier_payment_created: "Payment order created in maib",
      supplier_payment_failed: "Payment order not created",
      supplier_payment_status: "Payment order status",
      supplier_bic_set: "Supplier BIC",
      paper_invoice_create: "Added a paper invoice",
      paper_invoice_update: "Edited a paper invoice",
      paper_invoice_delete: "Deleted a paper invoice",
      paper_invoice_confirm: "Paper invoice checked",
      supplier_pay_again: "Payment order for an invoice that already seemed paid (chosen on purpose)",
      payment_ignored: "Payment marked «Ignore»",
      payment_unignored: "Payment taken back from «Ignored»",
      card_paid_marked: "Paid by company card",
      telegram_confirm: "Telegram entry checked",
      telegram_reject: "Telegram entry turned down",
      telegram_cancel: "Telegram entry closed",
      telegram_unmute: "The bot asks about the supplier again",
      telegram_group_migrated: "The Telegram group changed its id (supergroup) — update TELEGRAM_BOOK_CHAT_ID",
      debtor_paid_notice: "Debtors paid (Telegram message)",
      invoice_write_off: "Invoice balance closed",
      invoice_write_off_undo: "Balance closing undone",
    },
    colAt: "When",
    colUser: "Who",
    colAction: "Action",
    colParty: "Counterparty",
    colAmount: "Amount",
    colDetails: "Details",
    empty: "No entries.",
    prev: "Previous",
    next: "Next",
    page: (p, n, t) => `page ${p} of ${n} · ${countEn(t, "entry", "entries")}`,
    details: makeDetails({
      money: (n) => formatMoney(n.toFixed(2), "MDL", "en"),
      checkTypes: () => EN.checks.types,
      aborted: "aborted (timeout)",
      reasonText: (r) => supplierReasonText(r, "en"),
      categories: CATEGORY_EN,
      categoryReset: "reset (auto)",
      cardReset: "reset (auto)",
      notSupplier: "not a supplier",
      pp: "PO",
      asOf: (d) => `as of ${d}`,
      cutover: (d, n) => `from ${d} · carry-over ${n} mo.`,
      cashSources: { till: "from the till", owner: "owner personally", staff: "employee's own money", unknown: "source unknown" },
      cashPaidOn: (d) => `paid ${d}`,
      startedBy: (name) => `started by ${name}`,
      autoTrigger: {
        bank_import: "automatic, after a statement import",
        category: "automatic, after a category change",
        purchase_sync: "automatic, after an invoice sync",
        payables: "automatic, before confirming a payment on «Who we owe»",
      },
      supplierRun: (p, c, s, r) =>
        `suppliers: ${p}, confirmed: ${c}, suggestions: ${s}${Number(r) > 0 ? `, left: ${r}` : ""}`,
      paymentsRun: (sc, a, c) => `payments: ${sc}, applied: ${a}, new links: ${c}`,
      statementDeleted: (n, r) =>
        `payments: ${n}${r.length ? ` · no longer paid: ${r.join(", ")}` : ""}`,
      bankApiImport: (ok, n, kind) =>
        ok
          ? `new transactions: ${n}`
          : `not loaded: ${
              kind === "invalid_keys"
                ? "the bank rejected the keys"
                : kind === "forbidden"
                  ? "the bank denied access"
                  : kind === "unavailable"
                    ? "the bank did not answer"
                    : "bank error"
            }`,
      jobNames: { efactura_sales: "e-Factura sales", efactura_purchases: "e-Factura purchases", maib_statements: "maib bank" },
      jobRetry: "retry",
      jobSlots: { midday: "midday (13:00)", evening: "evening (18:00)" },
      debtorPaid: { book: "to the bookkeeping group", staff: "to the staff chat", failed: "message not sent" },
      bankApiHistory: "old period (by date and amount)",
      writeOffKinds: { cash_pko: "through the cash desk (PKO)", write_off: "without money" },
      jobFailed: (e) => `failed: ${e}`,
      jobRunning: "running…",
      jobAborted: "cut off: did not finish within 5 minutes, the rest goes to the next run",
      jobStale: (at) => (at ? `no successful load since ${formatChisinauShort(at)}` : "never loaded yet"),
      paymentTerm: (n) => `payment term ${n} days`,
      moneyDecision: (v) => (v === "advance" ? "advance — invoice to follow" : v === "refund" ? "refund the money" : "back on «Today»"),
      reminderChannels: { email: "e-mail", whatsapp: "WhatsApp", viber: "Viber", copy: "text copied" },
      reminderOverdue: (a) => `overdue ${a}`,
      reminderPaused: (r) => `paused${r ? `: ${r}` : ""}`,
      reminderSettings: (i, l, sname) => `every ${i} days · ${String(l ?? "ru").toUpperCase()}${sname ? ` · ${sname}` : ""}`,
      ruleModes: { expense: "Expense", stock: "Stock", mixed: "Mixed", none: "rule removed" },
      expenseCategories: expenseCategoryLabels("en"),
      ruleApplied: (ig, re, po) =>
        [Number(ig) > 0 ? `non-stock lines: ${ig}` : "", Number(re) > 0 ? `back to review: ${re}` : "", Number(po) > 0 ? `posted to stock: ${po}` : ""]
          .filter(Boolean)
          .join(" · ") || "no lines changed",
      stockCutoff: (day, ig, re) =>
        `${day ? `before ${day}` : "date cleared"}${Number(ig) > 0 ? ` · lines set aside: ${ig}` : ""}${Number(re) > 0 ? ` · back to review: ${re}` : ""}`,
      bulkConfirm: (min, done, sk) => `confidence ≥ ${min}% · confirmed: ${done}${Number(sk) > 0 ? ` · skipped: ${sk}` : ""}`,
      supplierTerm: (n) => `${n} days`,
      paymentStatus: PAYMENT_STATUS_EN,
      paymentInstruction: (id) => `maib ${id}`,
      paymentDoc: (n) => `no. ${n}`,
      paymentLinked: (n) => `found in the statement, invoices linked: ${n}`,
      paymentLocal: "marked by hand, no bank call",
    }),
    openFull: "Full log",
  },
};

/** Exposed for tests (every leaf filled, RO without Cyrillic). */
export const SETTLEMENT_EXTRA_LABELS: Readonly<Record<Locale, SettlementExtraLabels>> = { ru: RU, ro: RO, en: EN };

export function getSettlementExtraLabels(locale: Locale): SettlementExtraLabels {
  return SETTLEMENT_EXTRA_LABELS[locale] ?? RU;
}
