/**
 * Server side of «Поставщики → К оплате» and the supplier blocks of «Сегодня».
 * One settlements load + the supplier matching contexts (no per-supplier queries).
 */
import { prisma } from "@/lib/prisma";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";
import { loadOperationalIdnos } from "@/lib/reconciliation/operational";
import { loadSupplierBankAccounts } from "@/lib/purchasing/supplierBankAccounts";
import { isBeforeStart, type Cutover } from "@/lib/settlements/cutover";
import { dayKeyOf } from "@/lib/shop/report/period";
import { computeSettlementsReportFull, type SettlementsInternals } from "@/lib/settlements/load";
import { loadSupplierTermDays } from "@/lib/settlements/paymentTermLoad";
import {
  buildSupplierContexts,
  engineAllocations,
  loadSupplierAllocations,
  toSupplierCard,
  type SupplierContext,
  type SupplierMatchCardResponse,
} from "@/lib/settlements/supplierMatchLoad";
import { suggestSupplierMatches } from "@/lib/settlements/supplierMatch";
import type { SettlementRow } from "@/lib/settlements/types";
import { isMaibApiConfigured } from "@/lib/maibApi/config";
import { sideOf } from "./debtBook";
import { loadActiveOrderInvoices, loadWaitingOrdersSummary } from "./supplierPaymentsRepo";
import {
  attachTransferRequests,
  buildPayableSupplier,
  buildPrepaidSupplier,
  groupPendingLinks,
  summarizePayables,
  type PayableInvoiceInput,
  type PayableOrderRef,
  type PayableSeemsPaid,
  type PayableSupplier,
  type PayableTransferRequest,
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
  /**
   * «Неоплаченные фактуры при авансе у поставщика»: suppliers NOT in our debt by the
   * balance (advance / zero) with invoices not covered by confirmed links. Not in
   * `summary`; payable by invoice only.
   */
  prepaid: PayableSupplier[];
  summary: PayablesSummary;
  /** «Оплаты на подтверждение»: suggested supplier links grouped per payment. */
  pending: PendingPayment[];
  /** «Дата начала учёта» (invoices before it are not listed). */
  cutoverStart: string | null;
  /** Stage 4: «Создать платёжки в maib» available (API keys set); orders waiting for a signature. */
  maibPayments: { configured: boolean; waiting: { count: number; total: number } };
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

/** «Похоже, уже оплачена» only on strong evidence: below this the suggestion is a queue (FIFO) guess (35 / 45). */
export const SEEMS_PAID_MIN_CONFIDENCE = 60;

/**
 * A suggestion whose reason says the purpose cites the invoice: full or truncated number,
 * or the last digits of several invoices (the engine's «cited» texts).
 */
export function isCitedReason(reason: string | null | undefined): boolean {
  return /в назначении|подходит к \d+ фактур/i.test(reason ?? "");
}

interface SeemsCandidate {
  allocationIds: string[];
  paymentId: string;
  paymentDate: string | null;
  paymentAmount: number | null;
  paymentKind: "bank" | "card" | null;
  paymentDocument: string | null;
  amount: number;
  confidence: number;
  reason: string | null;
  cited: boolean;
}

/**
 * «Похоже, уже оплачена» per open invoice — strong evidence only:
 *  - a pending suggestion with confidence ≥ {@link SEEMS_PAID_MIN_CONFIDENCE} (cited /
 *    truncated number, last digits of several invoices, exact amount, sum of invoices);
 *  - an unlinked payment whose purpose cites the invoice number, as the matching engine
 *    would link it (no suggestion stored yet — «Подобрать» has not run since).
 * Queue (FIFO) suggestions never flag. The payment shown: a cited one first, then the
 * highest confidence (a stored suggestion before an equal unstored one), then the earliest.
 */
export function seemsPaidByInvoice(
  ctx: SupplierContext | undefined,
  card: SupplierMatchCardResponse,
  openIds: ReadonlySet<string>,
  cutover: Cutover | null,
): Map<string, PayableSeemsPaid> {
  const out = new Map<string, PayableSeemsPaid>();
  if (!ctx || openIds.size === 0) return out;
  const old = (iso: string | null) => isBeforeStart(cutover, ctx.idno, iso);
  const byInvoice = new Map<string, SeemsCandidate[]>();
  const add = (invoiceId: string, c: SeemsCandidate) => byInvoice.set(invoiceId, [...(byInvoice.get(invoiceId) ?? []), c]);

  for (const inv of card.invoices) {
    if (!openIds.has(inv.id)) continue;
    const strong = inv.links.filter((l) => l.status === "suggested" && !l.staleReason && l.confidence >= SEEMS_PAID_MIN_CONFIDENCE);
    for (const pid of new Set(strong.map((l) => l.paymentId))) {
      const mine = strong.filter((l) => l.paymentId === pid);
      const l = mine.reduce((a, b) => (b.confidence > a.confidence ? b : a));
      add(inv.id, {
        allocationIds: mine.map((x) => x.allocationId),
        paymentId: pid,
        paymentDate: l.paymentDate,
        paymentAmount: l.paymentAmount,
        paymentKind: l.paymentKind,
        paymentDocument: l.paymentDocument,
        amount: mine.reduce((t, x) => t + Math.round(x.amount * 100), 0) / 100,
        confidence: l.confidence,
        reason: l.reason,
        cited: mine.some((x) => isCitedReason(x.reason)),
      });
    }
  }

  // Not stored yet: what the engine would link by the cited invoice number (never by amount only).
  if (ctx.payments.length > 0) {
    const payById = new Map(ctx.payments.map((p) => [p.id, p]));
    const fresh = suggestSupplierMatches({ payments: ctx.payments, invoices: ctx.invoices, allocations: engineAllocations(ctx) });
    for (const sug of fresh) {
      if (sug.signal !== "cited" || sug.confidence < SEEMS_PAID_MIN_CONFIDENCE || !openIds.has(sug.invoiceId)) continue;
      if ((byInvoice.get(sug.invoiceId) ?? []).some((c) => c.paymentId === sug.paymentId)) continue;
      // The pair is already linked / rejected: nothing to show. A weak suggestion stored for it
      // (queue rule) is what «Подтвердить» / «Не эта оплата» act on — the cited purpose is the evidence.
      const pair = ctx.allocations.filter((a) => a.paymentId === sug.paymentId && a.invoiceId === sug.invoiceId && !a.staleReason);
      if (pair.some((a) => a.status !== "suggested")) continue;
      const p = payById.get(sug.paymentId);
      add(sug.invoiceId, {
        allocationIds: pair.map((a) => a.id),
        paymentId: sug.paymentId,
        paymentDate: p ? p.date.toISOString() : null,
        paymentAmount: p?.amount ?? null,
        paymentKind: p?.kind ?? null,
        paymentDocument: p?.document ?? null,
        amount: pair.length > 0 ? pair.reduce((t, a) => t + Math.round(a.amount * 100), 0) / 100 : sug.amount,
        confidence: sug.confidence,
        reason: sug.reason,
        cited: true,
      });
    }
  }

  for (const [invoiceId, list] of byInvoice) {
    const sorted = [...list].sort(
      (a, b) =>
        Number(b.cited) - Number(a.cited) ||
        b.confidence - a.confidence ||
        Number(b.allocationIds.length > 0) - Number(a.allocationIds.length > 0) ||
        (a.paymentDate ?? "").localeCompare(b.paymentDate ?? ""),
    );
    const best = sorted[0]!;
    // Confirm / reject act on the payment shown only; the others stay where they are.
    out.set(invoiceId, {
      allocationIds: best.allocationIds,
      paymentId: best.paymentId,
      paymentDate: best.paymentDate,
      paymentAmount: best.paymentAmount,
      paymentKind: best.paymentKind,
      paymentDocument: best.paymentDocument,
      amount: best.amount,
      confidence: best.confidence,
      reason: best.reason,
      more: sorted.length - 1,
      ...(old(best.paymentDate) ? { beforeStart: true } : {}),
    });
  }
  return out;
}

/**
 * Invoices of a supplier not covered by confirmed links / credit notes. Unpaid
 * invoices from the carry-over window (before «Дата начала учёта») form the
 * opening balance: they are listed too (chip «до учёта»), so the remainder can be
 * paid by invoice instead of «без фактуры в списке» (LAMODA EBD000947300).
 * `carryOver: false` (suppliers with our advance): only invoices from the start
 * date — an old one is already netted in the automatic opening balance.
 * Each one carries `seemsPaid` when our payment already seems to pay it.
 */
function openInvoicesOf(
  ctx: SupplierContext | undefined,
  idno: string,
  cutover: Cutover | null,
  carryOver = true,
): PayableInvoiceInput[] {
  const card = toSupplierCard(ctx, idno, cutover);
  const windowStart = carryOver ? cutover?.windowStart ?? null : null;
  const inWindow = (iso: string | null) => !!windowStart && !!iso && dayKeyOf(new Date(iso)) >= windowStart;
  const open = card.invoices
    .filter((i) => i.status === "unpaid" || i.status === "partial" || (i.status === "before_start" && inWindow(i.issueDate)))
    .map((i) => ({
      id: i.id,
      document: i.document,
      issueDate: i.issueDate ? new Date(i.issueDate) : null,
      total: i.total,
      left: (cents(i.total) - cents(i.paid) - cents(i.creditOffset)) / 100,
      ...(i.status === "before_start" ? { beforeStart: true } : {}),
      // No confirmed link / credit note at all: may be listed as «закрыта авансом».
      ...(i.status === "unpaid" ? { noPayments: true } : {}),
    }))
    .filter((i) => cents(i.left) > 0);
  const seems = seemsPaidByInvoice(ctx, card, new Set(open.map((i) => i.id)), cutover);
  return open.map((i) => {
    const sp = seems.get(i.id);
    return sp ? { ...i, seemsPaid: sp } : i;
  });
}

/**
 * Pure: suppliers we owe with the invoices behind the debt, overpaid totals,
 * pending links — and (`prepaid`) suppliers not in our debt that still have
 * invoices without confirmed payments (paid ahead by another document).
 */
export function payablesFromContexts(input: {
  rows: readonly SettlementRow[];
  ctxs: ReadonlyMap<string, SupplierContext>;
  cutover: Cutover | null;
  termDays: number;
  now: Date;
  /** Stage 4: invoice id → active maib payment order. */
  inOrder?: ReadonlyMap<string, PayableOrderRef>;
}): {
  suppliers: PayableSupplier[];
  prepaid: PayableSupplier[];
  overpaid: { total: number; count: number };
  pending: PendingPayment[];
} {
  const suppliers: PayableSupplier[] = [];
  const prepaid: PayableSupplier[] = [];
  let overpaid = 0;
  let overpaidCount = 0;
  for (const row of input.rows) {
    if (sideOf(row) !== "suppliers") continue;
    const ctx = input.ctxs.get(row.idno);
    const name = row.name !== "—" ? row.name : ctx?.name ?? row.idno;
    if (row.balance >= -ZERO) {
      if (row.balance > ZERO) {
        overpaid += cents(row.balance);
        overpaidCount += 1;
      }
      // Not in our debt, yet invoices without confirmed payments: payable by invoice only.
      const open = openInvoicesOf(ctx, row.idno, input.cutover, false);
      if (open.length > 0) {
        prepaid.push(
          buildPrepaidSupplier({
            idno: row.idno,
            name,
            advance: Math.max(row.balance, 0),
            open,
            now: input.now,
            termDays: input.termDays,
            lastPaymentAt: row.lastPaymentOutAt,
            inOrder: input.inOrder,
          }),
        );
      }
      continue;
    }
    suppliers.push(
      buildPayableSupplier({
        idno: row.idno,
        name,
        owed: -row.balance,
        open: openInvoicesOf(ctx, row.idno, input.cutover),
        now: input.now,
        termDays: input.termDays,
        lastPaymentAt: row.lastPaymentOutAt,
        inOrder: input.inOrder,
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
  // Payments before «Дата начала учёта»: confirming them changes the automatic opening balance.
  const pending = groupPendingLinks(links).map((g) =>
    isBeforeStart(input.cutover, g.idno, g.paymentDate) ? { ...g, beforeStart: true } : g,
  );
  return { suppliers, prepaid, overpaid: { total: overpaid / 100, count: overpaidCount }, pending };
}

export async function loadPayables(now: Date = new Date()): Promise<PayablesResponse> {
  const { report, internals } = await computeSettlementsReportFull();
  const [ctxs, termDays, inOrder, waiting] = await Promise.all([
    loadSupplierContexts(internals),
    loadSupplierTermDays(),
    loadActiveOrderInvoices(),
    loadWaitingOrdersSummary(),
  ]);
  const built = payablesFromContexts({ rows: report.rows, ctxs, cutover: internals.cutover, termDays, now, inOrder });

  // Newest invoice per supplier refreshes an account cached from an older one (paper invoices
  // have no XML, hence no bank account: they never trigger a refresh).
  const newest = new Map<string, Date | null>();
  for (const s of [...built.suppliers, ...built.prepaid]) {
    const ctx = ctxs.get(s.idno);
    const latest = ctx?.invoices.reduce<Date | null>((m, i) => (i.issueDate && i.source !== "paper" && (!m || i.issueDate > m) ? i.issueDate : m), null) ?? null;
    newest.set(s.idno, latest);
  }
  const [banks, transfers] = await Promise.all([
    loadSupplierBankAccounts([...newest.keys()], newest),
    loadTransferRequests([...built.suppliers, ...built.prepaid].flatMap((s) => s.invoices.map((i) => i.id))),
  ]);
  const suppliers = attachTransferRequests(
    built.suppliers.map((s) => ({ ...s, bank: banks.get(s.idno) ?? null })),
    transfers,
  );
  const prepaid = attachTransferRequests(
    built.prepaid.map((s) => ({ ...s, bank: banks.get(s.idno) ?? null })),
    transfers,
  );

  return {
    generatedAt: now.toISOString(),
    termDays,
    suppliers,
    prepaid,
    summary: summarizePayables(suppliers, built.overpaid),
    pending: built.pending,
    cutoverStart: report.cutover?.startDate ?? null,
    maibPayments: { configured: isMaibApiConfigured(), waiting },
  };
}

/** «Попросили перечислить» of these (listed = unpaid) invoices. */
async function loadTransferRequests(ids: readonly string[]): Promise<Map<string, PayableTransferRequest>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.purchaseInvoice.findMany({
    where: { id: { in: [...ids] }, transferRequestedAt: { not: null } },
    select: { id: true, transferRequestedAt: true, transferRequestedByName: true },
  });
  return new Map(rows.map((r) => [r.id, { byName: r.transferRequestedByName, at: r.transferRequestedAt!.toISOString() }]));
}

/** «Сегодня»: suppliers with invoices past the term + pending payment links, from contexts already built. */
export async function todaySupplierBlocks(input: {
  rows: readonly SettlementRow[];
  internals: SettlementsInternals;
  now: Date;
}): Promise<{ termDays: number; due: PayableSupplier[]; pendingCount: number; waitingOrders: { count: number; total: number } } | null> {
  if (!input.internals.supplierContexts) return null;
  const [termDays, inOrder, waitingOrders] = await Promise.all([
    loadSupplierTermDays(),
    loadActiveOrderInvoices(),
    loadWaitingOrdersSummary(),
  ]);
  const built = payablesFromContexts({
    rows: input.rows,
    ctxs: input.internals.supplierContexts,
    cutover: input.internals.cutover,
    termDays,
    now: input.now,
    inOrder,
  });
  // Invoices in an active maib payment order are not «пора платить» (dueCount leaves them out).
  const due = built.suppliers.filter((s) => s.dueCount > 0).sort((a, b) => cents(b.dueAmount) - cents(a.dueAmount));
  // «Сегодня» counts only the current queue (old ones wait on «Поставщики» under «Старые»).
  return { termDays, due, pendingCount: built.pending.filter((g) => !g.beforeStart).length, waitingOrders };
}

/** Count of suggested supplier links straight from the table (fallback when no contexts). */
export function countSuggestedSupplierLinks(): Promise<number> {
  return prisma.supplierPaymentAllocation.count({ where: { status: "suggested" } });
}
