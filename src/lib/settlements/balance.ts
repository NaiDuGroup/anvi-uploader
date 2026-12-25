/**
 * «Взаиморасчёты»: one signed balance per fiscal code across both sides.
 *
 *   salesNet    = salesInvoiced − receivedFromThem     (> 0 they owe us)
 *   purchaseNet = purchasesInvoiced − paidToThem       (> 0 we owe them)
 *   balance     = opening + salesNet − purchaseNet     (> 0 they owe us)
 *
 * Paid to them = bank transfers + attributed card purchases + B/f receipts +
 * invoices marked «Оплачено наличными» (cash mark: the whole invoice, never
 * together with a B/f receipt — the receipt wins).
 *
 * `opening` is the carried-over balance from 1C (counterparty_opening_balances):
 * a positive one adds to the sales side, a negative one to the purchase side.
 *
 * With a cutover («Дата начала учёта», see cutover.ts) only documents from the
 * start count; the opening is the manual one (dated on/after the start) or the
 * history balance at the start minus the written-off old unpaid invoices,
 * dated on the start day.
 *
 * The sales side is taken as-is from `computeSalesBalances` (the «Должники»
 * figure). Pure: everything arrives as plain data, amounts are summed in cents.
 */
import { isTransferRow } from "@/lib/bankStatement/txType";
import type { Prisma } from "@prisma/client";
import type { SalesBalance } from "@/lib/reconciliation/report";
import { isPurchaseOnlyCategory, resolveCategory } from "./categories";
import { receiptsNotCoveredByCard } from "./cardPurchases";
import { summarizeCash, type CashSource } from "./cashPaid";
import { agingBucketOf, chisinauDaysSince, emptyAging, fifoDebtAge, splitOwed, type DebtItem } from "./debtAge";
import { DEFAULT_PAYMENT_TERM_DAYS, overdueCents } from "./paymentTerm";
import {
  computeOpening,
  dayToDate,
  isBeforeStart,
  isLive,
  type Cutover,
  type CutoverSalesSide,
  type OpeningBreakdown,
  type PreStartItem,
} from "./cutover";
import type {
  CounterpartyCategoryCode,
  SettlementFlag,
  SettlementRow,
  SettlementState,
  SettlementSummary,
} from "./types";

const DAY_MS = 86_400_000;

export interface SettlementSalesInvoice {
  buyerIdno: string;
  totalAmount: number;
  issueDate: Date | null;
  document: string;
}

/** Incoming bank payment; `ownerIdnos` = whose balance it settles. */
export interface SettlementCredit {
  id: string;
  amount: number;
  bookingDate: Date;
  counterpartyIdno: string | null;
  matchStatus: string;
  /** Buyers its allocations point to; empty = belongs to the payer. */
  allocatedBuyerIdnos: string[];
  documentNumber: string | null;
}

export interface SettlementPurchase {
  /** Purchase invoice id (links of payments ≥ S to it); falls back to `document`. */
  id?: string;
  supplierIdno: string;
  supplierName: string | null;
  totalAmount: number;
  issueDate: Date | null;
  document: string;
  /** Paid on the spot by fiscal receipt (B/f) — counts as paid in full. */
  receipt?: { ref: string | null; method: string | null; date: Date | null } | null;
  /** Marked «Оплачено наличными» — counts as paid in full (ignored when `receipt` is set). */
  cash?: { date: Date | null; source: CashSource | string | null } | null;
}

/** Purchase invoices a payment is confirmed against (cutover: protects old invoices it pays). */
export type PaymentLinks = ReadonlyArray<{ invoiceId: string; amount: number }>;

/** Company-card purchase attributed to a supplier (see cardPurchases.ts). */
export interface SettlementCardPayment {
  /** Bank transaction id — removed from the bank bucket. */
  debitId: string;
  idno: string;
  amount: number;
  /** Card date from the purpose. */
  date: Date;
  merchant: string;
  links?: PaymentLinks;
}

export interface SettlementDebit {
  id: string;
  amount: number;
  bookingDate: Date;
  counterpartyIdno: string | null;
  counterpartyName: string | null;
  txTypeCode: string | null;
  documentNumber: string | null;
  links?: PaymentLinks;
}

export interface SettlementInput {
  ownIdno: string | null;
  /** Operational IDNOs from Сверка (defaults + «не клиент»). */
  operationalIdnos: ReadonlySet<string>;
  sales: ReadonlyMap<string, SalesBalance>;
  salesInvoices: readonly SettlementSalesInvoice[];
  credits: readonly SettlementCredit[];
  /** Live purchase invoices with totals (rejected / cancelled already dropped). */
  purchases: readonly SettlementPurchase[];
  /** Outgoing bank transactions (any type; filtered here). */
  debits: readonly SettlementDebit[];
  /** Card purchases attributed to suppliers (their debits are skipped above). */
  cardPayments?: readonly SettlementCardPayment[];
  /** Refund share per outgoing transaction id (from credits.ts). */
  refundedByTx: ReadonlyMap<string, number>;
  /** Manual categories by IDNO. */
  categories: ReadonlyMap<string, { category: CounterpartyCategoryCode; name: string | null }>;
  /** Fallback names by IDNO (bank counterparty names). */
  names?: ReadonlyMap<string, string>;
  purchasesWithoutTotals?: number;
  /** Carried-over balances by IDNO, + they owe us. */
  openingBalances?: ReadonlyMap<string, number>;
  /** As-of dates of the opening balances (they date the 1C debt for «Дней долга»). */
  openingDates?: ReadonlyMap<string, Date>;
  /** «Today» for debt ages (tests); defaults to now. */
  now?: Date;
  /** «Срок оплаты, дней» for the overdue part (accounting settings); default 14. */
  paymentTermDays?: number;
  /**
   * «Дата начала учёта»: documents before a party's start are left out and the
   * opening is computed (manual openings on/after the start win; earlier ones are ignored).
   */
  cutover?: Cutover | null;
  /** Sales side cut at the start (salesCutover); replaces `sales` when given. */
  salesSides?: ReadonlyMap<string, CutoverSalesSide>;
}

/** One still (partly) unpaid sales document of a party that owes us (FIFO, see debtAge.ts). */
export interface OpenSalesItem {
  date: Date;
  /** Unpaid part, cents. */
  remainder: number;
  /** Whole document, cents. */
  amount: number;
  /** Carried-over opening balance (1C / start day), not an invoice. */
  opening: boolean;
  /** Invoice number when known. */
  document?: string;
  /** Before «Дата начала учёта» («прошлые годы»): not in the current debt. */
  prior?: boolean;
  /** e-Factura status 7: not signed by the buyer, not in the current debt. */
  unsigned?: boolean;
  /** Unsigned and looks like a duplicate: never asked for in a reminder. */
  duplicate?: boolean;
  /** Fiscal invoice id. */
  key?: string;
}

export interface SettlementResult {
  rows: SettlementRow[];
  summary: SettlementSummary;
  /**
   * they_owe parties: the open sales documents behind `balance` / `overdue`
   * (the same FIFO run, oldest first). Server-side only (payment reminders);
   * never part of the JSON report.
   */
  openSales: Map<string, OpenSalesItem[]>;
}

/** Bank transfer to a party (MAIB TD=1); fees (6) and others are not payments. */
export { TRANSFER_TX_TYPE } from "@/lib/bankStatement/txType";

const cents = (n: number | Prisma.Decimal): number => Math.round(Number(n) * 100);
const mdl = (c: number): number => c / 100;
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

interface Acc {
  idno: string;
  name: string | null;
  salesInvoiced: number;
  received: number;
  purchases: number;
  paid: number;
  paidCard: number;
  paidReceipt: number;
  paidCash: number;
  opening: number;
  /** Documents before the start (cents, + they owe us) and the old invoices paid after it. */
  pre: PreStartItem[];
  protectedByKey: Map<string, number>;
  openingBreakdown: OpeningBreakdown | null;
  /** Category hints from every invoice, whatever its date (a party may have none after the start). */
  allSalesInvoices: number;
  allSalesInvoiced: number;
  allPurchaseInvoices: number;
  allPurchasesInvoiced: number;
  openingSource: "auto" | "manual" | null;
  salesInvoiceCount: number;
  purchaseInvoiceCount: number;
  last: number;
  /** Latest incoming payment (ms), 0 = none. */
  lastIn: number;
  paidOut: Array<{ amount: number; date: Date; document: string }>;
  /** Dated documents per side, for the debt age (cents). */
  salesItems: DebtItem[];
  purchaseItems: DebtItem[];
}

function touch(acc: Acc, d: Date | null): void {
  if (d && d.getTime() > acc.last) acc.last = d.getTime();
}

/** Counted share of a debit as a payment to that party (0 when excluded). */
export function supplierPaymentCents(
  debit: SettlementDebit,
  refundedByTx: ReadonlyMap<string, number>,
): number {
  // maib API rows carry no TD: a debit to another firm counts as a transfer.
  if (!isTransferRow(debit)) return 0;
  const rest = cents(debit.amount) - cents(refundedByTx.get(debit.id) ?? 0);
  return rest > 0 ? rest : 0;
}

function stateOf(salesNet: number, purchaseNet: number): SettlementState {
  const balance = salesNet - purchaseNet;
  if (balance === 0) return "settled";
  if (balance > 0) {
    // Which side pushes the balance up: an open sale or a supplier overpayment?
    return Math.max(salesNet, 0) >= Math.max(-purchaseNet, 0) ? "they_owe" : "we_overpaid";
  }
  return Math.max(purchaseNet, 0) >= Math.max(-salesNet, 0) ? "we_owe" : "they_overpaid";
}

function within(a: Date | null, b: Date | null, days: number): boolean {
  if (!a || !b) return false;
  return Math.abs(a.getTime() - b.getTime()) <= days * DAY_MS;
}

/** (a) equal sales invoices ≤ 90 days apart, fewer than two payments of that amount. */
function duplicateSaleFlags(
  invoices: readonly SettlementSalesInvoice[],
  payments: ReadonlyArray<{ amount: number; date: Date }>,
): SettlementFlag[] {
  const flags: SettlementFlag[] = [];
  const sorted = invoices
    .filter((i) => i.issueDate && cents(i.totalAmount) > 0)
    .sort((a, b) => a.issueDate!.getTime() - b.issueDate!.getTime());
  const used = new Set<string>();
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i]!;
      const b = sorted[j]!;
      if (!within(a.issueDate, b.issueDate, 90)) break;
      const amount = cents(a.totalAmount);
      if (amount !== cents(b.totalAmount)) continue;
      if (used.has(a.document) || used.has(b.document)) continue;
      const lo = a.issueDate!.getTime() - 30 * DAY_MS;
      const hi = b.issueDate!.getTime() + 120 * DAY_MS;
      const matching = payments.filter(
        (p) => cents(p.amount) === amount && p.date.getTime() >= lo && p.date.getTime() <= hi,
      ).length;
      if (matching >= 2) continue;
      used.add(a.document);
      used.add(b.document);
      flags.push({
        kind: "duplicate_sale",
        amount: mdl(amount),
        dates: [iso(a.issueDate)!, iso(b.issueDate)!],
        documents: [a.document, b.document],
      });
    }
  }
  return flags;
}

/** (d) same amount paid twice ≤ 30 days apart, fewer than two invoices of it. */
function duplicatePaymentFlags(
  paidOut: ReadonlyArray<{ amount: number; date: Date; document: string }>,
  invoices: readonly SettlementPurchase[],
): SettlementFlag[] {
  const flags: SettlementFlag[] = [];
  const sorted = [...paidOut].sort((a, b) => a.date.getTime() - b.date.getTime());
  const used = new Set<number>();
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i]!;
      const b = sorted[j]!;
      if (!within(a.date, b.date, 30)) break;
      if (a.amount !== b.amount || used.has(i) || used.has(j)) continue;
      const lo = a.date.getTime() - 90 * DAY_MS;
      const hi = b.date.getTime() + 30 * DAY_MS;
      const matching = invoices.filter(
        (inv) =>
          cents(inv.totalAmount) === a.amount &&
          inv.issueDate &&
          inv.issueDate.getTime() >= lo &&
          inv.issueDate.getTime() <= hi,
      ).length;
      if (matching >= 2) continue;
      used.add(i);
      used.add(j);
      flags.push({
        kind: "duplicate_payment",
        amount: mdl(a.amount),
        dates: [iso(a.date)!, iso(b.date)!],
        documents: [a.document, b.document],
      });
    }
  }
  return flags;
}

/** Latest dated payment (ISO), null when none. */
function lastOf(list: ReadonlyArray<{ date: Date }>): string | null {
  let last = 0;
  for (const p of list) if (p.date.getTime() > last) last = p.date.getTime();
  return last > 0 ? new Date(last).toISOString() : null;
}

export function computeSettlements(input: SettlementInput): SettlementResult {
  const accs = new Map<string, Acc>();
  const get = (idno: string, name: string | null): Acc => {
    let acc = accs.get(idno);
    if (!acc) {
      acc = {
        idno,
        name: null,
        salesInvoiced: 0,
        received: 0,
        purchases: 0,
        paid: 0,
        paidCard: 0,
        paidReceipt: 0,
        paidCash: 0,
        opening: 0,
        pre: [],
        protectedByKey: new Map(),
        openingBreakdown: null,
        allSalesInvoices: 0,
        allSalesInvoiced: 0,
        allPurchaseInvoices: 0,
        allPurchasesInvoiced: 0,
        openingSource: null,
        salesInvoiceCount: 0,
        purchaseInvoiceCount: 0,
        last: 0,
        lastIn: 0,
        paidOut: [],
        salesItems: [],
        purchaseItems: [],
      };
      accs.set(idno, acc);
    }
    if (!acc.name && name && name !== "—") acc.name = name;
    return acc;
  };

  const cut = input.cutover ?? null;
  const live = (idno: string, date: Date | null): boolean => isLive(cut, idno, date);
  const protect = (acc: Acc, key: string, amount: number) => {
    if (amount <= 0) return;
    acc.protectedByKey.set(key, (acc.protectedByKey.get(key) ?? 0) + amount);
  };

  if (input.salesSides) {
    for (const s of input.salesSides.values()) {
      const acc = get(s.buyerIdno, s.clientName);
      acc.salesInvoiced += s.debits;
      acc.received += s.paid;
      acc.salesInvoiceCount += s.invoiceCount;
      acc.pre.push(...s.pre);
      for (const [k, v] of s.protectedByKey) protect(acc, k, v);
      acc.allSalesInvoices += s.allInvoiceCount;
      acc.allSalesInvoiced += s.allInvoiced;
      for (const d of s.invoiceDates) {
        touch(acc, d.date);
        const linked = d.key ? (s.linkedByKey.get(d.key) ?? 0) : 0;
        acc.salesItems.push({
          date: d.date,
          amount: d.amount,
          ...(d.document ? { document: d.document } : {}),
          ...(d.key ? { key: d.key } : {}),
          ...(linked > 0 ? { linked } : {}),
          ...(d.unsigned ? { unsigned: true } : {}),
          ...(d.duplicate ? { duplicate: true } : {}),
        });
      }
      for (const d of s.historicalDates) {
        acc.salesItems.push({ date: d.date, amount: d.amount, ...(d.linked ? { linked: d.linked } : {}) });
      }
    }
  }
  for (const s of input.salesSides ? [] : input.sales.values()) {
    const acc = get(s.buyerIdno, s.clientName);
    acc.salesInvoiced += cents(s.debits);
    acc.allSalesInvoices += s.invoiceCount;
    acc.allSalesInvoiced += cents(s.debits);
    acc.received += cents(s.paid);
    acc.salesInvoiceCount += s.invoiceCount;
    for (const d of s.invoiceDates) {
      touch(acc, d.date);
      acc.salesItems.push({ date: d.date, amount: cents(d.amount) });
    }
  }

  const purchasesByIdno = new Map<string, SettlementPurchase[]>();
  /** Pre-start purchase invoice keys per supplier (links of payments ≥ S protect them). */
  const prePurchaseKeys = new Set<string>();
  const keyOf = (p: SettlementPurchase) => p.id ?? p.document;
  const linkCents = (links: PaymentLinks | undefined) =>
    links && links.length > 0 ? links.map((l) => ({ key: l.invoiceId, amount: cents(l.amount) })) : null;
  const protectLinks = (acc: Acc, links: PaymentLinks | undefined) => {
    for (const l of links ?? []) if (prePurchaseKeys.has(l.invoiceId)) protect(acc, l.invoiceId, cents(l.amount));
  };
  for (const p of input.purchases) {
    const acc = get(p.supplierIdno, p.supplierName);
    acc.allPurchaseInvoices += 1;
    acc.allPurchasesInvoiced += cents(p.totalAmount);
    if (!live(p.supplierIdno, p.issueDate)) {
      acc.pre.push({ side: "purchase", date: p.issueDate, amount: -cents(p.totalAmount), invoiceKey: keyOf(p) });
      prePurchaseKeys.add(keyOf(p));
      continue;
    }
    acc.purchases += cents(p.totalAmount);
    acc.purchaseInvoiceCount += 1;
    touch(acc, p.issueDate);
    if (p.issueDate) acc.purchaseItems.push({ date: p.issueDate, amount: cents(p.totalAmount), document: p.document });
    const list = purchasesByIdno.get(p.supplierIdno) ?? [];
    list.push(p);
    purchasesByIdno.set(p.supplierIdno, list);
  }

  const cardPayments = input.cardPayments ?? [];
  const cardDebitIds = new Set(cardPayments.map((c) => c.debitId));
  for (const d of input.debits) {
    if (!d.counterpartyIdno || cardDebitIds.has(d.id)) continue;
    const amount = supplierPaymentCents(d, input.refundedByTx);
    if (amount === 0) continue;
    const acc = get(d.counterpartyIdno, d.counterpartyName);
    if (!live(d.counterpartyIdno, d.bookingDate)) {
      acc.pre.push({ side: "purchase", date: d.bookingDate, amount, links: linkCents(d.links) });
      continue;
    }
    protectLinks(acc, d.links);
    acc.paid += amount;
    acc.paidOut.push({ amount, date: d.bookingDate, document: d.documentNumber?.trim() || "—" });
    touch(acc, d.bookingDate);
  }

  for (const c of cardPayments) {
    const amount = cents(c.amount);
    if (amount <= 0) continue;
    const acc = get(c.idno, null);
    if (!live(c.idno, c.date)) {
      acc.pre.push({ side: "purchase", date: c.date, amount, links: linkCents(c.links) });
      continue;
    }
    protectLinks(acc, c.links);
    acc.paid += amount;
    acc.paidCard += amount;
    acc.paidOut.push({ amount, date: c.date, document: c.merchant });
    touch(acc, c.date);
  }

  // B/f-settled supplier invoices count as paid unless a card payment covers them.
  const receipts = receiptsNotCoveredByCard(
    input.purchases.flatMap((p) =>
      p.receipt
        ? [
            {
              document: p.document,
              supplierIdno: p.supplierIdno,
              amount: p.totalAmount,
              date: p.receipt.date ?? p.issueDate ?? new Date(0),
              key: keyOf(p),
            },
          ]
        : [],
    ),
    cardPayments.map((c) => ({ debitId: c.debitId, idno: c.idno, amount: c.amount, date: c.date })),
  );
  for (const r of receipts) {
    const amount = cents(r.amount);
    if (amount === 0) continue;
    // A B/f storno (negative total) nets against its invoice exactly like the
    // ledger's receipt_out does — skipping it would leave a phantom balance.
    const acc = get(r.supplierIdno, null);
    if (!live(r.supplierIdno, r.date)) {
      acc.pre.push({ side: "purchase", date: r.date, amount, links: [{ key: r.key, amount }] });
      continue;
    }
    // Dated by its own date; on an invoice before the start it pays that invoice.
    if (prePurchaseKeys.has(r.key)) protect(acc, r.key, amount);
    acc.paid += amount;
    acc.paidReceipt += amount;
    if (amount > 0) acc.paidOut.push({ amount, date: r.date, document: r.document });
    // Paid on the spot: never part of the open debt, so drop it from the age
    // FIFO together with its receipt (the pool is total − owed, so it stays equal).
    const i = acc.purchaseItems.findIndex((it) => it.document === r.document && it.amount === amount);
    if (i >= 0) acc.purchaseItems.splice(i, 1);
  }

  // Cash-marked invoices: paid in full on the spot (a B/f receipt on the same invoice wins).
  const cashItems: Array<{ amount: number; source: string | null; beforeStart: boolean }> = [];
  for (const p of input.purchases) {
    if (!p.cash || p.receipt) continue;
    const amount = cents(p.totalAmount);
    if (amount === 0) continue;
    // The summary counts every mark (pre-start ones flagged); the balance only counted ones.
    cashItems.push({
      amount: mdl(amount),
      source: p.cash.source ?? null,
      beforeStart: isBeforeStart(cut, p.supplierIdno, p.issueDate),
    });
    const acc = get(p.supplierIdno, p.supplierName);
    const paidOn = p.cash.date ?? p.issueDate;
    if (!live(p.supplierIdno, paidOn)) {
      acc.pre.push({ side: "purchase", date: paidOn, amount, links: [{ key: keyOf(p), amount }] });
      continue;
    }
    if (prePurchaseKeys.has(keyOf(p))) protect(acc, keyOf(p), amount);
    acc.paid += amount;
    acc.paidCash += amount;
    touch(acc, p.cash.date);
    // Never part of the open debt: out of the age FIFO, like a B/f receipt.
    const i = acc.purchaseItems.findIndex((it) => it.document === p.document && it.amount === amount);
    if (i >= 0) acc.purchaseItems.splice(i, 1);
  }

  for (const [idno, amount] of input.openingBalances ?? []) {
    const c = cents(amount);
    if (c === 0) continue;
    // With a cutover a manual opening counts only from the start on (cutover.manualStarts).
    if (cut && !cut.manualStarts.has(idno)) continue;
    const acc = get(idno, null);
    acc.opening += c;
    acc.openingSource = "manual";
    const date = input.openingDates?.get(idno);
    if (date) {
      (c > 0 ? acc.salesItems : acc.purchaseItems).push({ date, amount: Math.abs(c), opening: true });
    }
  }
  if (cut) {
    // Automatic opening: history balance minus the written-off old invoices, dated on the start day.
    for (const acc of accs.values()) {
      if (cut.manualStarts.has(acc.idno)) {
        acc.openingSource = "manual";
        continue;
      }
      acc.openingSource = "auto";
      const b = computeOpening(cut, acc.pre, acc.protectedByKey);
      acc.openingBreakdown = b;
      acc.opening += b.opening;
      // Each side's carried net is a document dated on the start day (a negative one = an advance).
      const date = dayToDate(cut.start);
      if (b.salesDocs) {
        // Sales: the carried pre-start invoices one by one («прошлые годы»), each with the
        // part payments ≥ S are linked to; the carried advance is the credit (Σ = sales.opening).
        for (const d of b.salesDocs) {
          acc.salesItems.push({
            date: d.date ? new Date(d.date) : date,
            amount: d.carried,
            prior: true,
            ...(d.document ? { document: d.document } : {}),
            ...(d.key ? { key: d.key } : {}),
            ...(d.linked > 0 ? { linked: d.linked } : {}),
          });
        }
        if (b.sales.advance !== 0) acc.salesItems.push({ date, amount: b.sales.advance, opening: true });
        // A carried prepayment linked to an invoice from the start pays that invoice.
        for (const l of b.salesAdvanceLinks ?? []) {
          const item = acc.salesItems.find((i) => i.key === l.key && !i.prior);
          if (item) item.linked = (item.linked ?? 0) + l.amount;
        }
      } else if (b.sales.opening !== 0) {
        acc.salesItems.push({ date, amount: b.sales.opening, opening: true });
      }
      if (b.purchases.opening !== 0) acc.purchaseItems.push({ date, amount: -b.purchases.opening, opening: true });
    }
  }

  // Payments per owner (for flags a/b) and sales invoices per buyer.
  const paymentsByOwner = new Map<string, Array<SettlementCredit & { date: Date }>>();
  for (const c of input.credits) {
    // Only payments from the payer's start count for the flags.
    if (c.counterpartyIdno && !live(c.counterpartyIdno, c.bookingDate)) continue;
    const owners = c.allocatedBuyerIdnos.length > 0
      ? c.allocatedBuyerIdnos
      : c.counterpartyIdno
        ? [c.counterpartyIdno]
        : [];
    for (const owner of new Set(owners)) {
      const list = paymentsByOwner.get(owner) ?? [];
      list.push({ ...c, date: c.bookingDate });
      paymentsByOwner.set(owner, list);
    }
    if (c.matchStatus !== "IGNORED" && cents(c.amount) > 0) {
      for (const owner of new Set(owners)) {
        const acc = accs.get(owner);
        if (acc && c.bookingDate.getTime() > acc.lastIn) acc.lastIn = c.bookingDate.getTime();
      }
    }
    if (c.counterpartyIdno && accs.has(c.counterpartyIdno)) {
      const acc = accs.get(c.counterpartyIdno)!;
      touch(acc, c.bookingDate);
      // Pre-e-Factura settlements are booked as a synthetic invoice on the payment date.
      if (!input.salesSides && c.matchStatus === "HISTORICAL" && c.allocatedBuyerIdnos.length === 0 && cents(c.amount) > 0) {
        acc.salesItems.push({ date: c.bookingDate, amount: cents(c.amount) });
      }
    }
  }
  const salesByBuyer = new Map<string, SettlementSalesInvoice[]>();
  for (const inv of input.salesInvoices) {
    if (!live(inv.buyerIdno, inv.issueDate)) continue;
    const list = salesByBuyer.get(inv.buyerIdno) ?? [];
    list.push(inv);
    salesByBuyer.set(inv.buyerIdno, list);
  }

  const rows: SettlementRow[] = [];
  const openSalesBy = new Map<string, OpenSalesItem[]>();
  const summary: SettlementSummary = {
    theyOwe: 0,
    theyOweCount: 0,
    weOwe: 0,
    weOweCount: 0,
    weOverpaid: 0,
    weOverpaidCount: 0,
    theyOverpaid: 0,
    theyOverpaidCount: 0,
    checkCount: 0,
    unclassifiedCount: 0,
    serviceCount: 0,
    purchasesWithoutTotals: input.purchasesWithoutTotals ?? 0,
    theyOweAging: emptyAging(),
    weOweAging: emptyAging(),
    cashPaid: summarizeCash(cashItems),
    theyOweOverdue: 0,
    theyOweOverdueCount: 0,
    theyOweCurrent: 0,
    theyOwePrior: 0,
    theyOweUnsigned: 0,
    theyOweDuplicate: 0,
  };
  const now = input.now ?? new Date();
  const termDays = input.paymentTermDays ?? DEFAULT_PAYMENT_TERM_DAYS;
  let overdueSum = 0;
  const splitSum = { current: 0, prior: 0, unsigned: 0, duplicate: 0 };
  const agingCents = { theyOwe: [0, 0, 0, 0, 0], weOwe: [0, 0, 0, 0, 0] };
  const sumCents = { theyOwe: 0, weOwe: 0, weOverpaid: 0, theyOverpaid: 0 };

  for (const acc of accs.values()) {
    if (input.ownIdno && acc.idno === input.ownIdno) continue;
    if (
      acc.salesInvoiced === 0 &&
      acc.received === 0 &&
      acc.purchases === 0 &&
      acc.paid === 0 &&
      acc.opening === 0
    ) {
      continue;
    }
    const manual = input.categories.get(acc.idno);
    const resolved = resolveCategory({
      idno: acc.idno,
      manual: manual?.category,
      // Who the party is comes from all its invoices (its opening may be all it has now).
      hasPurchaseInvoices: acc.allPurchaseInvoices > 0,
      hasSalesInvoices: acc.allSalesInvoices > 0,
      operational: input.operationalIdnos.has(acc.idno),
      salesInvoiced: acc.allSalesInvoiced,
      purchasesInvoiced: acc.allPurchasesInvoiced,
    });

    // Courier (EVS): its delivery invoices − our payments only. The cash on delivery it
    // passes on to us is buyers' money, never a payment against its invoices: the sales
    // side (and its carried part) stays out; a manual opening sits on the purchase side.
    const purchaseOnly = isPurchaseOnlyCategory(resolved.category);
    const salesInvoiced = purchaseOnly ? 0 : acc.salesInvoiced;
    const received = purchaseOnly ? 0 : acc.received;
    const salesNet = salesInvoiced - received;
    const purchaseNet = acc.purchases - acc.paid;
    // Opening balance joins the side it belongs to: + old sales debt, − old purchase debt.
    // The automatic one is known per side (a carried advance stays on its own side).
    const ob = acc.openingBreakdown;
    const opening = purchaseOnly ? (ob ? ob.purchases.opening : acc.opening) : acc.opening;
    const carrySales = purchaseOnly ? 0 : ob ? ob.sales.opening : Math.max(acc.opening, 0);
    const carryPurchases = purchaseOnly ? -opening : ob ? -ob.purchases.opening : Math.max(-acc.opening, 0);
    const openSales = salesNet + carrySales;
    const openPurchases = purchaseNet + carryPurchases;
    let state: SettlementState;
    if (resolved.service) state = "service";
    else if (resolved.category === null) state = "unclassified";
    else state = stateOf(openSales, openPurchases);

    const flags: SettlementFlag[] = [];
    if (state !== "service" && state !== "unclassified") {
      const payments = paymentsByOwner.get(acc.idno) ?? [];
      const sales = salesByBuyer.get(acc.idno) ?? [];
      if (openSales > 0) {
        flags.push(...duplicateSaleFlags(sales, payments));
      }
      if (openSales < 0) {
        const orphan = payments.filter(
          (p) =>
            p.counterpartyIdno === acc.idno &&
            p.allocatedBuyerIdnos.length === 0 &&
            p.matchStatus !== "HISTORICAL" &&
            p.matchStatus !== "IGNORED" &&
            !sales.some((s) => within(s.issueDate, p.bookingDate, 60)),
        );
        if (orphan.length > 0) {
          flags.push({
            kind: "payment_without_invoice",
            amount: mdl(orphan.reduce((sum, p) => sum + cents(p.amount), 0)),
            dates: orphan.map((p) => p.bookingDate.toISOString()),
            documents: orphan.map((p) => p.documentNumber?.trim() || "—"),
          });
        }
      }
      // «Заплатили вперёд»: the same rule as «Поставщики» (the firm's whole balance is
      // on our side as a supplier advance). A firm that is net a debtor client (BIROTIC:
      // we paid for its goods, but it owes us more for ours) is not «supplier-overpaid».
      if (state === "we_overpaid") {
        flags.push({
          kind: "supplier_overpaid",
          amount: mdl(openSales - openPurchases),
          dates: [],
          documents: [],
        });
      }
      flags.push(...duplicatePaymentFlags(acc.paidOut, purchasesByIdno.get(acc.idno) ?? []));
    }

    const balance = openSales - openPurchases;
    if (state === "they_owe") {
      sumCents.theyOwe += balance;
      summary.theyOweCount += 1;
    } else if (state === "we_overpaid") {
      sumCents.weOverpaid += balance;
      summary.weOverpaidCount += 1;
    } else if (state === "we_owe") {
      sumCents.weOwe -= balance;
      summary.weOweCount += 1;
    } else if (state === "they_overpaid") {
      sumCents.theyOverpaid -= balance;
      summary.theyOverpaidCount += 1;
    } else if (state === "unclassified") {
      summary.unclassifiedCount += 1;
      // Same rule as «Клиенты» (debtBook.sideOf): their money with us and no category
      // yet is still a client advance — «Мы должны клиентам» counts it too.
      if (balance < 0) {
        sumCents.theyOverpaid -= balance;
        summary.theyOverpaidCount += 1;
      }
    } else if (state === "service") {
      summary.serviceCount += 1;
    }
    if (flags.length > 0) summary.checkCount += 1;

    // Debt age: the owing side's documents, FIFO-covered down to the balance.
    const age =
      state === "they_owe"
        ? fifoDebtAge(acc.salesItems, balance)
        : state === "we_owe"
          ? fifoDebtAge(acc.purchaseItems, -balance)
          : null;
    // Client debts: the oldest open current (signed) invoice sets the age when there is one.
    const since = age ? (state === "they_owe" ? (age.currentSince ?? age.since) : age.since) : null;
    const debtDays = since ? chisinauDaysSince(since, now) : null;
    // «Просрочено»: client debts only — the current, buyer-signed part on invoices older
    // than the payment term (prior years and unsigned invoices are shown apart).
    const overdue =
      state === "they_owe" && age
        ? Math.min(overdueCents(age.open.filter((o) => !o.prior && !o.unsigned), now, termDays), balance)
        : 0;
    const split = state === "they_owe" ? splitOwed(age, balance) : { current: 0, prior: 0, unsigned: 0 };
    const duplicate = state === "they_owe" && age ? age.open.reduce((t, o) => t + (o.duplicate && !o.prior ? o.remainder : 0), 0) : 0;
    if (state === "they_owe") {
      splitSum.current += split.current;
      splitSum.prior += split.prior;
      splitSum.unsigned += split.unsigned;
      splitSum.duplicate += duplicate;
    }
    if (state === "they_owe" && age) {
      openSalesBy.set(
        acc.idno,
        age.open.map((o) => ({
          date: o.date,
          remainder: o.remainder,
          amount: o.amount,
          opening: o.opening,
          ...(o.document ? { document: o.document } : {}),
          ...(o.prior ? { prior: true } : {}),
          ...(o.unsigned ? { unsigned: true } : {}),
          ...(o.duplicate ? { duplicate: true } : {}),
          ...(o.key ? { key: o.key } : {}),
        })),
      );
    }
    if (overdue > 0) {
      overdueSum += overdue;
      summary.theyOweOverdueCount += 1;
    }
    if (age && debtDays !== null) {
      const side = state === "they_owe" ? "theyOwe" : "weOwe";
      const buckets = side === "theyOwe" ? summary.theyOweAging : summary.weOweAging;
      const i = buckets.findIndex((b) => b.key === agingBucketOf(debtDays));
      buckets[i]!.count += 1;
      agingCents[side][i]! += Math.abs(balance);
    }

    rows.push({
      idno: acc.idno,
      name: manual?.name?.trim() || acc.name || input.names?.get(acc.idno) || "—",
      category: resolved.category,
      categorySource: resolved.source,
      autoCategory: resolved.autoCategory,
      autoCategorySource: resolved.autoSource,
      salesInvoiced: mdl(salesInvoiced),
      receivedFromThem: mdl(received),
      purchasesInvoiced: mdl(acc.purchases),
      paidToThem: mdl(acc.paid),
      paidByCard: mdl(acc.paidCard),
      paidByReceipt: mdl(acc.paidReceipt),
      paidByCash: mdl(acc.paidCash),
      salesNet: mdl(salesNet),
      purchaseNet: mdl(purchaseNet),
      openingBalance: mdl(opening),
      openingSource: opening !== 0 || cut ? acc.openingSource : null,
      balance: mdl(balance),
      state,
      flags,
      salesInvoiceCount: acc.salesInvoiceCount,
      purchaseInvoiceCount: acc.purchaseInvoiceCount,
      lastActivity: acc.last > 0 ? new Date(acc.last).toISOString() : null,
      debtSince: since ? since.toISOString() : null,
      debtDays,
      openInvoiceCount: age?.openCount ?? 0,
      overdue: mdl(overdue),
      debtCurrent: mdl(split.current),
      debtPrior: mdl(split.prior),
      debtUnsigned: mdl(split.unsigned),
      debtDuplicate: mdl(duplicate),
      lastPaymentInAt: acc.lastIn > 0 ? new Date(acc.lastIn).toISOString() : null,
      lastPaymentOutAt: lastOf(acc.paidOut),
      mutual: acc.salesInvoiceCount > 0 && acc.purchaseInvoiceCount > 0,
    });
  }

  summary.theyOwe = mdl(sumCents.theyOwe);
  summary.weOwe = mdl(sumCents.weOwe);
  summary.weOverpaid = mdl(sumCents.weOverpaid);
  summary.theyOverpaid = mdl(sumCents.theyOverpaid);
  summary.theyOweOverdue = mdl(overdueSum);
  summary.theyOweCurrent = mdl(splitSum.current);
  summary.theyOwePrior = mdl(splitSum.prior);
  summary.theyOweUnsigned = mdl(splitSum.unsigned);
  summary.theyOweDuplicate = mdl(splitSum.duplicate);
  summary.theyOweAging.forEach((b, i) => (b.sum = mdl(agingCents.theyOwe[i]!)));
  summary.weOweAging.forEach((b, i) => (b.sum = mdl(agingCents.weOwe[i]!)));

  rows.sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance) || a.name.localeCompare(b.name));
  return { rows, summary, openSales: openSalesBy };
}
