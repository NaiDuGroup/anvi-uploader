/**
 * Settlements report + «Проверить» signals from one bulk load. The summary's
 * «Проверить» counter and the row filter use the undismissed signals, so the
 * list, the counter and the tab badge agree.
 */
import { prisma } from "@/lib/prisma";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";
import { loadOperationalIdnos } from "@/lib/reconciliation/operational";
import { isBeforeStart } from "./cutover";
import { computeChecks, LOW_CONFIDENCE, LOW_CONFIDENCE_MONTHS, type LowConfidenceSale } from "./checks";
import { computeSettlementsReportFull } from "./load";
import { buildSupplierContexts, loadSupplierAllocations } from "./supplierMatchLoad";
import type { CheckSignal, SettlementChecks, SettlementsResponse } from "./types";
import { loadSupplierTermDays } from "./paymentTermLoad";
import { purchaseDocument } from "@/lib/purchasing/purchaseDocument";

const num = (d: unknown): number | null => (d == null ? null : Number(d));

async function buildChecks(
  report: SettlementsResponse,
  internals: Awaited<ReturnType<typeof computeSettlementsReportFull>>["internals"],
): Promise<SettlementChecks> {
  const lowSince = new Date();
  lowSince.setUTCMonth(lowSince.getUTCMonth() - LOW_CONFIDENCE_MONTHS);
  const [allocations, dismissals, lowConf, lineVat, company, operational, supplierTermDays] = await Promise.all([
    loadSupplierAllocations(),
    prisma.settlementCheckDismissal.findMany(),
    prisma.paymentAllocation.findMany({
      // Still an unreviewed auto-match (a review re-links it as MANUAL), recent only.
      where: {
        matchedBy: "AUTO",
        confidence: { lt: LOW_CONFIDENCE },
        fiscalInvoiceId: { not: null },
        bankTransaction: { bookingDate: { gte: lowSince } },
      },
      select: {
        id: true,
        amount: true,
        confidence: true,
        bankTransaction: { select: { bookingDate: true, counterpartyIdno: true, counterpartyName: true } },
        fiscalInvoice: { select: { seria: true, number: true, buyerIdno: true, buyerName: true } },
      },
    }),
    prisma.purchaseInvoiceLine.groupBy({
      by: ["invoiceId"],
      _sum: { vatAmount: true },
      _count: { _all: true, vatAmount: true },
    }),
    getOrCreateCompanyProfile(),
    loadOperationalIdnos(),
    loadSupplierTermDays(),
  ]);

  const ctxs = buildSupplierContexts(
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
  // «Сегодня» reuses the contexts for «К оплате» / «Оплаты на подтверждение» (no second load).
  internals.supplierContexts = ctxs;

  const linesVat = new Map(
    lineVat
      .filter((g) => g._count._all > 0 && g._count.vatAmount === g._count._all)
      .map((g) => [g.invoiceId, Number(g._sum.vatAmount ?? 0)]),
  );

  const lowConfidenceSales: LowConfidenceSale[] = lowConf.flatMap((a) => {
    const idno = a.fiscalInvoice?.buyerIdno ?? a.bankTransaction.counterpartyIdno;
    if (!idno || a.confidence == null) return [];
    return [
      {
        allocationId: a.id,
        idno,
        name: a.fiscalInvoice?.buyerName ?? a.bankTransaction.counterpartyName ?? null,
        amount: Number(a.amount),
        date: a.bankTransaction.bookingDate,
        confidence: a.confidence,
        document: a.fiscalInvoice ? `${a.fiscalInvoice.seria}${a.fiscalInvoice.number}` : "—",
      },
    ];
  });

  const cut = internals.cutover;
  // Card purchases before the start raise no «не привязаны» signal.
  const openCards = internals.cards.filter((c) => !c.idno && !c.ignored && !isBeforeStart(cut, null, c.purchaseDate));
  const signals: CheckSignal[] = computeChecks({
    cutover: cut,
    now: new Date(),
    rows: report.rows,
    suppliers: ctxs,
    matchingRan: allocations.length > 0,
    supplierTermDays,
    cards: {
      unattributedCount: openCards.length,
      unattributedSum: openCards.reduce((t, c) => t + Math.round(c.amount * 100), 0) / 100,
      merchantKeys: openCards.map((c) => c.merchantKey),
    },
    lowConfidenceSales,
    vatSales: internals.salesInvoices.map((i) => ({
      id: i.id,
      document: `${i.seria}${i.number}`,
      idno: i.buyerIdno,
      total: Number(i.totalAmount ?? 0),
      vat: num(i.vatAmount),
      date: i.issueDate,
    })),
    vatPurchases: internals.purchases.map((p) => ({
      id: p.id,
      document: purchaseDocument(p.seria, p.number),
      idno: p.supplierIdno,
      total: Number(p.totalAmount ?? 0),
      vat: num(p.vatAmount),
      totalExVat: num(p.totalExVat),
      linesVat: linesVat.get(p.id) ?? null,
      date: p.issueDate,
    })),
    salesReceipts: internals.salesInvoices
      .filter((i) => i.receiptRef && i.receiptSettledAt)
      .map((i) => ({
        id: i.id,
        document: `${i.seria}${i.number}`,
        idno: i.buyerIdno,
        total: Number(i.totalAmount ?? 0),
        issueDate: i.issueDate,
        receiptRef: i.receiptRef ?? null,
        receiptDate: i.receiptSettledAt ?? null,
      })),
    names: internals.names,
  });

  const byKey = new Map(dismissals.map((d) => [d.signalKey, d]));
  for (const s of signals) {
    const d = byKey.get(s.key);
    s.dismissal = d ? { note: d.note, by: d.dismissedByName, at: d.createdAt.toISOString() } : null;
  }
  return {
    signals,
    activeCount: signals.filter((s) => !s.dismissal).length,
    matchingRan: allocations.length > 0,
  };
}

export async function loadSettlementsWithChecks(): Promise<SettlementsResponse> {
  return (await loadSettlementsWithChecksFull()).report;
}

/** Same, with the raw inputs (the debt book / «Сегодня» reuse the incoming payments). */
export async function loadSettlementsWithChecksFull(): Promise<
  Awaited<ReturnType<typeof computeSettlementsReportFull>>
> {
  const { report, internals } = await computeSettlementsReportFull();
  try {
    const checks = await buildChecks(report, internals);
    report.checks = checks;
    report.summary.checkCount = checks.activeCount;
  } catch (error) {
    console.error("settlements: checks not built:", error);
    report.checks = null;
  }
  return { report, internals };
}
