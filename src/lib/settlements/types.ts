import type { CashPaidSummary } from "./cashPaid";
import type { CutoverDto } from "./cutover";

/**
 * «Взаиморасчёты» DTOs shared by the API and the admin screen (no Prisma).
 * Amounts are MDL numbers rounded to cents. Sign convention everywhere:
 * positive = the counterparty owes us, negative = we owe them.
 */

export const COUNTERPARTY_CATEGORIES = [
  "supplier",
  "customer",
  "tax",
  "own",
  "bank",
  "staff",
  "courier",
  /** Paid without e-Factura (rent, acts, paper invoices): no debt computed. */
  "no_efactura",
  "other",
] as const;

export type CounterpartyCategoryCode = (typeof COUNTERPARTY_CATEGORIES)[number];

export function isCounterpartyCategory(v: unknown): v is CounterpartyCategoryCode {
  return typeof v === "string" && (COUNTERPARTY_CATEGORIES as readonly string[]).includes(v);
}

/**
 * Where the category comes from: set by hand, built-in default, guessed from
 * invoices, or an operational IDNO from «Сверка → Не клиенты».
 */
export type CategorySource = "manual" | "default" | "auto" | "operational";

export type SettlementState =
  /** Client owes us (sales side open). */
  | "they_owe"
  /** We owe a supplier (purchase side open). */
  | "we_owe"
  /** We paid a supplier more than they invoiced. */
  | "we_overpaid"
  /** A client paid more than we invoiced. */
  | "they_overpaid"
  | "settled"
  /** No invoices either way and no category — the owner should classify. */
  | "unclassified"
  /** Taxes, own accounts, bank, staff, courier, no e-Factura — not a trading party. */
  | "service";

export type SettlementFlagKind =
  /** Two equal sales invoices within 90 days but only one payment of that amount. */
  | "duplicate_sale"
  /** Incoming payment with no sales invoice ±60 days while the client is in credit. */
  | "payment_without_invoice"
  /** Paid to a supplier more than they invoiced. */
  | "supplier_overpaid"
  /** Same amount paid to a supplier twice within 30 days, one invoice of that amount. */
  | "duplicate_payment";

export interface SettlementFlag {
  kind: SettlementFlagKind;
  amount: number;
  /** ISO dates of the documents / payments involved. */
  dates: string[];
  /** Invoice numbers or payment document numbers involved. */
  documents: string[];
}

export interface SettlementRow {
  idno: string;
  name: string;
  category: CounterpartyCategoryCode | null;
  categorySource: CategorySource | null;
  /** Category without the manual row: what «Авто» in the picker goes back to. */
  autoCategory: CounterpartyCategoryCode | null;
  autoCategorySource: Exclude<CategorySource, "manual"> | null;
  /** Our sales invoices (+ pre-e-Factura settlements), as in «Должники». */
  salesInvoiced: number;
  /** Money they paid us (third-party payers attributed, refunds deducted, B/f receipts). */
  receivedFromThem: number;
  /** Their (supplier) invoices to us. */
  purchasesInvoiced: number;
  /** Our transfers to them (TD=1, refunds excluded) + card purchases + B/f receipts + cash marks. */
  paidToThem: number;
  /** Part of paidToThem paid by company card (attributed card purchases). */
  paidByCard: number;
  /** Part of paidToThem: their invoices paid on the spot by fiscal receipt (B/f). */
  paidByReceipt: number;
  /** Part of paidToThem: their invoices marked «Оплачено наличными» (till / owner). */
  paidByCash: number;
  /** salesInvoiced − receivedFromThem; > 0 they owe, < 0 they overpaid. */
  salesNet: number;
  /** purchasesInvoiced − paidToThem; > 0 we owe, < 0 we overpaid. */
  purchaseNet: number;
  /**
   * Opening balance at the party's start, + they owe us; 0 when none: the
   * manual one («Задать», dated on/after the start) or the automatic one
   * (net of the carry-over window documents).
   */
  openingBalance: number;
  /** Where the opening comes from; null without a cutover and opening. */
  openingSource?: "auto" | "manual" | null;
  /** openingBalance + salesNet − purchaseNet. */
  balance: number;
  state: SettlementState;
  flags: SettlementFlag[];
  salesInvoiceCount: number;
  purchaseInvoiceCount: number;
  lastActivity: string | null;
  /**
   * they_owe / we_owe: issue date (ISO) of the oldest invoice still not fully
   * covered (FIFO, see debtAge.ts); null for other states or when undated.
   */
  debtSince: string | null;
  /** Chișinău calendar days since `debtSince`; null with it. */
  debtDays: number | null;
  /** Invoices still (partly) open on the owing side; 0 when none. */
  openInvoiceCount: number;
  /**
   * they_owe only: the part of the balance on invoices older than the payment
   * term («Срок оплаты», accounting settings), MDL; 0 otherwise.
   */
  overdue: number;
  /**
   * they_owe only (0 otherwise), MDL; current + prior + unsigned = balance.
   * Current: open invoices from «Дата начала учёта», signed by the buyer.
   */
  debtCurrent: number;
  /** Opening / invoices before the start («прошлые годы»), plus a rest no dated document carries. */
  debtPrior: number;
  /** Open invoices from the start the buyer has not signed in e-Factura (status 7). */
  debtUnsigned: number;
  /** Part of debtUnsigned on invoices that look like duplicates («аннулировать в e-Factura»). */
  debtDuplicate: number;
  /** Latest incoming payment from them (ISO), null when none. */
  lastPaymentInAt: string | null;
  /** Latest payment to them: bank, card, B/f (ISO), null when none. */
  lastPaymentOutAt: string | null;
  /** Both our sales and their purchase invoices: the balance nets the two sides. */
  mutual: boolean;
}

export type AgingBucketKey = "0_30" | "31_60" | "61_90" | "91_180" | "180_plus";

/** One aging bucket by `debtDays`: rows and their balance (positive MDL). */
export interface AgingBucket {
  key: AgingBucketKey;
  count: number;
  sum: number;
}

export interface SettlementSummary {
  theyOwe: number;
  theyOweCount: number;
  weOwe: number;
  weOweCount: number;
  weOverpaid: number;
  weOverpaidCount: number;
  theyOverpaid: number;
  theyOverpaidCount: number;
  checkCount: number;
  unclassifiedCount: number;
  serviceCount: number;
  /** Purchase invoices still waiting for totals (backfill in progress). */
  purchasesWithoutTotals: number;
  /** «Нам должны» by debt age (rows without a dated invoice are left out). */
  theyOweAging: AgingBucket[];
  /** «Мы должны» by debt age. */
  weOweAging: AgingBucket[];
  /** Supplier invoices marked «Оплачено наличными» (live, not B/f), all parties. */
  cashPaid: CashPaidSummary;
  /** Part of the current «Нам должны» past the payment term (prior years and unsigned left out), MDL. */
  theyOweOverdue: number;
  /** «Нам должны» split: current period (signed), prior years, not signed by the buyer; MDL. */
  theyOweCurrent: number;
  theyOwePrior: number;
  theyOweUnsigned: number;
  /** Part of theyOweUnsigned that looks like duplicate invoices. */
  theyOweDuplicate: number;
  /** Clients with an overdue part. */
  theyOweOverdueCount: number;
}

export type CardMerchantSource = "alias" | "ignored" | "name" | "amount" | "mixed" | null;

/** Card purchases of one merchant (grouped by the normalized merchant key). */
export interface CardMerchantGroup {
  merchantKey: string;
  /** Latest merchant spelling from the bank. */
  merchantRaw: string;
  count: number;
  sum: number;
  lastDate: string;
  /** Purchases of this merchant attributed to a supplier. */
  attributedCount: number;
  attributedSum: number;
  /** Supplier when all attributed purchases go to one IDNO (alias / name). */
  idno: string | null;
  idnoName: string | null;
  source: CardMerchantSource;
}

export interface CardPaymentsSummary {
  attributedCount: number;
  attributedSum: number;
  unattributedCount: number;
  unattributedSum: number;
  /** Marked «Не поставщик» (stay bank rows). */
  ignoredCount: number;
  ignoredSum: number;
  byAmountCount: number;
  merchants: CardMerchantGroup[];
}

export const CHECK_TYPES = [
  "duplicate_sale",
  "payment_without_invoice",
  "supplier_overpaid",
  "duplicate_payment",
  "supplier_unpaid",
  "payment_unmatched",
  "card_unattributed",
  "low_confidence_sales",
  "vat_anomaly",
  "receipt_and_bank",
  "over_allocated",
  "stale_link",
  /** Our invoice marked paid by a B/f receipt dated well before the invoice (from the invoice XML). */
  "receipt_early",
  /** One B/f receipt written on two or more of our invoices to the same buyer. */
  "receipt_shared",
  /** A «Бумажная накладная» and an e-Factura of the same supplier, total (±0.01) and dates (±10 days). */
  "paper_like_efactura",
] as const;

/** «Проверить»: kinds of automatic signals. */
export type CheckType = (typeof CHECK_TYPES)[number];

export type VatAnomalyReason = "vat_negative" | "vat_over_total" | "vat_over_rate" | "sum_mismatch" | "lines_mismatch";

export interface CheckDismissalDto {
  note: string | null;
  by: string | null;
  at: string;
}

export interface CheckSignal {
  /** Stable across reloads while the underlying documents stay the same. */
  key: string;
  type: CheckType;
  /** Counterparty (null = global, e.g. card purchases). */
  idno: string | null;
  name: string | null;
  amount: number;
  /** Most relevant date (ISO). */
  date: string | null;
  /** Invoice / payment documents involved (first few). */
  documents: string[];
  count?: number;
  ageDays?: number;
  confidence?: number;
  side?: "sales" | "purchase";
  vatReason?: VatAnomalyReason;
  /** Set when marked «Проверено». */
  dismissal?: CheckDismissalDto | null;
}

export interface SettlementChecks {
  signals: CheckSignal[];
  /** Undismissed signals. */
  activeCount: number;
  /** Supplier matching has been run at least once (signals 5–6 need it). */
  matchingRan: boolean;
}

export interface SettlementsResponse {
  rows: SettlementRow[];
  summary: SettlementSummary;
  cardPayments: CardPaymentsSummary;
  /** «Проверить» signals; null when they could not be built. */
  checks?: SettlementChecks | null;
  /** «Дата начала учёта» the report was built with. */
  cutover?: CutoverDto | null;
  /** «Срок оплаты, дней» the overdue parts were computed with. */
  paymentTermDays?: number;
  generatedAt: string;
}

export type LedgerEntryKind =
  /** Balance carried over from before (1C), set by hand on the card. */
  | "opening_balance"
  | "sale_invoice"
  | "payment_in"
  | "receipt"
  | "historical_invoice"
  | "refund"
  | "purchase_invoice"
  | "payment_out"
  /** Company-card purchase attributed to this supplier. */
  | "card_payment_out"
  /** Their invoice paid on the spot by fiscal receipt (B/f). */
  | "receipt_out"
  /** Their invoice marked «Оплачено наличными» (till / owner's pocket). */
  | "cash_out"
  /** «Закрыть остаток» without money: the remainder of our invoice we decided not to collect. */
  | "write_off"
  /** «Закрыть остаток» through the cash desk (ПКО): the remainder of our invoice paid in cash. */
  | "cash_pko";

export interface LedgerEntry {
  kind: LedgerEntryKind;
  date: string | null;
  document: string;
  description: string | null;
  /** Signed effect on the balance: + they owe more, − we owe more. */
  amount: number;
  /** Running balance after this entry. */
  balance: number;
  /** Third-party payer for an incoming payment. */
  payerName?: string | null;
  /** receipt_out: "card" | "cash" | null. */
  receiptMethod?: string | null;
  /** cash_out: "till" | "owner" | "staff" | "unknown". */
  cashSource?: string | null;
  /** opening_balance: computed from the carry-over window («авто») or set by hand. */
  openingSource?: "auto" | "manual" | null;
  /** card_payment_out: how it was attributed. */
  cardSource?: "alias" | "name" | "amount" | null;
  /** purchase_invoice: «Бумажная накладная» (entered from photos, not from e-Factura). */
  paper?: boolean;
  /** purchase_invoice (paper): not checked yet («на проверке»). */
  paperPending?: boolean;
  /** sale_invoice: not signed by the buyer in e-Factura (status 7) / looks like a duplicate. */
  signMark?: { unsigned: boolean; duplicate: boolean };
  /** write_off / cash_pko: the sales invoice whose remainder was closed (for «Отменить»). */
  writeOffInvoiceId?: string;
}

export interface OpeningBalanceDto {
  /** YYYY-MM-DD. */
  asOfDate: string;
  amount: number;
  note: string | null;
  updatedAt: string;
}

/** Inclusive calendar days (Chișinău), YYYY-MM-DD; null = open end. */
export interface SettlementPeriod {
  from: string | null;
  to: string | null;
}

/** Turnover inside a period (opening balance row excluded). */
export interface SettlementPeriodTotals {
  /** Sum of entries that raise their debt to us. */
  debit: number;
  /** Sum of entries that lower it (as a positive number). */
  credit: number;
  /** Our invoices (e-Factura + paper), «выставлено нами». */
  salesInvoiced: number;
  /** Their payments to us, refunds deducted. */
  received: number;
  /** Their invoices to us. */
  purchasesInvoiced: number;
  /** Our payments to them: bank + card + B/f + cash marks. */
  paid: number;
  paidByCard: number;
  paidByReceipt: number;
  paidByCash: number;
}

export interface SettlementLedgerResponse {
  idno: string;
  name: string;
  category: CounterpartyCategoryCode | null;
  categorySource: CategorySource | null;
  /** Category without the manual row: what «Авто» in the picker goes back to. */
  autoCategory: CounterpartyCategoryCode | null;
  autoCategorySource: Exclude<CategorySource, "manual"> | null;
  /** All entries (or the period's), chronological, running balance from `opening`. */
  entries: LedgerEntry[];
  /** Balance today (all entries). */
  balance: number;
  period: SettlementPeriod;
  /** Balance before the period start (0 without `from`). */
  opening: number;
  /** Balance after the period end. */
  closing: number;
  totals: SettlementPeriodTotals;
  openingBalance: OpeningBalanceDto | null;
  /** First document date (ISO), to warn when the opening date is after it. */
  firstDocumentDate: string | null;
  /** «Дата начала учёта» for this party; null = everything counts. */
  cutover?: LedgerCutover | null;
}

/** An entry dated before the party's start: shown in «Архив», not counted. */
export type ArchivedLedgerEntry = Omit<LedgerEntry, "balance"> & {
  /** Inside the carry-over window (not old: an unpaid rest of it carries over). */
  carried: boolean;
};

/** Parts of the automatic opening, MDL, + they owe us. */
export interface LedgerOpeningBreakdown {
  /** Net advances / overpayments of past years, carried in full. */
  advance: number;
  /** Unpaid window invoices (Oct–Dec), carried. */
  unpaidWindow: number;
  /** Old invoices paid after the start through a confirmed link (kept). */
  linkedOld: number;
  /** Uncovered rest of old invoices removed (signed: + a debt to us written off). */
  writtenOff: number;
  /** Both sides' write-offs as a positive amount. */
  writtenOffAbs: number;
}

export interface LedgerCutover extends CutoverDto {
  /** This party's start day (its manual opening day, else the start date). */
  partyStart: string;
  openingSource: "auto" | "manual";
  /** Opening at `partyStart`, + they owe us. */
  openingAmount: number;
  /** Automatic opening per side (sales / purchases), + they owe us; null for a manual one. */
  openingSplit: { sales: number; purchases: number } | null;
  /** Parts of the automatic opening; null for a manual one. */
  breakdown: LedgerOpeningBreakdown | null;
  /** A manual opening dated before the start: ignored. */
  manualIgnored: boolean;
  /** Documents before `partyStart`, chronological. */
  archive: ArchivedLedgerEntry[];
}
