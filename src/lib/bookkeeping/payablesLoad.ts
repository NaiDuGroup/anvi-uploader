/**
 * Server side of «Поставщики → К оплате» and the supplier blocks of «Сегодня».
 * One settlements load + the supplier matching contexts (no per-supplier queries).
 */
import { prisma } from "@/lib/prisma";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";
import { loadOperationalIdnos } from "@/lib/reconciliation/operational";
import { loadSupplierBankAccounts } from "@/lib/purchasing/supplierBankAccounts";
import type { Cutover } from "@/lib/settlements/cutover";
import { computeSettlementsReportFull, type SettlementsInternals } from "@/lib/settlements/load";
import { loadSupplierTermDays } from "@/lib/settlements/paymentTermLoad";
import {
  buildSupplierContexts,
  loadSupplierAllocations,
  toSupplierCard,
  type SupplierContext,
} from "@/lib/settlements/supplierMatchLoad";
import type { SettlementRow } from "@/lib/settlements/types";
import { sideOf } from "./debtBook";
import {
  buildPayableSupplier,
  groupPendingLinks,
  summarizePayables,
  type PayableInvoiceInput,
  type PayableSupplier,
  type PayablesSummary,
  type PendingLinkInput,
  type PendingPayment,
} from "./payables";

const ZERO = 0.005;
const cents = (n: number): number => Math.round(n * 100);

export interface PayablesResponse {
  generatedAt: string;
  termDays: number;
  suppliers: PayableSupplier[];
  summary: PayablesSummary;
  /** «Оплаты на подтверждение»: suggested supplier links grouped per payment. */
  pending: PendingPayment[];
  /** «Дата начала учёта» (invoices before it are not listed). */
  cutoverStart: string | null;
}

/** Contexts for every supplier, the same build as «Проверить» (stale links recomputed in memory). */
export async function loadSupplierContexts(internals: SettlementsInternals): Promise<Map<string, SupplierContext>> {
  if (internals.supplierContexts) return internals.supplierContexts;
  const [allocations, company, operational] = await Promise.all([
    loadSupplierAllocations(),
    getOrCreateCompanyProfile(),
    loadOperationalIdnos(),
  ]);
  return buildSupplierContexts(
    {
      purchases: internals.purchases,
      debits: internals.debits,
      cards: internals.cards,
      refundedByTx: internals.refundedByTx,
      categories: internals.categories,
      ownIdno: company.fiscalCode || null,
      operationalIdnos: operational,
    },
    allocations,
  );
}

/** Pure: suppliers we owe with the invoices behind the debt, overpaid totals, pending links. */
export function payablesFromContexts(input: {
  rows: readonly SettlementRow[];
  ctxs: ReadonlyMap<string, SupplierContext>;
  cutover: Cutover | null;
  termDays: number;
  now: Date;
}): { suppliers: PayableSupplier[]; overpaid: { total: number; count: number }; pending: PendingPayment[] } {
  const suppliers: PayableSupplier[] = [];
  let overpaid = 0;
  let overpaidCount = 0;
  for (const row of input.rows) {
    if (sideOf(row) !== "suppliers") continue;
    if (row.balance > ZERO) {
      overpaid += cents(row.balance);
      overpaidCount += 1;
      continue;
    }
    if (row.balance >= -ZERO) continue;
    const ctx = input.ctxs.get(row.idno);
    const card = toSupplierCard(ctx, row.idno, input.cutover);
    const open: PayableInvoiceInput[] = card.invoices
      .filter((i) => i.status === "unpaid" || i.status === "partial")
      .map((i) => ({
        id: i.id,
        document: i.document,
        issueDate: i.issueDate ? new Date(i.issueDate) : null,
        total: i.total,
        left: (cents(i.total) - cents(i.paid) - cents(i.creditOffset)) / 100,
      }));
    suppliers.push(
      buildPayableSupplier({
        idno: row.idno,
        name: row.name !== "—" ? row.name : ctx?.name ?? row.idno,
        owed: -row.balance,
        open,
        now: input.now,
        termDays: input.termDays,
        lastPaymentAt: row.lastPaymentOutAt,
      }),
    );
  }

  const names = new Map(input.rows.map((r) => [r.idno, r.name]));
  const links: PendingLinkInput[] = [];
  for (const ctx of input.ctxs.values()) {
    const card = toSupplierCard(ctx, ctx.idno, input.cutover);
    for (const s of card.suggestions) {
      links.push({
        allocationId: s.allocationId,
        paymentId: s.paymentId,
        idno: ctx.idno,
        name: names.get(ctx.idno) ?? ctx.name ?? ctx.idno,
        amount: s.amount,
        confidence: s.confidence,
        reason: s.reason,
        paymentDate: s.paymentDate,
        paymentAmount: s.paymentAmount,
        paymentKind: s.paymentKind,
        paymentDocument: s.paymentDocument,
        invoiceId: s.invoiceId,
        invoiceDocument: s.invoiceDocument,
        invoiceDate: s.invoiceDate,
        invoiceTotal: s.invoiceTotal,
      });
    }
  }
  return { suppliers, overpaid: { total: overpaid / 100, count: overpaidCount }, pending: groupPendingLinks(links) };
}

export async function loadPayables(now: Date = new Date()): Promise<PayablesResponse> {
  const { report, internals } = await computeSettlementsReportFull();
  const [ctxs, termDays] = await Promise.all([loadSupplierContexts(internals), loadSupplierTermDays()]);
  const built = payablesFromContexts({ rows: report.rows, ctxs, cutover: internals.cutover, termDays, now });

  // Newest invoice per supplier refreshes an account cached from an older one.
  const newest = new Map<string, Date | null>();
  for (const s of built.suppliers) {
    const ctx = ctxs.get(s.idno);
    const latest = ctx?.invoices.reduce<Date | null>((m, i) => (i.issueDate && (!m || i.issueDate > m) ? i.issueDate : m), null) ?? null;
    newest.set(s.idno, latest);
  }
  const banks = await loadSupplierBankAccounts(built.suppliers.map((s) => s.idno), newest);
  const suppliers = built.suppliers.map((s) => ({ ...s, bank: banks.get(s.idno) ?? null }));

  return {
    generatedAt: now.toISOString(),
    termDays,
    suppliers,
    summary: summarizePayables(suppliers, built.overpaid),
    pending: built.pending,
    cutoverStart: report.cutover?.startDate ?? null,
  };
}

/** «Сегодня»: suppliers with invoices past the term + pending payment links, from contexts already built. */
export async function todaySupplierBlocks(input: {
  rows: readonly SettlementRow[];
  internals: SettlementsInternals;
  now: Date;
}): Promise<{ termDays: number; due: PayableSupplier[]; pendingCount: number } | null> {
  if (!input.internals.supplierContexts) return null;
  const termDays = await loadSupplierTermDays();
  const built = payablesFromContexts({
    rows: input.rows,
    ctxs: input.internals.supplierContexts,
    cutover: input.internals.cutover,
    termDays,
    now: input.now,
  });
  const due = built.suppliers.filter((s) => s.dueCount > 0).sort((a, b) => cents(b.dueAmount) - cents(a.dueAmount));
  return { termDays, due, pendingCount: built.pending.length };
}

/** Count of suggested supplier links straight from the table (fallback when no contexts). */
export function countSuggestedSupplierLinks(): Promise<number> {
  return prisma.supplierPaymentAllocation.count({ where: { status: "suggested" } });
}
