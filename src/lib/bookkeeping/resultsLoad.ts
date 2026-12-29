/**
 * «Итоги» server loader: a handful of bulk queries for the period, the bank
 * rows classified in memory (`bankKinds.ts`), one settlements load for the
 * «Должны сейчас» balances. Sums live in `results.ts`.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chisinauDayEndExclusive, chisinauDayStart } from "@/lib/chisinauDay";
import { dayKeyOf } from "@/lib/shop/report/period";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";
import { STATEMENT_EFACTURA_STATUSES } from "@/lib/reconciliation/autoMatch";
import { excludeNonDeliveryWhere } from "@/lib/reconciliation/fiscalFlags";
import { writeOffKindOf } from "@/lib/reconciliation/writeOffKind";
import {
  computeSettlementsReportFull,
  loadCardPurchases,
  loadLivePurchases,
  loadManualCategories,
  PURCHASE_BALANCE_STATUSES,
  toSettlementPurchase,
} from "@/lib/settlements/load";
import { loadCutoverSettings } from "@/lib/settlements/cutoverLoad";
import type { CounterpartyCategoryCode } from "@/lib/settlements/types";
import type { CardPurchase } from "@/lib/settlements/cardPurchases";
import { effectiveExpenseCategory, type ExpenseCategory } from "@/lib/purchasing/expenseCategories";
import { PurchaseLineStatus } from "@/lib/purchasing/types";
import { findNamelessTwinIds, statementAccountScope } from "@/lib/bankStatement/namelessTwins";
import { classifyBankRow, splitLinkedRetail, type BankKind, type BankKindContext } from "./bankKinds";
import { sideOf, summarizeClients, summarizeSuppliers } from "./debtBook";
import {
  buildResults,
  type PurchaseCategoryKey,
  type ResultsBalance,
  type ResultsPeriod,
  type ResultsResponse,
} from "./results";
import { purchaseDocument } from "@/lib/purchasing/purchaseDocument";

const num = (d: Prisma.Decimal | null | undefined): number => (d == null ? 0 : Number(d));

function bounds(period: ResultsPeriod): { gte: Date; lt: Date } {
  return { gte: chisinauDayStart(period.from)!, lt: chisinauDayEndExclusive(period.to)! };
}

const BANK_SELECT = {
  id: true,
  bookingDate: true,
  direction: true,
  amount: true,
  currency: true,
  counterpartyName: true,
  counterpartyIdno: true,
  counterpartyIban: true,
  purpose: true,
  txTypeCode: true,
  matchStatus: true,
  statement: { select: { format: true, fileName: true, accountIban: true } },
  _count: { select: { allocations: true, supplierAllocations: true } },
  /** Client invoice links: the linked part of a retail credit is a client payment. */
  allocations: { select: { amount: true } },
} satisfies Prisma.BankTransactionSelect;

type BankRow = Prisma.BankTransactionGetPayload<{ select: typeof BANK_SELECT }>;

export interface ClassifiedBankRow extends BankRow {
  kind: BankKind;
  day: string;
  /** Part of the bank row in this kind (MDL): the whole amount, unless a retail credit is partly linked. */
  part: number;
  /** Set on a split row: the whole bank amount (MDL). */
  fullAmount?: number;
}

/** Classifier context: own IDNO / IBANs, suppliers with invoices, manual categories, card → supplier. */
async function loadBankContext(cards: readonly CardPurchase[] | null): Promise<BankKindContext> {
  const [company, statements, suppliers, manual] = await Promise.all([
    getOrCreateCompanyProfile().catch(() => null),
    prisma.bankStatement.findMany({
      where: { accountIban: { not: null } },
      distinct: ["accountIban"],
      select: { accountIban: true },
    }),
    prisma.purchaseInvoice.findMany({
      where: { supplierIdno: { not: null } },
      distinct: ["supplierIdno"],
      select: { supplierIdno: true },
    }),
    loadManualCategories(),
  ]);
  let cardRows = cards;
  if (!cardRows) {
    const live = await loadLivePurchases();
    cardRows = (await loadCardPurchases(live.map(toSettlementPurchase), manual)).cards;
  }
  const categories = new Map<string, CounterpartyCategoryCode>();
  for (const [idno, c] of manual) categories.set(idno, c.category);
  return {
    ownIdno: company?.fiscalCode ?? null,
    ownIbans: [company?.iban ?? "", ...statements.map((s) => s.accountIban ?? "")].filter(Boolean),
    supplierIdnos: new Set(suppliers.map((s) => s.supplierIdno!)),
    categories,
    cardToSupplierIds: new Set(cardRows.flatMap((c) => (c.idno ? [c.debitId] : []))),
  };
}

/**
 * «Повторы без названия» of the period: a nameless row that only repeats a
 * named row of the same account, day, direction and amount (a later maib card
 * CSV listed the operation again without the payer). Never money: left out of
 * every sum. Other IGNORED rows stay (own transfers, terminal settlements… are
 * real money and have their own kinds).
 */
function namelessTwinIds(rows: readonly BankRow[]): Set<string> {
  return findNamelessTwinIds(
    rows.map((r) => ({
      id: r.id,
      scope: statementAccountScope(r.statement),
      bookingDate: r.bookingDate,
      direction: r.direction,
      amount: r.amount.toString(),
      counterpartyName: r.counterpartyName,
      counterpartyIdno: r.counterpartyIdno,
      counterpartyIban: r.counterpartyIban,
      purpose: r.purpose,
      matchStatus: r.matchStatus,
      hasAllocations: r._count.allocations + r._count.supplierAllocations > 0,
    })),
  );
}

/** Bank rows of the period with their kind; non-MDL rows counted apart (never summed). */
async function loadClassifiedBank(
  period: ResultsPeriod,
  cards: readonly CardPurchase[] | null,
): Promise<{ rows: ClassifiedBankRow[]; foreign: number }> {
  const [rows, ctx] = await Promise.all([
    prisma.bankTransaction.findMany({
      where: { bookingDate: bounds(period) },
      select: BANK_SELECT,
      orderBy: [{ bookingDate: "asc" }, { id: "asc" }],
    }),
    loadBankContext(cards),
  ]);
  const out: ClassifiedBankRow[] = [];
  let foreign = 0;
  const twins = namelessTwinIds(rows);
  for (const r of rows) {
    if (twins.has(r.id)) continue;
    if ((r.currency ?? "MDL").toUpperCase() !== "MDL") {
      foreign += 1;
      continue;
    }
    const kind = classifyBankRow(r, ctx);
    const amountCents = Math.round(num(r.amount) * 100);
    const linkedCents = r.allocations.reduce((t, a) => t + Math.round(num(a.amount) * 100), 0);
    // A retail credit linked to client invoices for part of it: linked part = client payment, rest = retail.
    const parts = splitLinkedRetail(kind, amountCents, linkedCents);
    const day = dayKeyOf(r.bookingDate);
    for (const p of parts) {
      out.push({ ...r, kind: p.kind, day, part: p.cents / 100, ...(parts.length > 1 ? { fullAmount: amountCents / 100 } : {}) });
    }
  }
  return { rows: out, foreign };
}

const PURCHASE_SELECT = {
  id: true,
  seria: true,
  number: true,
  supplierIdno: true,
  supplierName: true,
  issueDate: true,
  totalExVat: true,
  totalAmount: true,
  vatAmount: true,
  expenseCategory: true,
  _count: { select: { lines: { where: { status: PurchaseLineStatus.Posted } } } },
} satisfies Prisma.PurchaseInvoiceSelect;

type PurchaseRow = Prisma.PurchaseInvoiceGetPayload<{ select: typeof PURCHASE_SELECT }>;

/** Live purchase invoices of the period: the same documents the supplier balances count. */
function loadPeriodPurchases(period: ResultsPeriod): Promise<PurchaseRow[]> {
  return prisma.purchaseInvoice.findMany({
    where: {
      eFacturaStatus: { in: [...PURCHASE_BALANCE_STATUSES] },
      supplierIdno: { not: null },
      totalAmount: { not: null },
      issueDate: bounds(period),
    },
    select: PURCHASE_SELECT,
  });
}

/** Without VAT: the invoice's own figure, else total − VAT. */
const purchaseExVat = (p: PurchaseRow): number =>
  p.totalExVat != null ? num(p.totalExVat) : num(p.totalAmount) - num(p.vatAmount);

const purchaseCategory = (p: PurchaseRow): ExpenseCategory | null =>
  effectiveExpenseCategory(p.expenseCategory, p._count.lines);

/** Remainders closed through the cash desk (ПКО): cash paid on those invoices (only the remainder). */
export function cashPkoPayments(
  sales: ReadonlyArray<{
    id: string;
    issueDate: Date | null;
    writtenOffAmount: Prisma.Decimal | null;
    writtenOffAt: Date | null;
    writtenOffKind: string;
  }>,
): Array<{ invoiceId: string; amount: number; day: string }> {
  return sales.flatMap((s) => {
    const at = s.writtenOffAt ?? s.issueDate;
    if (!s.writtenOffAmount || !at || writeOffKindOf(s.writtenOffKind) !== "cash_pko") return [];
    return [{ invoiceId: s.id, amount: num(s.writtenOffAmount), day: dayKeyOf(at) }];
  });
}

export async function loadResults(period: ResultsPeriod): Promise<ResultsResponse> {
  const range = bounds(period);
  const [sales, purchases, { report, internals }, cutover] = await Promise.all([
    prisma.fiscalInvoice.findMany({
      where: {
        eFacturaStatus: { in: STATEMENT_EFACTURA_STATUSES },
        totalAmount: { not: null },
        issueDate: range,
        AND: [excludeNonDeliveryWhere()],
      },
      select: {
        id: true,
        buyerIdno: true,
        buyerName: true,
        totalAmount: true,
        vatAmount: true,
        issueDate: true,
        receiptSettledAt: true,
        writtenOffAmount: true,
        writtenOffAt: true,
        writtenOffKind: true,
      },
    }),
    loadPeriodPurchases(period),
    computeSettlementsReportFull(),
    loadCutoverSettings(),
  ]);
  const [allocations, bank] = await Promise.all([
    sales.length === 0
      ? Promise.resolve([])
      : prisma.paymentAllocation.findMany({
          where: { fiscalInvoiceId: { in: sales.map((s) => s.id) } },
          select: {
            fiscalInvoiceId: true,
            amount: true,
            feeWriteOff: true,
            bankTransaction: { select: { bookingDate: true } },
          },
        }),
    loadClassifiedBank(period, internals.cards),
  ]);

  const balances = new Map<string, ResultsBalance>();
  for (const r of report.rows) balances.set(r.idno, { name: r.name, balance: r.balance, side: sideOf(r) });

  const result = buildResults({
    period,
    sales: sales.map((s) => ({
      id: s.id,
      buyerIdno: s.buyerIdno,
      buyerName: s.buyerName,
      total: num(s.totalAmount),
      vat: num(s.vatAmount),
      day: dayKeyOf(s.issueDate!),
      receiptDay: s.receiptSettledAt ? dayKeyOf(s.receiptSettledAt) : null,
    })),
    allocations: [
      ...allocations.map((a) => ({
        invoiceId: a.fiscalInvoiceId!,
        amount: num(a.amount) + num(a.feeWriteOff),
        day: dayKeyOf(a.bankTransaction.bookingDate),
      })),
      // «Закрыть остаток» through the cash desk (ПКО): the remainder is paid in cash
      // on that day. A write-off without money is not a payment.
      ...cashPkoPayments(sales),
    ],
    purchases: purchases.map((p) => ({
      id: p.id,
      exVat: purchaseExVat(p),
      day: dayKeyOf(p.issueDate!),
      category: purchaseCategory(p),
    })),
    bank: bank.rows.map((r) => ({ day: r.day, amount: r.part, kind: r.kind })),
    balances,
    paymentTermDays: internals.paymentTermDays,
    settlementsStart: cutover.startDate,
  });

  const cs = summarizeClients(report.rows);
  const ss = summarizeSuppliers(report.rows);
  return {
    ...result,
    now: {
      clientsOweUs: cs.oweUs,
      clientsOweUsCurrent: cs.oweUsCurrent,
      clientsOweUsPrior: cs.oweUsPrior,
      clientsOweUsUnsigned: cs.oweUsUnsigned,
      clientsOverdue: cs.overdue,
      clientsAdvance: cs.weOwe,
      suppliersWeOwe: ss.weOwe,
      suppliersPrepaid: ss.overpaid,
    },
    foreignCurrency: { count: bank.foreign },
  };
}

// ─── Drill-down ─────────────────────────────────────────────────────────────

/** Most rows a drill-down returns (the sum and count cover all). */
export const DETAIL_LIMIT = 500;

export interface BankDetailRow {
  id: string;
  date: string;
  amount: number;
  name: string | null;
  idno: string | null;
  purpose: string | null;
  /** Part of a bank row split between kinds (retail credit partly linked to a client invoice): the whole amount. */
  fullAmount?: number;
}

export interface BankDetailResponse {
  type: "bank";
  kind: BankKind;
  period: ResultsPeriod;
  rows: BankDetailRow[];
  count: number;
  total: number;
}

export interface PurchaseDetailRow {
  id: string;
  date: string;
  document: string;
  supplierIdno: string | null;
  supplierName: string | null;
  exVat: number;
}

export interface PurchaseDetailResponse {
  type: "purchases";
  category: PurchaseCategoryKey;
  period: ResultsPeriod;
  rows: PurchaseDetailRow[];
  bySupplier: Array<{ idno: string | null; name: string | null; count: number; exVat: number }>;
  count: number;
  total: number;
}

export type ResultsDetailResponse = BankDetailResponse | PurchaseDetailResponse;

const sumCents = (xs: readonly number[]): number => Math.round(xs.reduce((t, x) => t + Math.round(x * 100), 0)) / 100;

export async function loadBankDetail(period: ResultsPeriod, kind: BankKind): Promise<BankDetailResponse> {
  const { rows } = await loadClassifiedBank(period, null);
  const picked = rows.filter((r) => r.kind === kind);
  return {
    type: "bank",
    kind,
    period,
    count: picked.length,
    total: sumCents(picked.map((r) => r.part)),
    rows: picked.slice(0, DETAIL_LIMIT).map((r) => ({
      id: r.id,
      date: r.day,
      amount: r.part,
      ...(r.fullAmount !== undefined ? { fullAmount: r.fullAmount } : {}),
      name: r.counterpartyName?.trim() || null,
      idno: r.counterpartyIdno?.trim() || null,
      purpose: r.purpose?.trim() || null,
    })),
  };
}

export async function loadPurchaseDetail(
  period: ResultsPeriod,
  category: PurchaseCategoryKey,
): Promise<PurchaseDetailResponse> {
  const purchases = await loadPeriodPurchases(period);
  const picked = purchases
    .filter((p) => (purchaseCategory(p) ?? "none") === category)
    .map((p) => ({
      id: p.id,
      date: dayKeyOf(p.issueDate!),
      document: purchaseDocument(p.seria, p.number),
      supplierIdno: p.supplierIdno,
      supplierName: p.supplierName?.trim() || null,
      exVat: purchaseExVat(p),
    }))
    .sort((a, b) => b.exVat - a.exVat);
  const groups = new Map<string, { idno: string | null; name: string | null; count: number; cents: number }>();
  for (const p of picked) {
    const key = p.supplierIdno ?? p.supplierName ?? "—";
    const g = groups.get(key) ?? { idno: p.supplierIdno, name: p.supplierName, count: 0, cents: 0 };
    g.count += 1;
    g.cents += Math.round(p.exVat * 100);
    if (!g.name && p.supplierName) g.name = p.supplierName;
    groups.set(key, g);
  }
  return {
    type: "purchases",
    category,
    period,
    count: picked.length,
    total: sumCents(picked.map((p) => p.exVat)),
    rows: picked.slice(0, DETAIL_LIMIT),
    bySupplier: [...groups.values()]
      .map((g) => ({ idno: g.idno, name: g.name, count: g.count, exVat: g.cents / 100 }))
      .sort((a, b) => b.exVat - a.exVat),
  };
}
