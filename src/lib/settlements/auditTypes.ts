/** «Журнал» action codes and DTOs (no Prisma — safe for client components). */

export const AUDIT_ACTIONS = [
  "match",
  "unmatch",
  "auto_match",
  "auto_confirm",
  "supplier_auto_match",
  "confirm",
  "reject",
  "unconfirm",
  "manual_allocate",
  "category_set",
  "card_alias_set",
  "opening_balance_set",
  "opening_balance_removed",
  "check_dismissed",
  "check_restored",
  /** «Оплачено наличными» set / removed on a supplier invoice. */
  "cash_paid_marked",
  "cash_paid_unmarked",
  /** «Дата начала учёта» / carry-over months changed (super admin). */
  "cutover_set",
  /** A bank statement (with its payments and their links) was deleted. */
  "statement_deleted",
  /** «Выписка из банка (API maib)»: one entry per real import run (ok or failed). */
  "bank_api_import",
  /** Nightly data job run (e-Factura sales / purchases, MAIB statements): ok, skipped or failed. */
  "job_run",
  /** Watchdog: a nightly job had no successful run for more than 26 h (staff chat alerted). */
  "job_stale_alert",
  /**
   * A payment citing its invoice with the exact amount took the invoice back
   * from lower-confidence AUTO allocations (auto run / confirmed by a person).
   */
  "auto_replan",
  "replan",
  /** «Деньги без фактуры»: «Аванс — фактура будет» / «Вернуть деньги» set or taken back. */
  "money_decision",
  /** «Напомнить»: a payment reminder sent (e-mail) or confirmed as sent (WhatsApp / Viber / copied text). */
  "debt_reminder",
  /** A reminder e-mail the provider did not accept (does not count as reminded). */
  "debt_reminder_failed",
  /** «Контакты для напоминаний» saved on the firm card. */
  "debt_contact_set",
  /** «Напоминания» settings (interval, language, sender name) changed. */
  "reminder_settings_set",
  /** «Разбор по поставщикам»: a supplier rule set / changed / removed and applied to its invoices. */
  "supplier_rule_set",
  /** «До начала учёта склада» date set / moved / cleared (open purchase lines set aside or restored). */
  "purchases_cutoff_set",
  /** «Оплаты на подтверждение»: «Подтвердить все с уверенностью ≥ N» (one summary entry). */
  "supplier_alloc_bulk_confirm",
  /** «Срок оплаты поставщикам» changed. */
  "supplier_term_set",
  /** Stage 4: a payment order created in maib business by the API (waits for a signature there). */
  "supplier_payment_created",
  /** Stage 4: a payment order the bank refused, or whose sending ended without an answer. */
  "supplier_payment_failed",
  /** Stage 4: a payment order changed state (bank state query, statement match, «Отметить отменённой»). */
  "supplier_payment_status",
  /** Stage 4: a BIC typed by hand for a supplier's bank account. */
  "supplier_bic_set",
  /** «Бумажная накладная»: a paper supplier invoice entered / edited / deleted / checked («Верно»). */
  "paper_invoice_create",
  "paper_invoice_update",
  "paper_invoice_delete",
  "paper_invoice_confirm",
  /** «Оплатить ещё раз»: a payment order for invoices that already seemed paid by our payment, chosen on purpose. */
  "supplier_pay_again",
  /** A bank payment set aside with «Игнорировать» / brought back («вернуть из игнорирования»). */
  "payment_ignored",
  "payment_unignored",
  /** «Оплачено картой фирмы» set on a supplier invoice (receipt mark, like a B/f card receipt). */
  "card_paid_marked",
  /** «Из Telegram»: the owner checked a bot entry («Верно») / turned it down («Отклонить»). */
  "telegram_confirm",
  "telegram_reject",
  /** «Из Telegram» (stage 2): a «Купил» note / a bot question closed on the admin page; a supplier asked about again. */
  "telegram_cancel",
  "telegram_unmute",
  /** The staff Telegram group became a supergroup (its id changed: TELEGRAM_BOOK_CHAT_ID must be updated). */
  "telegram_group_migrated",
  /** After a real bank import: payments from clients who owed us, told in Telegram (one entry per run). */
  "debtor_paid_notice",
  /** «Закрыть остаток»: the small unpaid remainder of a sales invoice closed (ПКО / without money) / the closing taken back. */
  "invoice_write_off",
  "invoice_write_off_undo",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export function isAuditAction(v: unknown): v is AuditAction {
  return typeof v === "string" && (AUDIT_ACTIONS as readonly string[]).includes(v);
}

export interface AuditLogDto {
  id: string;
  at: string;
  userName: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  counterpartyIdno: string | null;
  amount: number | null;
  details: Record<string, unknown> | null;
}

export interface AuditLogResponse {
  entries: AuditLogDto[];
  total: number;
  page: number;
  pageSize: number;
  /** Distinct user names for the filter. */
  users: string[];
}
