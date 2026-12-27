/**
 * «Поставщики → К оплате» (bookkeeping stage 3): whom to pay and how much today.
 *
 * Per supplier we owe (settlements balance < 0): the amount owed comes from the
 * balance (invoices − every payment, B/f, cash, opening), so it never disagrees
 * with «Кому мы должны». The invoices behind it are the ones not covered by
 * confirmed payment links, newest first up to the amount owed (an unlinked
 * payment pays the oldest invoices first — the same FIFO as the debt age).
 * What is left over is debt without a listed invoice (opening balance, invoices
 * before «Дата начала учёта»).
 *
 * «Пора платить»: an invoice older than «Срок оплаты поставщикам»
 * (`AccountingSettings.supplierPaymentTermDays`, default 30) — the one number
 * for this page, «Сегодня» and the «Не оплачено поставщику» check. Pure.
 */
import { chisinauDaysSince } from "@/lib/settlements/debtAge";

export const DEFAULT_SUPPLIER_TERM_DAYS = 30;
export const MAX_SUPPLIER_TERM_DAYS = 365;
export const MIN_SUPPLIER_TERM_DAYS = 1;

/** Validated term (bad / missing values fall back to 30). */
export function normalizeSupplierTermDays(raw: unknown): number {
  const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  return typeof n === "number" && Number.isInteger(n) && n >= MIN_SUPPLIER_TERM_DAYS && n <= MAX_SUPPLIER_TERM_DAYS
    ? n
    : DEFAULT_SUPPLIER_TERM_DAYS;
}

/** «Пора платить»: more than `termDays` days since the invoice date. */
export function isSupplierInvoiceDue(days: number | null | undefined, termDays: number): boolean {
  return typeof days === "number" && days > termDays;
}

const cents = (n: number): number => Math.round(n * 100);
const mdl = (c: number): number => c / 100;

export interface PayableInvoiceInput {
  id: string;
  document: string;
  issueDate: Date | null;
  total: number;
  /** Not covered by confirmed links / credit notes (MDL, > 0). */
  left: number;
  /** From the carry-over window before «Дата начала учёта» (part of the opening balance). */
  beforeStart?: boolean;
  /** No confirmed payment link at all (status «не оплачена»): may be listed as «закрыта авансом». */
  noPayments?: boolean;
  /** Our payment that seems to pay it already (suggested link / cited number), waiting for a decision. */
  seemsPaid?: PayableSeemsPaid | null;
}

/**
 * «Похоже, уже оплачена»: a bank / card payment of ours that the matching points at
 * this invoice but nobody confirmed yet. Such an invoice is never picked by the
 * supplier checkbox, and a payment order for it needs an explicit «оплатить ещё раз»
 * (checked on the server too). Debt totals do not change.
 */
export interface PayableSeemsPaid {
  /** Suggested links of the shown payment to this invoice (confirm / reject them); empty = found by the cited number only, no stored suggestion yet. */
  allocationIds: string[];
  paymentId: string;
  paymentDate: string | null;
  paymentAmount: number | null;
  paymentKind: "bank" | "card" | null;
  paymentDocument: string | null;
  /** Part of that payment on this invoice (MDL). */
  amount: number;
  confidence: number;
  reason: string | null;
  /** Other payments suggested for the same invoice. */
  more: number;
  /** The payment is before «Дата начала учёта»: confirming it moves the opening balance. */
  beforeStart?: boolean;
}

export interface PayableInvoice {
  id: string;
  document: string;
  issueDate: string | null;
  total: number;
  /** Not covered by confirmed links / credit notes (MDL); stage 4 pays this. */
  left: number;
  /** Part of it to pay now (≤ left). */
  toPay: number;
  /** Chișinău days since the invoice date; null when undated. */
  days: number | null;
  due: boolean;
  /** Stage 4: in an active maib payment order (not selectable again; not «пора платить»). */
  order?: PayableOrderRef | null;
  /** Invoice from before «Дата начала учёта» behind the opening balance (chip «до учёта»). */
  beforeStart?: boolean;
  /**
   * No confirmed payment, but the firm balance treats it as paid by our earlier
   * unlinked payment (an advance): listed dimmed, `toPay` 0, never «пора платить»,
   * selectable — an order with it pays the selected invoices in full («по фактурам»).
   */
  coveredByAdvance?: boolean;
  /** «Похоже, уже оплачена: платёж … — подтвердите»; not picked by the supplier checkbox, paid again only on purpose. */
  seemsPaid?: PayableSeemsPaid | null;
  /**
   * «Попросили перечислить» (Telegram bot «Нужно перечисление», after «Верно»). Only listed
   * (= still unpaid) invoices carry it, so it disappears once the invoice is paid.
   */
  transferRequest?: PayableTransferRequest | null;
}

export interface PayableTransferRequest {
  byName: string | null;
  /** ISO time of the request. */
  at: string;
}

/**
 * Puts «Попросили перечислить» on the listed invoices that have it (by invoice id) — not on those
 * already in an active maib payment order (the transfer is under way: no chip, not in the filter count).
 */
export function attachTransferRequests(
  suppliers: readonly PayableSupplier[],
  requests: ReadonlyMap<string, PayableTransferRequest>,
): PayableSupplier[] {
  if (requests.size === 0) return [...suppliers];
  const wanted = (i: PayableInvoice) => requests.has(i.id) && !i.order;
  return suppliers.map((s) => {
    if (!s.invoices.some(wanted)) return s;
    return { ...s, invoices: s.invoices.map((i) => (wanted(i) ? { ...i, transferRequest: requests.get(i.id)! } : i)) };
  });
}

/** Invoices with «Попросили перечислить» (filter «Попросили перечислить (N)», pre-selection from «Из Telegram»). */
export function transferRequestedInvoices(suppliers: readonly PayableSupplier[]): PayableInvoice[] {
  return suppliers.flatMap((s) => s.invoices.filter((i) => i.transferRequest));
}

/** Active payment order an invoice is in. */
export interface PayableOrderRef {
  orderId: string;
  status: string;
  documentNumber: string;
}

/**
 * Invoices behind `owed` (MDL): newest first until it is covered, returned
 * oldest first. `withoutInvoice` = owed − what the invoices cover.
 */
export function payableInvoices(
  open: readonly PayableInvoiceInput[],
  owed: number,
  now: Date,
  termDays: number,
): { invoices: PayableInvoice[]; withoutInvoice: number; rest: PayableInvoiceInput[] } {
  let left = Math.max(cents(owed), 0);
  const newestFirst = [...open]
    .filter((i) => cents(i.left) > 0)
    .sort((a, b) => (b.issueDate?.getTime() ?? 0) - (a.issueDate?.getTime() ?? 0) || a.document.localeCompare(b.document));
  const picked: PayableInvoice[] = [];
  const rest: PayableInvoiceInput[] = [];
  for (const inv of newestFirst) {
    if (left <= 0) {
      rest.push(inv);
      continue;
    }
    const part = Math.min(cents(inv.left), left);
    left -= part;
    const days = inv.issueDate ? chisinauDaysSince(inv.issueDate, now) : null;
    picked.push({
      id: inv.id,
      document: inv.document,
      issueDate: inv.issueDate ? inv.issueDate.toISOString() : null,
      total: inv.total,
      left: mdl(cents(inv.left)),
      toPay: mdl(part),
      days,
      // Before «Дата начала учёта»: payable, but not «пора платить» (old debt is not today's work).
      due: !inv.beforeStart && isSupplierInvoiceDue(days, termDays),
      ...(inv.beforeStart ? { beforeStart: true } : {}),
      ...(inv.seemsPaid ? { seemsPaid: inv.seemsPaid } : {}),
    });
  }
  picked.reverse();
  // Not reached by the balance (oldest first): covered by unlinked payments / the opening.
  rest.reverse();
  return { invoices: picked, withoutInvoice: mdl(left), rest };
}

export interface SupplierBankDto {
  iban: string;
  bankName: string | null;
  bic: string | null;
  /** Stage 4: BIC typed by hand for this account (wins for payment orders). */
  manualBic?: string | null;
}

export interface PayableSupplier {
  idno: string;
  name: string;
  /** What we owe by the balance (MDL, > 0). */
  owed: number;
  invoices: PayableInvoice[];
  /** Owed but not on a listed invoice (opening balance, before the start date). */
  withoutInvoice: number;
  /** Oldest listed invoice, days; null when none. */
  oldestDays: number | null;
  /** «Пора платить» part. */
  dueAmount: number;
  dueCount: number;
  lastPaymentAt: string | null;
  bank: SupplierBankDto | null;
  /**
   * Only on suppliers NOT in our debt by the balance (block «Неоплаченные фактуры
   * при авансе у поставщика»): what we paid them ahead by the balance (MDL, ≥ 0;
   * 0 = settled). Their invoices are listed in full; `owed` is 0.
   */
  advance?: number;
}

/** A supplier from the «аванс у поставщика» block (balance not in our debt). */
export const isPrepaidSupplier = (s: Pick<PayableSupplier, "advance">): boolean => typeof s.advance === "number";

export interface PayablesSummary {
  owed: number;
  owedCount: number;
  due: number;
  dueCount: number;
  overpaid: number;
  overpaidCount: number;
}

export function buildPayableSupplier(input: {
  idno: string;
  name: string;
  owed: number;
  open: readonly PayableInvoiceInput[];
  now: Date;
  termDays: number;
  lastPaymentAt?: string | null;
  bank?: SupplierBankDto | null;
  /** Stage 4: invoice id → active payment order. */
  inOrder?: ReadonlyMap<string, PayableOrderRef>;
}): PayableSupplier {
  const listed = payableInvoices(input.open, input.owed, input.now, input.termDays);
  const withoutInvoice = listed.withoutInvoice;
  // Invoices from the start date without any confirmed payment that the balance counts
  // as paid by our earlier unlinked payment: shown dimmed, payable by invoice only.
  const covered: PayableInvoice[] = listed.rest
    .filter((i) => !i.beforeStart && i.noPayments)
    .map((i) => ({
      id: i.id,
      document: i.document,
      issueDate: i.issueDate ? i.issueDate.toISOString() : null,
      total: i.total,
      left: mdl(cents(i.left)),
      toPay: 0,
      days: i.issueDate ? chisinauDaysSince(i.issueDate, input.now) : null,
      due: false,
      coveredByAdvance: true,
      ...(i.seemsPaid ? { seemsPaid: i.seemsPaid } : {}),
    }));
  const invoices = [...covered, ...listed.invoices].map((i) => {
    const order = input.inOrder?.get(i.id);
    return order ? { ...i, order, due: false } : i;
  });
  const due = invoices.filter((i) => i.due);
  // Age of the debt since the start (an invoice «до учёта» is part of the opening balance;
  // one closed by an advance is not debt).
  const days = invoices
    .filter((i) => !i.beforeStart && !i.coveredByAdvance)
    .map((i) => i.days)
    .filter((d): d is number => d !== null);
  return {
    idno: input.idno,
    name: input.name,
    owed: input.owed,
    invoices,
    withoutInvoice,
    oldestDays: days.length > 0 ? Math.max(...days) : null,
    dueAmount: mdl(due.reduce((t, i) => t + cents(i.toPay), 0)),
    dueCount: due.length,
    lastPaymentAt: input.lastPaymentAt ?? null,
    bank: input.bank ?? null,
  };
}

/**
 * Supplier whose balance is NOT in our debt (we paid ahead, or settled) but who
 * has invoices not covered by confirmed links — e.g. a payment that the balance
 * counts against a paper invoice missing from the system (MENAJ LUX AAX0546002 vs
 * EBP000774444). Every open invoice is listed with its full unpaid part; nothing
 * is «пора платить» (the balance owes nothing) and nothing goes into the totals.
 */
export function buildPrepaidSupplier(input: {
  idno: string;
  name: string;
  /** Firm balance in our favour (MDL, ≥ 0). */
  advance: number;
  open: readonly PayableInvoiceInput[];
  now: Date;
  termDays: number;
  lastPaymentAt?: string | null;
  bank?: SupplierBankDto | null;
  inOrder?: ReadonlyMap<string, PayableOrderRef>;
}): PayableSupplier {
  const unpaid = input.open.reduce((t, i) => t + Math.max(cents(i.left), 0), 0);
  const listed = payableInvoices(input.open, mdl(unpaid), input.now, input.termDays);
  const invoices = listed.invoices.map((i) => {
    const order = input.inOrder?.get(i.id);
    return { ...i, due: false, ...(order ? { order } : {}) };
  });
  const days = invoices.filter((i) => !i.beforeStart).map((i) => i.days).filter((d): d is number => d !== null);
  return {
    idno: input.idno,
    name: input.name,
    owed: 0,
    invoices,
    withoutInvoice: 0,
    oldestDays: days.length > 0 ? Math.max(...days) : null,
    dueAmount: 0,
    dueCount: 0,
    lastPaymentAt: input.lastPaymentAt ?? null,
    bank: input.bank ?? null,
    advance: mdl(Math.max(cents(input.advance), 0)),
  };
}

export function summarizePayables(suppliers: readonly PayableSupplier[], overpaid: { total: number; count: number }): PayablesSummary {
  let owed = 0;
  let due = 0;
  let dueCount = 0;
  for (const s of suppliers) {
    owed += cents(s.owed);
    if (s.dueCount > 0) {
      due += cents(s.dueAmount);
      dueCount += 1;
    }
  }
  return { owed: mdl(owed), owedCount: suppliers.length, due: mdl(due), dueCount, overpaid: overpaid.total, overpaidCount: overpaid.count };
}

export type PayablesSort = "days" | "amount";

export function sortPayables(list: readonly PayableSupplier[], sort: PayablesSort): PayableSupplier[] {
  return [...list].sort((a, b) => {
    if (sort === "days") {
      const d = (b.oldestDays ?? -1) - (a.oldestDays ?? -1);
      if (d !== 0) return d;
    }
    const m = cents(b.owed) - cents(a.owed);
    return m !== 0 ? m : a.name.localeCompare(b.name);
  });
}

/**
 * Invoices of a supplier the supplier checkbox picks: not in an order, not closed by
 * an advance, not «похоже, уже оплачена» (those are picked one by one, on purpose).
 */
export function bulkSelectableIds(invoices: ReadonlyArray<Pick<PayableInvoice, "id" | "order" | "coveredByAdvance" | "seemsPaid">>): string[] {
  return invoices.filter((i) => !i.order && !i.coveredByAdvance && !i.seemsPaid).map((i) => i.id);
}

/**
 * What an order for these invoices of ONE supplier would pay (MDL): «к оплате»
 * (`toPay`), or — when one of them is closed by an advance — every unpaid part in
 * full («по фактурам», as the server plans it).
 */
export function selectedInvoicesAmount(invoices: ReadonlyArray<Pick<PayableInvoice, "toPay" | "left" | "coveredByAdvance">>): number {
  const full = invoices.some((i) => i.coveredByAdvance);
  return mdl(invoices.reduce((t, i) => t + cents(full ? i.left : i.toPay), 0));
}

/** Sum of selected invoices (`toPay`; in full for a supplier with an advance-covered one), by id. */
export function selectionTotal(suppliers: readonly PayableSupplier[], selected: ReadonlySet<string>): { count: number; total: number } {
  let count = 0;
  let total = 0;
  for (const s of suppliers) {
    const chosen = s.invoices.filter((i) => selected.has(i.id) && !i.order);
    if (chosen.length === 0) continue;
    count += chosen.length;
    total += cents(selectedInvoicesAmount(chosen));
  }
  return { count, total: mdl(total) };
}

// ─── «Оплаты на подтверждение» ───────────────────────────────────────────────

export interface PendingLinkInput {
  allocationId: string;
  paymentId: string;
  idno: string;
  name: string;
  amount: number;
  confidence: number;
  reason: string | null;
  paymentDate: string | null;
  paymentAmount: number | null;
  paymentKind: "bank" | "card" | null;
  paymentDocument: string | null;
  invoiceId: string;
  invoiceDocument: string | null;
  invoiceDate: string | null;
  invoiceTotal: number | null;
}

/** One payment of one supplier with its suggested invoice links. */
export interface PendingPayment {
  key: string;
  paymentId: string;
  idno: string;
  name: string;
  paymentDate: string | null;
  paymentAmount: number | null;
  paymentKind: "bank" | "card" | null;
  paymentDocument: string | null;
  /** Lowest confidence of its links (the bulk threshold compares this). */
  confidence: number;
  reason: string | null;
  /** Sum of the suggested link amounts. */
  amount: number;
  allocationIds: string[];
  invoices: Array<{ id: string; document: string | null; date: string | null; total: number | null; amount: number }>;
  /**
   * The payment is before «Дата начала учёта»: confirming it moves the automatic
   * opening balance, so it is kept out of the default queue, the counts and the bulk.
   */
  beforeStart?: boolean;
}

/** Links (deduplicated by id) grouped per payment and supplier, surest first. */
export function groupPendingLinks(links: readonly PendingLinkInput[]): PendingPayment[] {
  const seen = new Set<string>();
  const by = new Map<string, PendingPayment>();
  for (const l of links) {
    if (seen.has(l.allocationId)) continue;
    seen.add(l.allocationId);
    const key = `${l.paymentId}:${l.idno}`;
    let g = by.get(key);
    if (!g) {
      g = {
        key,
        paymentId: l.paymentId,
        idno: l.idno,
        name: l.name,
        paymentDate: l.paymentDate,
        paymentAmount: l.paymentAmount,
        paymentKind: l.paymentKind,
        paymentDocument: l.paymentDocument,
        confidence: l.confidence,
        reason: l.reason,
        amount: 0,
        allocationIds: [],
        invoices: [],
      };
      by.set(key, g);
    }
    g.confidence = Math.min(g.confidence, l.confidence);
    if (!g.reason && l.reason) g.reason = l.reason;
    g.amount = mdl(cents(g.amount) + cents(l.amount));
    g.allocationIds.push(l.allocationId);
    g.invoices.push({ id: l.invoiceId, document: l.invoiceDocument, date: l.invoiceDate, total: l.invoiceTotal, amount: l.amount });
  }
  // Surest first (what «Подтвердить все ≥ N» takes), then newest payment.
  return [...by.values()].sort(
    (a, b) => b.confidence - a.confidence || (b.paymentDate ?? "").localeCompare(a.paymentDate ?? "") || a.key.localeCompare(b.key),
  );
}

/** Allocation ids of payments whose (lowest) confidence is at least `min` (never ones before the start). */
export function idsAtConfidence(groups: readonly PendingPayment[], min: number): string[] {
  return groups.filter((g) => !g.beforeStart && g.confidence >= min).flatMap((g) => g.allocationIds);
}

/** Current queue vs payments before «Дата начала учёта» (they change the opening balance). */
export function splitPendingByStart(groups: readonly PendingPayment[]): { current: PendingPayment[]; old: PendingPayment[] } {
  return { current: groups.filter((g) => !g.beforeStart), old: groups.filter((g) => g.beforeStart) };
}
