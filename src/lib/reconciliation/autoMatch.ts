import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { EFACTURA_STATUS, ISSUED_EFACTURA_STATUSES } from "@/lib/efactura/types";
import {
  AUTO_APPLY_THRESHOLD,
  extractInvoiceRefs,
  isSimilarCounterpartyName,
  shouldSkipFifoForPurpose,
  scoreMatch,
  type MatchSignals,
} from "./match";
import { excludeNonDeliveryWhere } from "./fiscalFlags";
import { markOperationalCreditsIgnored } from "./operational";
import { settleActBalancedCredits } from "./actSettle";
import { staysPaid } from "./paidStatus";

type Db = typeof prisma | Prisma.TransactionClient;

const ZERO = new Prisma.Decimal(0);

/**
 * e-Factura statuses that represent a live receivable (money owed to us).
 * Excludes archive (historical), draft, rejected and cancelled.
 */
export const RECEIVABLE_EFACTURA_STATUSES = [
  EFACTURA_STATUS.SIGNED_SUPPLIER,
  EFACTURA_STATUS.ACCEPTED_BUYER,
  EFACTURA_STATUS.SENT_TO_BUYER,
  EFACTURA_STATUS.SIGNED_BUYER,
  EFACTURA_STATUS.TRANSPORTED,
];

/**
 * Issued pool for reconciliation acts: sent / completed / archive are one
 * bucket. Draft, rejected and cancelled are excluded. Used by the client
 * statement so historical debits are not omitted while their payments are
 * counted (which would fake a huge overpayment).
 */
export const STATEMENT_EFACTURA_STATUSES = [...ISSUED_EFACTURA_STATUSES];

function buyerLabel(name: string | null): string {
  return name?.trim() || "—";
}

interface FiscalCandidate {
  id: string;
  seria: string;
  number: string;
  totalAmount: Prisma.Decimal | null;
  remaining: Prisma.Decimal | null;
  buyerIdno: string | null;
  buyerName: string | null;
  clientId: string | null;
  numberMatched: boolean;
}

export interface MatchSuggestion {
  fiscalInvoiceId: string;
  fiscalNumber: string;
  buyerName: string;
  amount: string;
  confidence: number;
  signals: MatchSignals;
  /** Buyer fiscal code, shown when it differs from the payer's. */
  buyerIdno?: string | null;
}

/**
 * Suggestions whose invoice number appears in the payment purpose, ordered as
 * cited in the purpose text (then by confidence).
 */
export function orderCitedSuggestions(
  purpose: string | null | undefined,
  suggestions: MatchSuggestion[],
): MatchSuggestion[] {
  const cited = suggestions.filter((s) => s.signals.numberMatch);
  if (cited.length <= 1) return cited;
  const refs = extractInvoiceRefs(purpose ?? "");
  const order = new Map(refs.fiscalTokens.map((tok, i) => [tok, i]));
  return [...cited].sort((a, b) => {
    const ia = order.get(a.fiscalNumber) ?? 999;
    const ib = order.get(b.fiscalNumber) ?? 999;
    if (ia !== ib) return ia - ib;
    return b.confidence - a.confidence;
  });
}

/** Build match API payload: all cited invoices, or the single top suggestion. */
export function allocationsForConfirm(
  purpose: string | null | undefined,
  suggestions: MatchSuggestion[],
): Array<{ fiscalInvoiceId: string; amount: number }> {
  const cited = orderCitedSuggestions(purpose, suggestions);
  const targets = cited.length > 0 ? cited : suggestions[0] ? [suggestions[0]] : [];
  return targets.map((s) => ({
    fiscalInvoiceId: s.fiscalInvoiceId,
    amount: Number(s.amount),
  }));
}

interface TxForMatch {
  id: string;
  direction: string;
  amount: Prisma.Decimal;
  counterpartyIdno: string | null;
  counterpartyName?: string | null;
  purpose: string | null;
}

/** Sums existing allocations per fiscal invoice id. */
async function allocatedByFiscal(
  db: Db,
  ids: string[],
): Promise<Map<string, Prisma.Decimal>> {
  const map = new Map<string, Prisma.Decimal>();
  if (ids.length === 0) return map;
  const grouped = await db.paymentAllocation.groupBy({
    by: ["fiscalInvoiceId"],
    where: { fiscalInvoiceId: { in: ids } },
    _sum: { amount: true },
  });
  for (const g of grouped) {
    if (g.fiscalInvoiceId) map.set(g.fiscalInvoiceId, g._sum.amount ?? ZERO);
  }
  return map;
}

/**
 * Ranks candidate fiscal invoices for a credit transaction. Returns
 * suggestions sorted by descending confidence.
 */
export async function computeSuggestions(
  db: Db,
  tx: TxForMatch,
): Promise<MatchSuggestion[]> {
  if (tx.direction !== "CREDIT") return [];

  const refs = extractInvoiceRefs(tx.purpose);
  const numberMatchedIds = new Set<string>();

  const where: Prisma.FiscalInvoiceWhereInput[] = [];

  // By fiscal token cited in the purpose (strongest signal).
  if (refs.fiscalTokens.length > 0) {
    where.push({
      OR: refs.fiscalTokens.flatMap((tok) => {
        const m = tok.match(/^([A-Z]+)(\d+)$/);
        if (!m) return [{ number: tok }];
        return [{ number: m[2] }, { AND: [{ seria: m[1] }, { number: m[2] }] }];
      }),
    });
  }

  // By payer fiscal code -> buyer IDNO.
  if (tx.counterpartyIdno) {
    where.push({ buyerIdno: tx.counterpartyIdno });
  }

  // Last resort: an affiliated entity may have settled the invoice under its
  // own fiscal code. Only invoices for the exact amount are considered, and
  // the name still has to look related (checked below).
  where.push({ totalAmount: tx.amount });

  if (where.length === 0) return [];

  // Include Archive (6): payments often arrive after the invoice is archived
  // on the SFS portal, and the purpose still cites the fiscal number.
  const fiscalInvoices = await db.fiscalInvoice.findMany({
    where: {
      eFacturaStatus: { in: STATEMENT_EFACTURA_STATUSES },
      paidAt: null,
      OR: where,
      AND: [excludeNonDeliveryWhere()],
    },
    select: {
      id: true,
      seria: true,
      number: true,
      totalAmount: true,
      buyerIdno: true,
      buyerName: true,
      clientId: true,
    },
  });

  if (fiscalInvoices.length === 0) return [];

  // Which fiscal invoices were cited by a token in the purpose?
  const tokenSet = new Set(refs.fiscalTokens);
  for (const fi of fiscalInvoices) {
    if (
      tokenSet.has(`${fi.seria}${fi.number}`) ||
      tokenSet.has(fi.number) ||
      [...tokenSet].some((t) => t.endsWith(fi.number) && t.startsWith(fi.seria))
    ) {
      numberMatchedIds.add(fi.id);
    }
  }

  const remaining = await allocatedByFiscal(
    db,
    fiscalInvoices.map((f) => f.id),
  );

  // Count open receivables per buyer IDNO (uniqueness signal).
  const openByBuyer = new Map<string, number>();
  const candidates: FiscalCandidate[] = [];
  for (const fi of fiscalInvoices) {
    const rem =
      fi.totalAmount != null
        ? fi.totalAmount.minus(remaining.get(fi.id) ?? ZERO)
        : null;
    if (rem != null && rem.lessThanOrEqualTo(0)) continue;
    if (fi.buyerIdno) {
      openByBuyer.set(fi.buyerIdno, (openByBuyer.get(fi.buyerIdno) ?? 0) + 1);
    }
    candidates.push({
      id: fi.id,
      seria: fi.seria,
      number: fi.number,
      totalAmount: fi.totalAmount,
      remaining: rem,
      buyerIdno: fi.buyerIdno,
      buyerName: fi.buyerName,
      clientId: fi.clientId,
      numberMatched: numberMatchedIds.has(fi.id),
    });
  }

  const suggestions: MatchSuggestion[] = candidates.map((c) => {
    const amountExact =
      c.totalAmount != null &&
      (c.totalAmount.equals(tx.amount) ||
        (c.remaining != null && c.remaining.equals(tx.amount)));
    const idnoMatch =
      !!tx.counterpartyIdno && c.buyerIdno === tx.counterpartyIdno;
    const signals: MatchSignals = {
      numberMatch: c.numberMatched,
      idnoMatch,
      amountExact,
      uniqueOpenForClient:
        !!c.buyerIdno && (openByBuyer.get(c.buyerIdno) ?? 0) === 1,
      crossPayerName:
        !idnoMatch &&
        !c.numberMatched &&
        isSimilarCounterpartyName(tx.counterpartyName, c.buyerName),
    };
    const confidence = scoreMatch(signals);
    const allocate =
      c.remaining != null ? Prisma.Decimal.min(tx.amount, c.remaining) : tx.amount;
    return {
      fiscalInvoiceId: c.id,
      fiscalNumber: `${c.seria}${c.number}`,
      buyerName: buyerLabel(c.buyerName),
      buyerIdno: c.buyerIdno,
      amount: allocate.toFixed(2),
      confidence,
      signals,
    };
  });

  return suggestions
    .filter((s) => s.confidence > 0)
    .sort((a, b) => b.confidence - a.confidence);
}

/**
 * Remaining room on a bank transaction for a new/updated allocation to one
 * fiscal invoice (excludes any existing row for that same pair).
 */
export function remainingAllocatableOnTx(
  txAmount: Prisma.Decimal,
  allocations: Array<{ fiscalInvoiceId: string | null; amount: Prisma.Decimal }>,
  fiscalInvoiceId: string,
): Prisma.Decimal {
  const others = allocations.reduce((sum, a) => {
    if (a.fiscalInvoiceId === fiscalInvoiceId) return sum;
    return sum.plus(a.amount);
  }, ZERO);
  const left = txAmount.minus(others);
  return left.greaterThan(0) ? left : ZERO;
}

/**
 * Applies an allocation against a fiscal invoice, flips it to paid once fully
 * covered, and mirrors the coverage onto the linked Cont spre plata invoice.
 * Never lets the sum of allocations on a bank tx exceed the tx amount.
 */
export async function applyAllocation(
  db: Db,
  params: {
    bankTransactionId: string;
    fiscalInvoiceId: string;
    amount: string;
    matchedBy: "AUTO" | "MANUAL";
    confidence?: number | null;
    matchedById?: string | null;
    note?: string | null;
  },
): Promise<void> {
  const fiscal = await db.fiscalInvoice.findUnique({
    where: { id: params.fiscalInvoiceId },
    select: { id: true, totalAmount: true, paidAt: true, receiptSettledAt: true },
  });
  if (!fiscal) return;

  const tx = await db.bankTransaction.findUnique({
    where: { id: params.bankTransactionId },
    select: {
      amount: true,
      allocations: { select: { fiscalInvoiceId: true, amount: true } },
    },
  });
  if (!tx) return;

  const requested = new Prisma.Decimal(params.amount);
  if (requested.lessThanOrEqualTo(0)) return;
  const room = remainingAllocatableOnTx(
    tx.amount,
    tx.allocations,
    params.fiscalInvoiceId,
  );
  const amount = Prisma.Decimal.min(requested, room);
  if (amount.lessThanOrEqualTo(0)) return;

  await db.paymentAllocation.upsert({
    where: {
      bankTransactionId_fiscalInvoiceId: {
        bankTransactionId: params.bankTransactionId,
        fiscalInvoiceId: params.fiscalInvoiceId,
      },
    },
    create: {
      bankTransactionId: params.bankTransactionId,
      fiscalInvoiceId: params.fiscalInvoiceId,
      invoiceId: null,
      amount,
      matchedBy: params.matchedBy,
      confidence: params.confidence ?? null,
      matchedById: params.matchedById ?? null,
      note: params.note ?? null,
    },
    update: {
      amount,
      matchedBy: params.matchedBy,
      confidence: params.confidence ?? null,
      note: params.note ?? null,
    },
  });

  // Recompute fiscal-invoice coverage.
  const sum = await db.paymentAllocation.aggregate({
    where: { fiscalInvoiceId: params.fiscalInvoiceId },
    _sum: { amount: true },
  });
  const paid = sum._sum.amount ?? ZERO;
  const covered =
    fiscal.totalAmount != null && paid.greaterThanOrEqualTo(fiscal.totalAmount);
  if (covered && !fiscal.paidAt) {
    await db.fiscalInvoice.update({
      where: { id: fiscal.id },
      data: { paidAt: new Date() },
    });
  } else if (!covered && fiscal.paidAt && !staysPaid(fiscal, paid)) {
    // Allocation shrunk / capped — reopen if no longer fully covered (a
    // receipt-settled invoice stays paid whatever the bank side says).
    await db.fiscalInvoice.update({
      where: { id: fiscal.id },
      data: { paidAt: null },
    });
  }

  // Reflect coverage on the transaction.
  const allocatedOnTx = await db.paymentAllocation.aggregate({
    where: { bankTransactionId: params.bankTransactionId },
    _sum: { amount: true },
  });
  const txAllocated = allocatedOnTx._sum.amount ?? ZERO;
  await db.bankTransaction.update({
    where: { id: params.bankTransactionId },
    data: {
      matchStatus: txAllocated.greaterThanOrEqualTo(tx.amount)
        ? "MATCHED"
        : "SUGGESTED",
    },
  });
}

/**
 * Distributes a payment across a buyer's open receivable invoices, oldest
 * first (FIFO). Used for IDNO-only matches where no specific invoice is cited
 * and the amount does not line up with a single invoice. Any surplus is left
 * unallocated on the transaction (it stays SUGGESTED), which is the signal that
 * the client overpaid / an invoice is missing. Returns true if anything was
 * allocated.
 */
/** Confidence for remainder FIFO after a cited/exact match. */
const REMAINDER_FIFO_CONFIDENCE = 50;

async function allocateFifoByBuyer(
  db: Db,
  tx: { id: string; amount: Prisma.Decimal },
  buyerIdno: string,
  confidence: number,
): Promise<boolean> {
  const invoices = await db.fiscalInvoice.findMany({
    where: {
      buyerIdno,
      eFacturaStatus: { in: STATEMENT_EFACTURA_STATUSES },
      paidAt: null,
      AND: [excludeNonDeliveryWhere()],
    },
    select: { id: true, totalAmount: true },
    orderBy: [{ issueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
  });
  if (invoices.length === 0) return false;

  const allocated = await allocatedByFiscal(
    db,
    invoices.map((i) => i.id),
  );

  // Respect amounts already allocated on this tx (e.g. a prior cited match).
  const alreadyOnTx = await db.paymentAllocation.aggregate({
    where: { bankTransactionId: tx.id },
    _sum: { amount: true },
  });
  let left = tx.amount.minus(alreadyOnTx._sum.amount ?? ZERO);
  let appliedAny = false;
  for (const inv of invoices) {
    if (left.lessThanOrEqualTo(0)) break;
    const remaining =
      inv.totalAmount != null
        ? inv.totalAmount.minus(allocated.get(inv.id) ?? ZERO)
        : null;
    if (remaining != null && remaining.lessThanOrEqualTo(0)) continue;
    const allocate =
      remaining != null ? Prisma.Decimal.min(left, remaining) : left;
    if (allocate.lessThanOrEqualTo(0)) continue;
    await applyAllocation(db, {
      bankTransactionId: tx.id,
      fiscalInvoiceId: inv.id,
      amount: allocate.toFixed(2),
      matchedBy: "AUTO",
      confidence,
    });
    left = left.minus(allocate);
    appliedAny = true;
    // Unknown total: we consumed the whole payment against this invoice.
    if (remaining == null) break;
  }
  return appliedAny;
}

/**
 * FIFO-applies only the *unallocated remainder* of a CREDIT onto the buyer's
 * open fiscal invoices. Does not touch existing allocations on the tx.
 */
export async function allocateRemainderFifo(
  db: Db,
  txId: string,
  options?: { confidence?: number },
): Promise<{ allocated: boolean; amount: string }> {
  const tx = await db.bankTransaction.findUnique({
    where: { id: txId },
    select: {
      id: true,
      amount: true,
      direction: true,
      counterpartyIdno: true,
    },
  });
  if (!tx || tx.direction !== "CREDIT" || !tx.counterpartyIdno?.trim()) {
    return { allocated: false, amount: "0.00" };
  }

  const beforeAgg = await db.paymentAllocation.aggregate({
    where: { bankTransactionId: txId },
    _sum: { amount: true },
  });
  const before = beforeAgg._sum.amount ?? ZERO;
  const leftover = tx.amount.minus(before);
  if (leftover.lessThanOrEqualTo(new Prisma.Decimal("0.005"))) {
    return { allocated: false, amount: "0.00" };
  }

  const did = await allocateFifoByBuyer(
    db,
    { id: tx.id, amount: tx.amount },
    tx.counterpartyIdno.trim(),
    options?.confidence ?? REMAINDER_FIFO_CONFIDENCE,
  );
  if (!did) return { allocated: false, amount: "0.00" };

  const afterAgg = await db.paymentAllocation.aggregate({
    where: { bankTransactionId: txId },
    _sum: { amount: true },
  });
  const added = (afterAgg._sum.amount ?? ZERO).minus(before);
  return {
    allocated: added.greaterThan(0),
    amount: added.toFixed(2),
  };
}

/** Buyer IDNOs that still have at least one unpaid receivable fiscal invoice. */
export async function loadOpenReceivableIdnos(
  idnos: string[],
): Promise<Set<string>> {
  const cleaned = [...new Set(idnos.map((i) => i.trim()).filter(Boolean))];
  if (cleaned.length === 0) return new Set();
  const rows = await prisma.fiscalInvoice.findMany({
    where: {
      buyerIdno: { in: cleaned },
      paidAt: null,
      eFacturaStatus: { in: STATEMENT_EFACTURA_STATUSES },
      AND: [excludeNonDeliveryWhere()],
    },
    distinct: ["buyerIdno"],
    select: { buyerIdno: true },
  });
  return new Set(
    rows
      .map((r) => r.buyerIdno)
      .filter((v): v is string => !!v?.trim()),
  );
}

/** UI badge for leftover on a partially allocated payment. */
export function leftoverBadgeKind(
  unallocated: number,
  hasOpenReceivables: boolean,
): "none" | "remainder" | "overpaid" {
  if (!(unallocated > 0.005)) return "none";
  return hasOpenReceivables ? "remainder" : "overpaid";
}

export interface AutoMatchResult {
  scanned: number;
  applied: number;
  suggested: number;
  /** CREDITS closed because the buyer's act balance is ~0. */
  actSettled: number;
  /** SUGGESTED leftovers FIFO'd onto other open invoices of the same buyer. */
  remaindersApplied: number;
}

/**
 * Allocates a payment across several cited invoices, respecting each
 * suggestion amount and the remaining balance on the bank transaction.
 */
async function allocateAcrossCited(
  db: Db,
  tx: { id: string; amount: Prisma.Decimal },
  cited: MatchSuggestion[],
  matchedBy: "AUTO" | "MANUAL",
): Promise<boolean> {
  const alreadyOnTx = await db.paymentAllocation.aggregate({
    where: { bankTransactionId: tx.id },
    _sum: { amount: true },
  });
  let left = tx.amount.minus(alreadyOnTx._sum.amount ?? ZERO);
  let appliedAny = false;
  for (const s of cited) {
    if (left.lessThanOrEqualTo(0)) break;
    const want = new Prisma.Decimal(s.amount);
    const allocate = Prisma.Decimal.min(left, want);
    if (allocate.lessThanOrEqualTo(0)) continue;
    await applyAllocation(db, {
      bankTransactionId: tx.id,
      fiscalInvoiceId: s.fiscalInvoiceId,
      amount: allocate.toFixed(2),
      matchedBy,
      confidence: s.confidence,
    });
    left = left.minus(allocate);
    appliedAny = true;
  }
  return appliedAny;
}

/**
 * Runs auto-matching over unmatched credit transactions.
 *
 * Routing per transaction:
 *  - several invoice numbers cited in purpose -> split across all cited open
 *    invoices (no single-winner ambiguity guard);
 *  - one number cited or exact amount -> apply that invoice when confidence
 *    >= AUTO_APPLY_THRESHOLD and top score strictly beats runner-up;
 *  - IDNO only (60 single-open / 40 multi-open) -> FIFO across the buyer's open
 *    invoices, oldest first; surplus stays as a signal. Skipped when purpose
 *    already cites a paper/fiscal document (avoids poisoning later e-Factura);
 *  - otherwise -> left for manual review;
 *  - after cited/exact apply, FIFO any leftover onto other open FFs of the buyer;
 *  - pass over existing SUGGESTED leftovers the same way;
 *  - finally, CREDITS for buyers whose act balance is ~0 -> ACT_SETTLED.
 */
export async function runAutoMatch(options: {
  statementId?: string;
  autoApply?: boolean;
}): Promise<AutoMatchResult> {
  const autoApply = options.autoApply ?? true;
  // Terminal acquiring / other operational CREDITS leave the match queue.
  await markOperationalCreditsIgnored({ statementId: options.statementId });

  const txs = await prisma.bankTransaction.findMany({
    where: {
      direction: "CREDIT",
      // Reconsider not-yet-confirmed transactions; skip MATCHED and IGNORED.
      // Also reconsider SUGGESTED with leftover unallocated (partial multi-invoice).
      matchStatus: { in: ["UNMATCHED", "SUGGESTED"] },
      ...(options.statementId ? { statementId: options.statementId } : {}),
    },
    select: {
      id: true,
      direction: true,
      amount: true,
      counterpartyIdno: true,
      counterpartyName: true,
      purpose: true,
    },
  });

  let applied = 0;
  let suggested = 0;
  let remaindersApplied = 0;

  async function maybeAllocateRemainder(txId: string, idno: string | null) {
    if (!idno?.trim()) return;
    const rem = await prisma.$transaction((dbtx) =>
      allocateRemainderFifo(dbtx, txId),
    );
    if (rem.allocated) remaindersApplied += 1;
  }

  for (const tx of txs) {
    const suggestions = await computeSuggestions(prisma, tx);
    const best = suggestions[0];
    if (!best) continue;
    if (!autoApply) {
      suggested++;
      continue;
    }

    const idno = tx.counterpartyIdno;
    const cited = orderCitedSuggestions(tx.purpose, suggestions).filter(
      (s) => s.confidence >= AUTO_APPLY_THRESHOLD,
    );

    if (cited.length >= 2) {
      const didApply = await prisma.$transaction((dbtx) =>
        allocateAcrossCited(
          dbtx,
          { id: tx.id, amount: tx.amount },
          cited,
          "AUTO",
        ),
      );
      if (didApply) {
        applied++;
        await maybeAllocateRemainder(tx.id, idno);
      } else {
        suggested++;
      }
      continue;
    }

    if (cited.length === 1) {
      const only = cited[0];
      const rival = suggestions.find(
        (s) => s.fiscalInvoiceId !== only.fiscalInvoiceId,
      );
      const unambiguous = !rival || only.confidence > rival.confidence;
      if (unambiguous) {
        await prisma.$transaction((dbtx) =>
          applyAllocation(dbtx, {
            bankTransactionId: tx.id,
            fiscalInvoiceId: only.fiscalInvoiceId,
            amount: only.amount,
            matchedBy: "AUTO",
            confidence: only.confidence,
          }),
        );
        applied++;
        await maybeAllocateRemainder(tx.id, idno);
      } else {
        suggested++;
      }
      continue;
    }

    // Purpose names a document but it did not become a citable open FF —
    // never blind-FIFO the whole payment; still try remainder if something
    // was already allocated earlier (SUGGESTED with leftover).
    if (shouldSkipFifoForPurpose(tx.purpose)) {
      const rem = await prisma.$transaction((dbtx) =>
        allocateRemainderFifo(dbtx, tx.id),
      );
      if (rem.allocated) {
        remaindersApplied += 1;
        applied++;
      } else {
        suggested++;
      }
      continue;
    }

    if (best.signals.amountExact) {
      const second = suggestions[1];
      const unambiguous = !second || best.confidence > second.confidence;
      if (best.confidence >= AUTO_APPLY_THRESHOLD && unambiguous) {
        await prisma.$transaction((dbtx) =>
          applyAllocation(dbtx, {
            bankTransactionId: tx.id,
            fiscalInvoiceId: best.fiscalInvoiceId,
            amount: best.amount,
            matchedBy: "AUTO",
            confidence: best.confidence,
          }),
        );
        applied++;
        await maybeAllocateRemainder(tx.id, idno);
      } else {
        suggested++;
      }
    } else if (best.signals.idnoMatch && idno) {
      const didApply = await prisma.$transaction((dbtx) =>
        allocateFifoByBuyer(dbtx, { id: tx.id, amount: tx.amount }, idno, best.confidence),
      );
      if (didApply) applied++;
      else suggested++;
    } else {
      suggested++;
    }
  }

  // Second pass: any SUGGESTED leftover with open FFs (including rows that
  // only had a cited partial from a previous run).
  if (autoApply) {
    const leftovers = await prisma.bankTransaction.findMany({
      where: {
        direction: "CREDIT",
        matchStatus: "SUGGESTED",
        counterpartyIdno: { not: null },
        ...(options.statementId ? { statementId: options.statementId } : {}),
      },
      select: {
        id: true,
        amount: true,
        counterpartyIdno: true,
        allocations: { select: { amount: true } },
      },
    });
    for (const tx of leftovers) {
      const allocated = tx.allocations.reduce(
        (s, a) => s.plus(a.amount),
        ZERO,
      );
      if (tx.amount.minus(allocated).lessThanOrEqualTo(new Prisma.Decimal("0.005"))) {
        continue;
      }
      const rem = await prisma.$transaction((dbtx) =>
        allocateRemainderFifo(dbtx, tx.id),
      );
      if (rem.allocated) remaindersApplied += 1;
    }
  }

  const actSettled = await settleActBalancedCredits({
    statementId: options.statementId,
  });

  return {
    scanned: txs.length,
    applied,
    suggested,
    actSettled,
    remaindersApplied,
  };
}
