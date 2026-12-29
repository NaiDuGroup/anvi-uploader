import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { STATEMENT_EFACTURA_STATUSES } from "@/lib/reconciliation/autoMatch";
import { loadRefunds } from "@/lib/reconciliation/credits";
import { excludeNonDeliveryWhere } from "@/lib/reconciliation/fiscalFlags";
import { computeClientStatement, loadSalesBalanceData } from "@/lib/reconciliation/report";
import { ISSUED_EFACTURA_STATUSES } from "@/lib/efactura/types";
import { isPaperSource } from "@/lib/purchasing/paperInvoiceCore";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";
import { loadOperationalIdnos } from "@/lib/reconciliation/operational";
import {
  computeSettlements,
  supplierPaymentCents,
  type SettlementDebit,
  type SettlementInput,
  type SettlementPurchase,
  type SettlementResult,
} from "./balance";
import { DEFAULT_COUNTERPARTY_CATEGORIES, isPurchaseOnlyCategory, isPurchaseOnlyParty, resolveCategory, SERVICE_CATEGORIES } from "./categories";
import { sliceLedger, withRunningBalance } from "./period";
import {
  buildCutover,
  cutoverDto,
  dayToDate,
  salesCutover,
  splitLedgerEntries,
  startOf,
  type Cutover,
  type CutoverSide,
  type OpeningBreakdown,
} from "./cutover";
import { loadCutoverSettings } from "./cutoverLoad";
import { loadPaymentTermDays } from "./paymentTermLoad";
import {
  duplicateUnsignedIds,
  DUPLICATE_TWIN_STATUSES,
  isUnsignedStatus,
  UNSIGNED_EFACTURA_STATUS,
  type InvoiceSignMark,
} from "./unsigned";
import {
  attributeCardPurchases,
  receiptsNotCoveredByCard,
  type CardPurchase,
} from "./cardPurchases";
import {
  isCounterpartyCategory,
  type CardMerchantGroup,
  type CardPaymentsSummary,
  type CounterpartyCategoryCode,
  type LedgerEntry,
  type LedgerEntryKind,
  type ArchivedLedgerEntry,
  type LedgerOpeningBreakdown,
  type OpeningBalanceDto,
  type SettlementLedgerResponse,
  type SettlementPeriod,
  type SettlementsResponse,
} from "./types";
import { purchaseDocument } from "@/lib/purchasing/purchaseDocument";

/** Purchase documents that count: same live set as sales (no draft / rejected / cancelled). */
export const PURCHASE_BALANCE_STATUSES: readonly number[] = ISSUED_EFACTURA_STATUSES;

const num = (d: Prisma.Decimal | null): number => (d == null ? 0 : Number(d));

export function refundedByTx(
  refunds: ReadonlyArray<{ amount: Prisma.Decimal; transaction: { id: string } }>,
): Map<string, number> {
  const map = new Map<string, number>();
  for (const r of refunds) {
    map.set(r.transaction.id, (map.get(r.transaction.id) ?? 0) + Number(r.amount));
  }
  return map;
}

export async function loadManualCategories(): Promise<SettlementInput["categories"]> {
  const rows = await prisma.counterpartyCategory.findMany({
    select: { idno: true, category: true, name: true },
  });
  const map = new Map<string, { category: CounterpartyCategoryCode; name: string | null }>();
  for (const r of rows) {
    if (isCounterpartyCategory(r.category)) map.set(r.idno, { category: r.category, name: r.name });
  }
  return map;
}

/** Carried-over balances (1C) by IDNO; empty when the table is not migrated yet. */
async function loadOpeningBalances(): Promise<{ amounts: Map<string, number>; dates: Map<string, Date> }> {
  try {
    const rows = await prisma.counterpartyOpeningBalance.findMany({
      select: { idno: true, amount: true, asOfDate: true },
    });
    return {
      amounts: new Map(rows.map((r) => [r.idno, Number(r.amount)])),
      dates: new Map(rows.map((r) => [r.idno, r.asOfDate])),
    };
  } catch (error) {
    console.error("settlements: opening balances not loaded:", error);
    return { amounts: new Map(), dates: new Map() };
  }
}

export async function loadOpeningBalance(idno: string): Promise<OpeningBalanceDto | null> {
  const row = await prisma.counterpartyOpeningBalance.findUnique({ where: { idno } });
  if (!row) return null;
  return {
    asOfDate: row.asOfDate.toISOString().slice(0, 10),
    amount: Number(row.amount),
    note: row.note,
    updatedAt: row.updatedAt.toISOString(),
  };
}

const PURCHASE_SELECT = {
  id: true,
  seria: true,
  number: true,
  supplierIdno: true,
  supplierName: true,
  totalAmount: true,
  issueDate: true,
  receiptRef: true,
  receiptMethod: true,
  receiptSettledAt: true,
  cashPaidAt: true,
  cashSource: true,
  cashNote: true,
  totalExVat: true,
  vatAmount: true,
  source: true,
  reviewedAt: true,
} satisfies Prisma.PurchaseInvoiceSelect;

export type PurchaseRow = Prisma.PurchaseInvoiceGetPayload<{ select: typeof PURCHASE_SELECT }>;

export function toSettlementPurchase(p: PurchaseRow): SettlementPurchase {
  return {
    id: p.id,
    supplierIdno: p.supplierIdno!,
    supplierName: p.supplierName,
    totalAmount: num(p.totalAmount),
    issueDate: p.issueDate,
    document: purchaseDocument(p.seria, p.number),
    receipt: p.receiptSettledAt
      ? { ref: p.receiptRef, method: p.receiptMethod, date: p.receiptSettledAt }
      : null,
    cash: p.cashPaidAt ? { date: p.cashPaidAt, source: p.cashSource } : null,
  };
}

export function loadLivePurchases(where: Prisma.PurchaseInvoiceWhereInput = {}): Promise<PurchaseRow[]> {
  return prisma.purchaseInvoice.findMany({
    where: {
      eFacturaStatus: { in: [...PURCHASE_BALANCE_STATUSES] },
      supplierIdno: { not: null },
      totalAmount: { not: null },
      ...where,
    },
    select: PURCHASE_SELECT,
  });
}

/** IDNOs of banks: a debit to one of them (or without a fiscal code) may be a card purchase. */
export function cardBankIdnos(categories: SettlementInput["categories"]): Set<string> {
  const bankIdnos = new Set<string>();
  for (const [idno, cat] of Object.entries(DEFAULT_COUNTERPARTY_CATEGORIES)) {
    if (cat === "bank") bankIdnos.add(idno);
  }
  for (const [idno, c] of categories) {
    if (c.category === "bank") bankIdnos.add(idno);
  }
  return bankIdnos;
}

/**
 * Name-match basis of the card attribution: IDNOs never auto-chosen (own,
 * service categories and operational IDNOs — Сверка «не клиент» list; a
 * manual non-service category lifts it) and the known supplier / payee names.
 */
export async function loadCardNameBasis(categories: SettlementInput["categories"]): Promise<{
  excluded: Set<string>;
  candidates: Array<{ idno: string; name: string }>;
  names: Map<string, string>;
}> {
  const [operational, company, supplierNames, payeeNames] = await Promise.all([
    loadOperationalIdnos(),
    getOrCreateCompanyProfile(),
    prisma.purchaseInvoice.findMany({
      where: { supplierIdno: { not: null }, supplierName: { not: null } },
      distinct: ["supplierIdno", "supplierName"],
      select: { supplierIdno: true, supplierName: true },
    }),
    prisma.bankTransaction.findMany({
      where: { direction: "DEBIT", counterpartyIdno: { not: null }, counterpartyName: { not: null } },
      distinct: ["counterpartyIdno", "counterpartyName"],
      select: { counterpartyIdno: true, counterpartyName: true },
    }),
  ]);
  const excluded = new Set<string>(operational);
  // A courier is a supplier for its delivery invoices only (paid by transfer): card
  // purchases are never attributed to it, as before it left the service categories.
  const noCards = (cat: CounterpartyCategoryCode) => SERVICE_CATEGORIES.has(cat) || isPurchaseOnlyCategory(cat);
  for (const [idno, cat] of Object.entries(DEFAULT_COUNTERPARTY_CATEGORIES)) {
    if (noCards(cat)) excluded.add(idno);
  }
  for (const [idno, c] of categories) {
    if (noCards(c.category)) excluded.add(idno);
    else excluded.delete(idno);
  }
  if (company.fiscalCode) excluded.add(company.fiscalCode);

  const names = new Map<string, string>();
  const candidates: Array<{ idno: string; name: string }> = [];
  for (const r of supplierNames) {
    candidates.push({ idno: r.supplierIdno!, name: r.supplierName! });
    if (!names.has(r.supplierIdno!)) names.set(r.supplierIdno!, r.supplierName!.trim());
  }
  for (const r of payeeNames) {
    candidates.push({ idno: r.counterpartyIdno!, name: r.counterpartyName! });
    if (!names.has(r.counterpartyIdno!)) names.set(r.counterpartyIdno!, r.counterpartyName!.trim());
  }
  for (const [idno, c] of categories) {
    if (c.name?.trim()) {
      candidates.push({ idno, name: c.name });
      names.set(idno, c.name.trim());
    }
  }
  return { excluded, candidates, names };
}

/**
 * Card purchases (bank debits to the bank itself / without a fiscal code)
 * attributed to suppliers: alias > name > amount. `purchases` = the live
 * purchase invoices used for the amount match.
 */
export async function loadCardPurchases(
  purchases: readonly SettlementPurchase[],
  categories: SettlementInput["categories"],
): Promise<{ cards: CardPurchase[]; names: Map<string, string> }> {
  const bankIdnos = cardBankIdnos(categories);
  const [{ excluded, candidates, names }, debits, aliases] = await Promise.all([
    loadCardNameBasis(categories),
    prisma.bankTransaction.findMany({
      where: {
        direction: "DEBIT",
        currency: "MDL",
        purpose: { not: null },
        OR: [{ counterpartyIdno: null }, { counterpartyIdno: { in: [...bankIdnos] } }],
      },
      select: { id: true, amount: true, bookingDate: true, purpose: true },
    }),
    prisma.cardMerchantAlias.findMany({ select: { merchantKey: true, idno: true } }),
  ]);
  const settledByBank = await loadBankSettledInvoiceKeys(new Set(debits.map((d) => d.id)));

  const cards = attributeCardPurchases({
    debits: debits.map((d) => ({ ...d, amount: num(d.amount) })),
    aliases,
    names: candidates,
    invoices: purchases.map((p) => ({
      supplierIdno: p.supplierIdno,
      totalAmount: p.totalAmount,
      issueDate: p.issueDate,
      // Already paid by B/f, cash or a confirmed bank transfer: a card amount match
      // takes these only when no open invoice fits.
      settled: !!p.receipt || !!p.cash || settledByBank.has(`${p.supplierIdno}|${p.document}`),
    })),
    excludedIdnos: excluded,
  });
  return { cards, names };
}

/**
 * `supplierIdno|seria+number` of purchase invoices with a confirmed payment
 * allocation from a bank transfer (not from one of the card debits being
 * attributed). Empty when the table is missing.
 */
async function loadBankSettledInvoiceKeys(cardDebitIds: ReadonlySet<string>): Promise<Set<string>> {
  try {
    const rows = await prisma.supplierPaymentAllocation.findMany({
      where: { status: "confirmed" },
      select: {
        bankTransactionId: true,
        purchaseInvoice: { select: { supplierIdno: true, seria: true, number: true } },
      },
    });
    const keys = new Set<string>();
    for (const r of rows) {
      if (cardDebitIds.has(r.bankTransactionId) || !r.purchaseInvoice.supplierIdno) continue;
      keys.add(`${r.purchaseInvoice.supplierIdno}|${purchaseDocument(r.purchaseInvoice.seria, r.purchaseInvoice.number)}`);
    }
    return keys;
  } catch {
    return new Set();
  }
}

/**
 * Purchase invoices each bank transaction (transfer or card debit) is
 * confirmed against, with the linked amount — a payment ≥ S linked to an
 * invoice before the start pays it (cutover). Empty when the table is missing.
 */
export async function loadSupplierLinks(
  where: { bankTransactionIds?: readonly string[] } = {},
): Promise<Map<string, Array<{ invoiceId: string; amount: number }>>> {
  try {
    const rows = await prisma.supplierPaymentAllocation.findMany({
      where: {
        status: "confirmed",
        staleReason: null,
        ...(where.bankTransactionIds ? { bankTransactionId: { in: [...where.bankTransactionIds] } } : {}),
      },
      select: { bankTransactionId: true, purchaseInvoiceId: true, amount: true },
    });
    const map = new Map<string, Array<{ invoiceId: string; amount: number }>>();
    for (const r of rows) {
      const list = map.get(r.bankTransactionId) ?? [];
      list.push({ invoiceId: r.purchaseInvoiceId, amount: Number(r.amount) });
      map.set(r.bankTransactionId, list);
    }
    return map;
  } catch {
    return new Map();
  }
}

/** Counts / sums for «Оплаты картой» and merchants grouped by key. */
export function summarizeCardPurchases(
  cards: readonly CardPurchase[],
  nameOf: (idno: string) => string | null,
): CardPaymentsSummary {
  const c = (n: number) => Math.round(n * 100);
  const out = {
    attributedCount: 0,
    attributedSum: 0,
    unattributedCount: 0,
    unattributedSum: 0,
    ignoredCount: 0,
    ignoredSum: 0,
    byAmountCount: 0,
  };
  type G = CardMerchantGroup & { last: number; idnos: Set<string>; sources: Set<string> };
  const groups = new Map<string, G>();
  for (const p of cards) {
    const amount = c(p.amount);
    if (p.idno) {
      out.attributedCount += 1;
      out.attributedSum += amount;
      if (p.source === "amount") out.byAmountCount += 1;
    } else if (p.ignored) {
      out.ignoredCount += 1;
      out.ignoredSum += amount;
    } else {
      out.unattributedCount += 1;
      out.unattributedSum += amount;
    }
    let g = groups.get(p.merchantKey);
    if (!g) {
      g = {
        merchantKey: p.merchantKey,
        merchantRaw: p.merchantRaw,
        count: 0,
        sum: 0,
        lastDate: p.purchaseDate.toISOString(),
        attributedCount: 0,
        attributedSum: 0,
        idno: null,
        idnoName: null,
        source: null,
        last: 0,
        idnos: new Set(),
        sources: new Set(),
      };
      groups.set(p.merchantKey, g);
    }
    g.count += 1;
    g.sum += amount;
    if (p.purchaseDate.getTime() >= g.last) {
      g.last = p.purchaseDate.getTime();
      g.lastDate = p.purchaseDate.toISOString();
      g.merchantRaw = p.merchantRaw;
    }
    if (p.idno) {
      g.attributedCount += 1;
      g.attributedSum += amount;
      g.idnos.add(p.idno);
    }
    g.sources.add(p.ignored ? "ignored" : (p.source ?? "none"));
  }
  const merchants: CardMerchantGroup[] = [...groups.values()]
    .map(({ idnos, sources, ...rest }) => {
      const { last, ...g } = rest;
      void last;
      const idno = idnos.size === 1 ? [...idnos][0]! : null;
      let source: CardMerchantGroup["source"] = null;
      if (sources.has("ignored")) source = "ignored";
      else if (sources.has("alias")) source = "alias";
      else if (sources.has("name")) source = "name";
      else if (sources.has("amount")) source = sources.size === 1 ? "amount" : "mixed";
      return {
        ...g,
        sum: g.sum / 100,
        attributedSum: g.attributedSum / 100,
        idno,
        idnoName: idno ? nameOf(idno) : null,
        source,
      };
    })
    .sort((a, b) => b.sum - b.attributedSum - (a.sum - a.attributedSum) || b.sum - a.sum);
  return {
    attributedCount: out.attributedCount,
    attributedSum: out.attributedSum / 100,
    unattributedCount: out.unattributedCount,
    unattributedSum: out.unattributedSum / 100,
    ignoredCount: out.ignoredCount,
    ignoredSum: out.ignoredSum / 100,
    byAmountCount: out.byAmountCount,
    merchants,
  };
}

/** Raw inputs behind the report, reused by «Проверить» and the supplier matching. */
export interface SettlementsInternals {
  purchases: PurchaseRow[];
  debits: Array<{
    id: string;
    amount: number;
    bookingDate: Date;
    counterpartyIdno: string | null;
    counterpartyName: string | null;
    txTypeCode: string | null;
    documentNumber: string | null;
    purpose: string | null;
  }>;
  cards: CardPurchase[];
  refundedByTx: Map<string, number>;
  categories: SettlementInput["categories"];
  salesInvoices: Array<{
    id: string;
    seria: string;
    number: string;
    buyerIdno: string | null;
    totalAmount: Prisma.Decimal | null;
    vatAmount: Prisma.Decimal | null;
    issueDate: Date | null;
    receiptRef?: string | null;
    receiptSettledAt?: Date | null;
  }>;
  names: Map<string, string>;
  /** «Дата начала учёта» the report was built with. */
  cutover: Cutover;
  /** Incoming bank payments with the part linked to sales invoices (for «Деньги без фактуры»). */
  credits: SettlementsCredit[];
  /** «Срок оплаты, дней» the report was built with. */
  paymentTermDays: number;
  /** Open sales documents of parties that owe us (payment reminders). */
  openSales: SettlementResult["openSales"];
  /** Status-7 sales invoices by id: not signed by the buyer / looks like a duplicate. */
  signMarks: Map<string, InvoiceSignMark>;
  /**
   * Supplier matching contexts, set by the «Проверить» build (`checksLoad.ts`)
   * so «Сегодня» reuses them; undefined when the checks did not run.
   */
  supplierContexts?: Map<string, import("./supplierMatchLoad").SupplierContext>;
}

/** An incoming payment as the debt book needs it. */
export interface SettlementsCredit {
  id: string;
  amount: number;
  bookingDate: Date;
  counterpartyIdno: string | null;
  counterpartyName: string | null;
  purpose: string | null;
  matchStatus: string;
  /** Sum linked to sales invoices (bank fee write-offs included). */
  allocated: number;
}

/** Bulk-loads both sides (a handful of queries, no per-party lookups). */
export async function computeSettlementsReport(): Promise<SettlementsResponse> {
  return (await computeSettlementsReportFull()).report;
}

export async function computeSettlementsReportFull(): Promise<{
  report: SettlementsResponse;
  internals: SettlementsInternals;
}> {
  const [
    salesData,
    salesInvoices,
    credits,
    purchases,
    purchasesWithoutTotals,
    debits,
    categories,
    openingBalances,
    cutoverSettings,
    supplierLinks,
    paymentTermDays,
  ] = await Promise.all([
      loadSalesBalanceData(),
      prisma.fiscalInvoice.findMany({
        where: {
          eFacturaStatus: { in: STATEMENT_EFACTURA_STATUSES },
          totalAmount: { not: null },
          buyerIdno: { not: null },
          AND: [excludeNonDeliveryWhere()],
        },
        select: {
          id: true,
          seria: true,
          number: true,
          buyerIdno: true,
          buyerName: true,
          totalAmount: true,
          vatAmount: true,
          issueDate: true,
          receiptRef: true,
          receiptSettledAt: true,
          eFacturaStatus: true,
          writtenOffAmount: true,
          writtenOffAt: true,
        },
      }),
      prisma.bankTransaction.findMany({
        where: { direction: "CREDIT" },
        select: {
          id: true,
          amount: true,
          bookingDate: true,
          counterpartyIdno: true,
          counterpartyName: true,
          purpose: true,
          matchStatus: true,
          documentNumber: true,
          allocations: {
            where: { fiscalInvoiceId: { not: null } },
            select: { amount: true, feeWriteOff: true, fiscalInvoice: { select: { id: true, buyerIdno: true, issueDate: true } } },
          },
        },
      }),
      loadLivePurchases(),
      prisma.purchaseInvoice.count({
        where: { eFacturaStatus: { in: [...PURCHASE_BALANCE_STATUSES] }, detailsFetchedAt: null },
      }),
      prisma.bankTransaction.findMany({
        where: { direction: "DEBIT", currency: "MDL", counterpartyIdno: { not: null } },
        select: {
          id: true,
          amount: true,
          bookingDate: true,
          counterpartyIdno: true,
          counterpartyName: true,
          txTypeCode: true,
          documentNumber: true,
          purpose: true,
        },
        orderBy: { bookingDate: "desc" },
      }),
      loadManualCategories(),
      loadOpeningBalances(),
      loadCutoverSettings(),
      loadSupplierLinks(),
      loadPaymentTermDays(),
    ]);
  const cutover = buildCutover(cutoverSettings, openingBalances.dates);
  const signMarks = await loadInvoiceSignMarks(salesInvoices);

  const names = new Map(salesData.nameByIdno);
  for (const d of debits) {
    if (d.counterpartyIdno && d.counterpartyName?.trim() && !names.has(d.counterpartyIdno)) {
      names.set(d.counterpartyIdno, d.counterpartyName.trim());
    }
  }

  const settlementPurchases = purchases.map(toSettlementPurchase);
  const { cards, names: cardNames } = await loadCardPurchases(settlementPurchases, categories);
  for (const [idno, name] of cardNames) if (!names.has(idno)) names.set(idno, name);
  const refunded = refundedByTx(salesData.attribution.refunds);
  const debitRows = debits.map((d) => ({ ...d, amount: num(d.amount), links: supplierLinks.get(d.id) }));

  const salesSides = salesCutover({
    cutover,
    invoices: salesInvoices.map((i) => ({
      id: i.id,
      buyerIdno: i.buyerIdno!,
      buyerName: i.buyerName,
      totalAmount: num(i.totalAmount),
      issueDate: i.issueDate,
      receiptSettledAt: i.receiptSettledAt,
      document: `${i.seria}${i.number}`,
      ...(signMarks.get(i.id)?.unsigned ? { unsigned: true } : {}),
      ...(signMarks.get(i.id)?.duplicate ? { duplicate: true } : {}),
    })),
    credits: credits.map((c) => ({
      id: c.id,
      amount: num(c.amount),
      bookingDate: c.bookingDate,
      counterpartyIdno: c.counterpartyIdno,
      matchStatus: c.matchStatus,
      allocations: c.allocations.map((a) => ({
        amount: num(a.amount),
        feeWriteOff: a.feeWriteOff == null ? 0 : num(a.feeWriteOff),
        buyerIdno: a.fiscalInvoice?.buyerIdno ?? null,
        invoiceId: a.fiscalInvoice?.id ?? null,
        invoiceDate: a.fiscalInvoice?.issueDate ?? null,
      })),
    })),
    refunds: salesData.attribution.refunds.map((r) => ({
      ownerIdno: r.ownerIdno,
      amount: num(r.amount),
      date: r.transaction.bookingDate,
    })),
    writeOffs: salesInvoices.flatMap((i) =>
      i.writtenOffAmount && i.buyerIdno
        ? [
            {
              buyerIdno: i.buyerIdno,
              invoiceId: i.id,
              invoiceDate: i.issueDate,
              amount: num(i.writtenOffAmount),
              date: i.writtenOffAt ?? i.issueDate ?? new Date(),
            },
          ]
        : [],
    ),
  });
  // Names of buyers known only from the payer side.
  for (const side of salesSides.values()) {
    if (!side.clientName) side.clientName = salesData.balances.get(side.buyerIdno)?.clientName ?? names.get(side.buyerIdno) ?? null;
  }

  const result = computeSettlements({
    ownIdno: salesData.ownIdno,
    operationalIdnos: salesData.operationalSet,
    sales: salesData.balances,
    salesInvoices: salesInvoices.map((i) => ({
      buyerIdno: i.buyerIdno!,
      totalAmount: num(i.totalAmount),
      issueDate: i.issueDate,
      document: `${i.seria}${i.number}`,
    })),
    credits: credits.map((c) => ({
      id: c.id,
      amount: num(c.amount),
      bookingDate: c.bookingDate,
      counterpartyIdno: c.counterpartyIdno,
      matchStatus: c.matchStatus,
      documentNumber: c.documentNumber,
      allocatedBuyerIdnos: c.allocations.flatMap((a) =>
        a.fiscalInvoice?.buyerIdno ? [a.fiscalInvoice.buyerIdno] : [],
      ),
    })),
    purchases: settlementPurchases,
    debits: debitRows,
    cardPayments: cards.flatMap((c) =>
      c.idno
        ? [
            {
              debitId: c.debitId,
              idno: c.idno,
              amount: c.amount,
              date: c.purchaseDate,
              merchant: c.merchantRaw,
              links: supplierLinks.get(c.debitId),
            },
          ]
        : [],
    ),
    refundedByTx: refunded,
    categories,
    names,
    purchasesWithoutTotals,
    openingBalances: openingBalances.amounts,
    openingDates: openingBalances.dates,
    cutover,
    salesSides,
    paymentTermDays,
  });

  const { openSales, ...resultDto } = result;
  const rowName = new Map(result.rows.map((r) => [r.idno, r.name]));
  const cardPayments = summarizeCardPurchases(
    cards,
    (idno) => rowName.get(idno) ?? categories.get(idno)?.name ?? names.get(idno) ?? null,
  );

  return {
    report: {
      ...resultDto,
      cardPayments,
      cutover: cutoverDto(cutover),
      paymentTermDays,
      generatedAt: new Date().toISOString(),
    },
    internals: {
      purchases,
      debits: debitRows,
      cards,
      refundedByTx: refunded,
      categories,
      salesInvoices,
      names,
      cutover,
      credits: credits.map((c) => ({
        id: c.id,
        amount: num(c.amount),
        bookingDate: c.bookingDate,
        counterpartyIdno: c.counterpartyIdno,
        counterpartyName: c.counterpartyName,
        purpose: c.purpose,
        matchStatus: c.matchStatus,
        allocated:
          Math.round(
            c.allocations.reduce((t, a) => t + num(a.amount) * 100 + (a.feeWriteOff == null ? 0 : num(a.feeWriteOff) * 100), 0),
          ) / 100,
      })),
      paymentTermDays,
      openSales,
      signMarks,
    },
  };
}

/** Sign marks of the given sales invoice ids (only status-7 ones get a mark). */
async function loadSignMarksByIds(ids: readonly string[]): Promise<Map<string, InvoiceSignMark>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.fiscalInvoice.findMany({
    where: { id: { in: [...new Set(ids)] }, eFacturaStatus: UNSIGNED_EFACTURA_STATUS },
    select: { id: true, buyerIdno: true, totalAmount: true, issueDate: true, eFacturaStatus: true },
  });
  return loadInvoiceSignMarks(rows);
}

/**
 * «Не подписана клиентом» / «похоже на дубль» marks of the status-7 sales
 * invoices among `invoices` (by id). One extra query for the possible twins
 * (signed or cancelled invoices of the same buyers).
 */
export async function loadInvoiceSignMarks(
  invoices: ReadonlyArray<{
    id: string;
    buyerIdno: string | null;
    totalAmount: Prisma.Decimal | null;
    issueDate: Date | null;
    eFacturaStatus: number | null;
  }>,
): Promise<Map<string, InvoiceSignMark>> {
  const unsigned = invoices.filter((i) => isUnsignedStatus(i.eFacturaStatus) && i.buyerIdno);
  const marks = new Map<string, InvoiceSignMark>();
  if (unsigned.length === 0) return marks;
  const twins = await prisma.fiscalInvoice.findMany({
    where: {
      buyerIdno: { in: [...new Set(unsigned.map((i) => i.buyerIdno!))] },
      eFacturaStatus: { in: [...DUPLICATE_TWIN_STATUSES] },
      totalAmount: { not: null },
    },
    select: { id: true, buyerIdno: true, totalAmount: true, issueDate: true, eFacturaStatus: true },
  });
  const lite = (i: { id: string; buyerIdno: string | null; totalAmount: Prisma.Decimal | null; issueDate: Date | null; eFacturaStatus: number | null }) => ({
    id: i.id,
    buyerIdno: i.buyerIdno,
    totalAmount: i.totalAmount == null ? null : Number(i.totalAmount),
    issueDate: i.issueDate,
    status: i.eFacturaStatus,
  });
  const dupes = duplicateUnsignedIds([...unsigned.map(lite), ...twins.map(lite)]);
  for (const i of unsigned) marks.set(i.id, { unsigned: true, duplicate: dupes.has(i.id) });
  return marks;
}

const STATEMENT_KIND: Record<string, LedgerEntryKind | null> = {
  invoice: "sale_invoice",
  payment: "payment_in",
  receipt: "receipt",
  historical_invoice: "historical_invoice",
  refund: "refund",
  write_off: "write_off",
  cash_pko: "cash_pko",
  // Paper FF synthetic debits are an act-only device; balances never include them.
  paper_invoice: null,
};

/** Opening parts for the card header, MDL, + they owe us (writtenOff: amount removed, + = a debt to us). */
export function openingBreakdownDto(b: OpeningBreakdown): LedgerOpeningBreakdown {
  const m = (c: number) => c / 100;
  return {
    advance: m(b.sales.advance + b.purchases.advance),
    unpaidWindow: m(b.sales.unpaidWindow + b.purchases.unpaidWindow),
    linkedOld: m(b.sales.linkedOld + b.purchases.linkedOld),
    writtenOff: m(b.sales.writtenOff + b.purchases.writtenOff),
    writtenOffAbs: m(Math.abs(b.sales.writtenOff) + Math.abs(b.purchases.writtenOff)),
  };
}

/**
 * One party's movements on both sides in date order with a running balance
 * (+ they owe us). Sales entries come from the reconciliation act.
 */
export async function loadSettlementLedger(
  idno: string,
  period: SettlementPeriod = { from: null, to: null },
): Promise<SettlementLedgerResponse> {
  const [statement, allPurchases, categories, debits, refunds, openingBalance, operational, cutoverSettings] = await Promise.all([
    computeClientStatement(idno),
    // All live purchases: the card amount match looks across suppliers.
    loadLivePurchases(),
    loadManualCategories(),
    prisma.bankTransaction.findMany({
      where: { direction: "DEBIT", currency: "MDL", counterpartyIdno: idno },
      select: {
        id: true,
        amount: true,
        bookingDate: true,
        counterpartyIdno: true,
        counterpartyName: true,
        txTypeCode: true,
        documentNumber: true,
        purpose: true,
      },
    }),
    // Only refunds on this party's own debits matter for the paid-to-them share.
    loadRefunds(prisma, idno),
    loadOpeningBalance(idno).catch(() => null),
    loadOperationalIdnos(),
    loadCutoverSettings(),
  ]);
  const cutover = buildCutover(
    cutoverSettings,
    openingBalance ? new Map([[idno, openingBalance.asOfDate]]) : new Map<string, string>(),
  );

  const purchases = allPurchases.filter((p) => p.supplierIdno === idno);
  const { cards: allCards } = await loadCardPurchases(
    allPurchases.map(toSettlementPurchase),
    categories,
  );
  const cards = allCards.filter((c) => c.idno === idno);
  // A card debit attributed to ANY supplier moves off the bank's row (the
  // list does the same in computeSettlements), so skip every attributed one —
  // not just this party's — or the bank ledger counts it twice.
  const cardIds = new Set(allCards.flatMap((c) => (c.idno ? [c.debitId] : [])));
  const supplierLinks = await loadSupplierLinks({
    bankTransactionIds: [...debits.map((d) => d.id), ...cards.map((c) => c.debitId)],
  });
  const linksOf = (id: string) => supplierLinks.get(id)?.map((l) => ({ key: l.invoiceId, amount: l.amount }));

  type Raw = Omit<LedgerEntry, "balance"> & {
    sort: number;
    side: CutoverSide;
    invoiceKey?: string | null;
    links?: Array<{ key: string; amount: number }>;
  };
  const raw: Raw[] = [];
  const sortOf = (iso: string | null): number => (iso ? new Date(iso).getTime() : Number.MAX_SAFE_INTEGER);

  // Courier: purchase side only — its cash-on-delivery transfers are buyers' money (as in the list).
  const purchaseOnly = isPurchaseOnlyParty(idno, categories.get(idno)?.category);
  for (const e of purchaseOnly ? [] : statement?.entries ?? []) {
    const kind = STATEMENT_KIND[e.kind];
    if (!kind) continue;
    raw.push({
      kind,
      date: e.date,
      document: e.document,
      description: e.bankFee ? "Комиссия банка (удержана при переводе)" : e.description,
      amount: Number(e.debit) - Number(e.credit),
      payerName: e.payerName ?? null,
      side: "sales",
      invoiceKey: e.kind === "invoice" ? e.sourceId : null,
      links: e.links?.map((l) => ({ key: l.invoiceId, amount: l.amount })),
      sort: sortOf(e.date) + (Number(e.credit) > 0 ? 1 : 0),
      ...((e.kind === "write_off" || e.kind === "cash_pko") && e.links?.[0]
        ? { writeOffInvoiceId: e.links[0].invoiceId }
        : {}),
    });
  }

  for (const p of purchases) {
    const date = p.issueDate?.toISOString() ?? null;
    raw.push({
      kind: "purchase_invoice",
      date,
      document: purchaseDocument(p.seria, p.number),
      description: null,
      amount: -num(p.totalAmount),
      side: "purchase",
      invoiceKey: p.id,
      sort: sortOf(date),
      ...(isPaperSource(p.source) ? { paper: true, paperPending: !p.reviewedAt } : {}),
    });
  }

  const refunded = refundedByTx(refunds);
  for (const d of debits) {
    if (cardIds.has(d.id)) continue;
    const debit: SettlementDebit = { ...d, amount: num(d.amount) };
    const counted = supplierPaymentCents(debit, refunded);
    if (counted === 0) continue;
    const date = d.bookingDate.toISOString();
    raw.push({
      kind: "payment_out",
      date,
      document: d.documentNumber?.trim() || "—",
      description: d.purpose?.trim() || null,
      amount: counted / 100,
      side: "purchase",
      links: linksOf(d.id),
      sort: sortOf(date) + 1,
    });
  }

  for (const c of cards) {
    const date = c.purchaseDate.toISOString();
    raw.push({
      kind: "card_payment_out",
      date,
      document: c.merchantRaw,
      description: c.purpose?.trim() || null,
      amount: Math.round(c.amount * 100) / 100,
      cardSource: c.source,
      side: "purchase",
      links: linksOf(c.debitId),
      sort: sortOf(date) + 1,
    });
  }

  const receipts = receiptsNotCoveredByCard(
    purchases.flatMap((p) =>
      p.receiptSettledAt
        ? [
            {
              document: purchaseDocument(p.seria, p.number),
              supplierIdno: idno,
              amount: num(p.totalAmount),
              date: p.receiptSettledAt,
              ref: p.receiptRef,
              method: p.receiptMethod,
              invoiceId: p.id,
            },
          ]
        : [],
    ),
    cards.map((c) => ({ debitId: c.debitId, idno, amount: c.amount, date: c.purchaseDate })),
  );
  for (const r of receipts) {
    const date = r.date.toISOString();
    raw.push({
      kind: "receipt_out",
      date,
      document: r.document,
      description: r.ref?.trim() || null,
      amount: r.amount,
      receiptMethod: r.method,
      side: "purchase",
      links: [{ key: r.invoiceId, amount: r.amount }],
      sort: sortOf(date) + 1,
    });
  }

  // «Оплачено наличными» (a B/f receipt on the same invoice wins).
  for (const p of purchases) {
    if (!p.cashPaidAt || p.receiptSettledAt) continue;
    const amount = num(p.totalAmount);
    if (amount === 0) continue;
    const date = p.cashPaidAt.toISOString();
    raw.push({
      kind: "cash_out",
      date,
      document: purchaseDocument(p.seria, p.number),
      description: p.cashNote?.trim() || null,
      amount,
      cashSource: p.cashSource,
      side: "purchase",
      links: [{ key: p.id, amount }],
      sort: sortOf(date) + 1,
    });
  }

  // «Дата начала учёта»: documents before this party's start go to the archive;
  // the opening is the manual one (on/after the start) or history − written-off old invoices.
  const { live, archive, opening: auto } = splitLedgerEntries(cutover, idno, raw);
  const partyStart = startOf(cutover, idno);
  const manualCounts = !!openingBalance && cutover.manualStarts.has(idno);
  const openingAmount = manualCounts ? openingBalance!.amount : auto.opening / 100;
  const firstDocumentSort = live.reduce((m, r) => Math.min(m, r.sort), Number.MAX_SAFE_INTEGER);
  const counted: Raw[] = [...live];
  counted.push({
    kind: "opening_balance",
    date: new Date(`${partyStart}T12:00:00.000Z`).toISOString(),
    document: "",
    description: manualCounts ? openingBalance!.note : null,
    amount: openingAmount,
    openingSource: manualCounts ? "manual" : "auto",
    side: "sales",
    // Before any same-day document.
    sort: dayToDate(partyStart).getTime() - 1,
  });

  counted.sort((a, b) => a.sort - b.sort);

  // «не подписана клиентом» / «похоже на дубль» on our sales invoices.
  const signMarks = await loadSignMarksByIds(
    raw.flatMap((r) => (r.kind === "sale_invoice" && r.invoiceKey ? [r.invoiceKey] : [])),
  ).catch((error) => {
    console.error("settlements ledger: invoice sign marks not loaded:", error);
    return new Map<string, InvoiceSignMark>();
  });
  const markOf = (key: string | null | undefined) => {
    const m = key ? signMarks.get(key) : undefined;
    return m ? { signMark: m } : {};
  };

  const all: LedgerEntry[] = withRunningBalance(
    counted.map(({ sort, side, invoiceKey, links, ...r }) => {
      void sort;
      void side;
      void links;
      return { ...r, ...markOf(invoiceKey) };
    }),
  );
  const balance = all.length > 0 ? all[all.length - 1]!.balance : 0;
  const slice = sliceLedger(all, period);
  const archived: ArchivedLedgerEntry[] = archive
    .sort((a, b) => a.sort - b.sort)
    .map(({ sort, side, invoiceKey, links, ...r }) => {
      void sort;
      void side;
      void links;
      return { ...r, ...markOf(invoiceKey) };
    });

  const name =
    (statement && statement.buyer.name !== "—" ? statement.buyer.name : null) ||
    purchases.find((p) => p.supplierName)?.supplierName ||
    debits.find((d) => d.counterpartyName)?.counterpartyName ||
    "—";

  const manual = categories.get(idno);
  let salesInvoicedTotal = 0;
  let purchasesInvoicedTotal = 0;
  // Who the party is: from every document, archived ones included (same as the list).
  const categoryEntries = [...all, ...archived];
  for (const e of categoryEntries) {
    if (e.kind === "sale_invoice" || e.kind === "historical_invoice") salesInvoicedTotal += e.amount;
    else if (e.kind === "purchase_invoice") purchasesInvoicedTotal -= e.amount;
  }
  const resolved = resolveCategory({
    idno,
    manual: manual?.category,
    hasPurchaseInvoices: categoryEntries.some((e) => e.kind === "purchase_invoice"),
    hasSalesInvoices: categoryEntries.some((e) => e.kind === "sale_invoice"),
    operational: operational.has(idno),
    salesInvoiced: salesInvoicedTotal,
    purchasesInvoiced: purchasesInvoicedTotal,
  });

  return {
    idno,
    name: manual?.name?.trim() || name,
    category: resolved.category,
    categorySource: resolved.source,
    autoCategory: resolved.autoCategory,
    autoCategorySource: resolved.autoSource,
    entries: slice.entries,
    balance,
    period,
    opening: slice.opening,
    closing: slice.closing,
    totals: slice.totals,
    openingBalance,
    firstDocumentDate:
      firstDocumentSort < Number.MAX_SAFE_INTEGER ? new Date(firstDocumentSort).toISOString() : null,
    cutover: {
      ...cutoverDto(cutover),
      partyStart,
      openingSource: manualCounts ? "manual" : "auto",
      openingAmount,
      openingSplit: manualCounts
        ? null
        : { sales: auto.sales.opening / 100, purchases: auto.purchases.opening / 100 },
      breakdown: manualCounts ? null : openingBreakdownDto(auto),
      manualIgnored: !!openingBalance && !manualCounts,
      archive: archived,
    },
  };
}
