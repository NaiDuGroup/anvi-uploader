import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { EFACTURA_STATUS, ISSUED_EFACTURA_STATUSES } from "@/lib/efactura/types";
import {
  AUTO_APPLY_THRESHOLD,
  extractInvoiceRefs,
  isSimilarCounterpartyName,
  shouldSkipFifoForPurpose,
  scoreMatch,
  splitFiscalToken,
  type MatchSignals,
} from "./match";
import { excludeNonDeliveryWhere } from "./fiscalFlags";
import { markOperationalCreditsIgnored } from "./operational";
import { settleActBalancedCredits } from "./actSettle";
import { reopenUncoveredFiscalInvoices, staysPaid } from "./paidStatus";
import {
  bestCombo,
  companyNamesMatch,
  feeToleranceCents,
  findPaymentCombinations,
  foreignComboVerdict,
  fuzzyReason,
  isMoldovanIdno,
  nameSearchWords,
  toCents,
  unambiguousCombos,
  COMBO_WINDOW_AFTER_DAYS,
  COMBO_WINDOW_BEFORE_DAYS,
  IDNO_COMBO_AUTO_CONFIDENCE,
  IDNO_COMBO_CONFIDENCE,
  type ComboMatch,
  type ComboPayment,
  type FuzzyReason,
} from "./fuzzyMatch";
import { fifoIssueDateLimit, planReplan, type ReplanPlan } from "./replan";
import { writeAudit, type AuditEntry } from "@/lib/settlements/audit";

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
  /** Why a fuzzy / re-plan suggestion was made (Russian label for the queue). */
  reason?: FuzzyReason;
  /**
   * Several payments of one payer that settle this invoice together (or one
   * foreign payment short by a bank fee). Confirming a row allocates that
   * row's payment; the fee is written off when the last one closes the invoice.
   */
  combo?: {
    transactions: Array<{ id: string; amount: string; bookingDate: string }>;
    total: string;
    /** Invoice open amount − sum: the bank fee, "0.00" when exact. */
    shortfall: string;
    /** Exact IDNO combination that is the only reading: applied automatically. */
    autoApply: boolean;
  };
  /** Foreign name match: a shortfall within the fee tolerance may be written off. */
  feeTolerant?: boolean;
  /**
   * The invoice is cited with the exact amount but held by lower-confidence
   * AUTO allocations of other payments; confirming releases them first.
   */
  replan?: {
    autoApply: boolean;
    releases: Array<{
      allocationId: string;
      bankTransactionId: string;
      fiscalInvoiceId: string | null;
      amount: string;
      kind: "other_payment" | "own_other_invoice";
    }>;
  };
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
): Array<{
  fiscalInvoiceId: string;
  amount: number;
  feeTolerant?: boolean;
  releaseAuto?: boolean;
}> {
  // A re-plan is confirmed alone: it frees the invoice, then takes it whole.
  const replan = suggestions.find((s) => s.replan);
  if (replan && suggestions[0] === replan) {
    return [
      { fiscalInvoiceId: replan.fiscalInvoiceId, amount: Number(replan.amount), releaseAuto: true },
    ];
  }
  const cited = orderCitedSuggestions(
    purpose,
    suggestions.filter((s) => !s.replan),
  );
  const targets = cited.length > 0 ? cited : suggestions[0] ? [suggestions[0]] : [];
  return targets.map((s) => ({
    fiscalInvoiceId: s.fiscalInvoiceId,
    amount: Number(s.amount),
    ...(s.feeTolerant ? { feeTolerant: true } : {}),
  }));
}

interface TxForMatch {
  id: string;
  direction: string;
  amount: Prisma.Decimal;
  counterpartyIdno: string | null;
  counterpartyName?: string | null;
  purpose: string | null;
  /** Needed for combinations / re-plan; loaded by id when missing. */
  bookingDate?: Date | null;
}

/**
 * Sums what already covers each fiscal invoice: allocations, bank fees written
 * off on them and a written-off remainder («Списать остаток»), so no payment is
 * ever allocated to the part the studio decided not to collect.
 */
async function allocatedByFiscal(
  db: Db,
  ids: string[],
): Promise<Map<string, Prisma.Decimal>> {
  const map = new Map<string, Prisma.Decimal>();
  if (ids.length === 0) return map;
  const [grouped, writtenOff] = await Promise.all([
    db.paymentAllocation.groupBy({
      by: ["fiscalInvoiceId"],
      where: { fiscalInvoiceId: { in: ids } },
      _sum: { amount: true, feeWriteOff: true },
    }),
    db.fiscalInvoice.findMany({
      where: { id: { in: ids }, writtenOffAmount: { not: null } },
      select: { id: true, writtenOffAmount: true },
    }),
  ]);
  for (const g of grouped) {
    // A written-off bank fee covers the invoice just like money does.
    if (g.fiscalInvoiceId) {
      map.set(
        g.fiscalInvoiceId,
        (g._sum.amount ?? ZERO).plus(g._sum.feeWriteOff ?? ZERO),
      );
    }
  }
  for (const w of writtenOff) {
    map.set(w.id, (map.get(w.id) ?? ZERO).plus(w.writtenOffAmount ?? ZERO));
  }
  return map;
}

/**
 * Ranks candidate fiscal invoices for a credit transaction. Returns
 * suggestions sorted by descending confidence.
 *
 * Exact signals first (number / IDNO / amount). On top of them:
 *  - a re-plan when the purpose cites an invoice with the exact amount but
 *    lower-confidence AUTO allocations already hold it;
 *  - when nothing exact is strong enough: combinations of 2–3 payments of the
 *    same IDNO payer, and name + fee-tolerant matches for foreign payers.
 */
export async function computeSuggestions(
  db: Db,
  tx: TxForMatch,
): Promise<MatchSuggestion[]> {
  if (tx.direction !== "CREDIT") return [];
  const exact = await computeExactSuggestions(db, tx);
  const extra: MatchSuggestion[] = [];
  const replan = await loadReplan(db, tx);
  if (replan) extra.push(replan.suggestion);
  const strong = exact.some(
    (s) =>
      s.confidence >= AUTO_APPLY_THRESHOLD &&
      (s.signals.numberMatch || s.signals.amountExact),
  );
  if (!strong && !replan) extra.push(...(await computeFuzzySuggestions(db, tx)));
  return mergeSuggestions(exact, extra);
}

/**
 * Fuzzy / re-plan suggestions replace an exact one for the same invoice (they
 * carry more context), keeping its signals.
 */
export function mergeSuggestions(
  exact: readonly MatchSuggestion[],
  extra: readonly MatchSuggestion[],
): MatchSuggestion[] {
  const byInvoice = new Map(exact.map((s) => [s.fiscalInvoiceId, s]));
  for (const e of extra) {
    const prev = byInvoice.get(e.fiscalInvoiceId);
    byInvoice.set(
      e.fiscalInvoiceId,
      prev
        ? {
            ...e,
            confidence: Math.max(e.confidence, prev.confidence),
            signals: {
              numberMatch: e.signals.numberMatch || prev.signals.numberMatch,
              idnoMatch: e.signals.idnoMatch || prev.signals.idnoMatch,
              amountExact: e.signals.amountExact || prev.signals.amountExact,
              uniqueOpenForClient:
                e.signals.uniqueOpenForClient || prev.signals.uniqueOpenForClient,
              crossPayerName: prev.signals.crossPayerName,
            },
          }
        : e,
    );
  }
  return [...byInvoice.values()]
    .filter((s) => s.confidence > 0)
    .sort((a, b) => b.confidence - a.confidence);
}

/** The original exact matcher: number cited, IDNO, exact amount. */
async function computeExactSuggestions(
  db: Db,
  tx: TxForMatch,
): Promise<MatchSuggestion[]> {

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
    /**
     * Confirmed fee-tolerant match of a foreign payer: when this allocation
     * leaves the invoice short by no more than the fee tolerance
     * (max(1 %, 150 lei)), the shortfall is written off as a bank fee on this
     * allocation. Ignored for payers with a Moldovan IDNO.
     */
    feeTolerant?: boolean;
  },
): Promise<void> {
  const fiscal = await db.fiscalInvoice.findUnique({
    where: { id: params.fiscalInvoiceId },
    select: { id: true, totalAmount: true, paidAt: true, receiptSettledAt: true, writtenOffAmount: true },
  });
  if (!fiscal) return;
  const writtenOff = fiscal.writtenOffAmount ?? ZERO;

  const tx = await db.bankTransaction.findUnique({
    where: { id: params.bankTransactionId },
    select: {
      amount: true,
      counterpartyIdno: true,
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

  // Bank fee write-off: only a confirmed fee-tolerant match of a foreign
  // payer, and only when this allocation brings the invoice within tolerance.
  const sums = await db.paymentAllocation.aggregate({
    where: { fiscalInvoiceId: params.fiscalInvoiceId },
    _sum: { amount: true },
  });
  const otherFees = await db.paymentAllocation.aggregate({
    where: {
      fiscalInvoiceId: params.fiscalInvoiceId,
      NOT: { bankTransactionId: params.bankTransactionId },
    },
    _sum: { feeWriteOff: true },
  });
  let fee: Prisma.Decimal | null = null;
  if (
    params.feeTolerant &&
    fiscal.totalAmount != null &&
    !isMoldovanIdno(tx.counterpartyIdno)
  ) {
    const short = fiscal.totalAmount
      .minus(sums._sum.amount ?? ZERO)
      .minus(otherFees._sum.feeWriteOff ?? ZERO)
      .minus(writtenOff);
    if (
      short.greaterThan(0) &&
      toCents(short) <= feeToleranceCents(toCents(fiscal.totalAmount))
    ) {
      fee = short;
    }
  }
  await db.paymentAllocation.update({
    where: {
      bankTransactionId_fiscalInvoiceId: {
        bankTransactionId: params.bankTransactionId,
        fiscalInvoiceId: params.fiscalInvoiceId,
      },
    },
    data: { feeWriteOff: fee },
  });

  // Recompute fiscal-invoice coverage (money + written-off bank fees; the
  // written-off remainder is added by staysPaid / the covered check below).
  const paid = (sums._sum.amount ?? ZERO)
    .plus(otherFees._sum.feeWriteOff ?? ZERO)
    .plus(fee ?? ZERO);
  const covered =
    fiscal.totalAmount != null && paid.plus(writtenOff).greaterThanOrEqualTo(fiscal.totalAmount);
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
  tx: { id: string; amount: Prisma.Decimal; bookingDate?: Date | null },
  buyerIdno: string,
  confidence: number,
): Promise<boolean> {
  // An invoice issued more than 60 days after the payment is not what the
  // payment was for: that money stays as overpayment (see replan.ts).
  const issueLimit = tx.bookingDate ? fifoIssueDateLimit(tx.bookingDate) : null;
  const invoices = await db.fiscalInvoice.findMany({
    where: {
      buyerIdno,
      eFacturaStatus: { in: STATEMENT_EFACTURA_STATUSES },
      paidAt: null,
      AND: [
        excludeNonDeliveryWhere(),
        ...(issueLimit
          ? [{ OR: [{ issueDate: null }, { issueDate: { lte: issueLimit } }] }]
          : []),
      ],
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
): Promise<{ allocated: boolean; amount: string; documents?: string[] }> {
  const tx = await db.bankTransaction.findUnique({
    where: { id: txId },
    select: {
      id: true,
      amount: true,
      direction: true,
      counterpartyIdno: true,
      bookingDate: true,
    },
  });
  if (!tx || tx.direction !== "CREDIT" || !tx.counterpartyIdno?.trim()) {
    return { allocated: false, amount: "0.00" };
  }

  const beforeRows = await db.paymentAllocation.findMany({
    where: { bankTransactionId: txId },
    select: { id: true, amount: true },
  });
  const before = beforeRows.reduce((t, r) => t.plus(r.amount), ZERO);
  const leftover = tx.amount.minus(before);
  if (leftover.lessThanOrEqualTo(new Prisma.Decimal("0.005"))) {
    return { allocated: false, amount: "0.00" };
  }

  const did = await allocateFifoByBuyer(
    db,
    { id: tx.id, amount: tx.amount, bookingDate: tx.bookingDate },
    tx.counterpartyIdno.trim(),
    options?.confidence ?? REMAINDER_FIFO_CONFIDENCE,
  );
  if (!did) return { allocated: false, amount: "0.00" };

  const afterRows = await db.paymentAllocation.findMany({
    where: { bankTransactionId: txId },
    select: { id: true, amount: true, fiscalInvoice: { select: { seria: true, number: true } } },
  });
  const added = afterRows.reduce((t, r) => t.plus(r.amount), ZERO).minus(before);
  // Where the remainder went («Остаток 200,00 → EBM000724567»).
  const old = new Set(beforeRows.map((r) => r.id));
  const documents = afterRows
    .filter((r) => !old.has(r.id) && r.fiscalInvoice)
    .map((r) => `${r.fiscalInvoice!.seria}${r.fiscalInvoice!.number}`);
  return {
    allocated: added.greaterThan(0),
    amount: added.toFixed(2),
    documents,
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

/* ------------------------------------------------------------------ */
/* Re-plan: a payment citing its invoice with the exact amount         */
/* ------------------------------------------------------------------ */

const DAY_MS = 86_400_000;

async function ensureBookingDate(db: Db, tx: TxForMatch): Promise<Date | null> {
  if (tx.bookingDate) return tx.bookingDate;
  const row = await db.bankTransaction.findUnique({
    where: { id: tx.id },
    select: { bookingDate: true },
  });
  return row?.bookingDate ?? null;
}

/**
 * Plans a re-plan for a credit (see replan.ts) and the queue suggestion for
 * it, or null. Read-only.
 */
async function loadReplan(
  db: Db,
  tx: TxForMatch,
): Promise<{ plan: ReplanPlan; suggestion: MatchSuggestion } | null> {
  const tokens = extractInvoiceRefs(tx.purpose).fiscalTokens;
  const parts = tokens
    .map((t) => splitFiscalToken(t))
    .filter((p): p is { seria: string; number: string } => p !== null);
  const idno = tx.counterpartyIdno?.trim() || null;

  let kind: "cited" | "idno_exact";
  let where: Prisma.FiscalInvoiceWhereInput;
  if (parts.length > 0) {
    kind = "cited";
    where = { OR: parts.map((p) => ({ seria: p.seria, number: p.number })) };
  } else if (idno && isMoldovanIdno(idno) && !shouldSkipFifoForPurpose(tx.purpose)) {
    // No number cited: the buyer's only invoice with exactly this total,
    // issued from 90 days before the payment to 30 days after it.
    const bookingDate = await ensureBookingDate(db, tx);
    if (!bookingDate) return null;
    kind = "idno_exact";
    where = {
      buyerIdno: idno,
      issueDate: {
        gte: new Date(bookingDate.getTime() - COMBO_WINDOW_AFTER_DAYS * DAY_MS),
        lte: new Date(bookingDate.getTime() + COMBO_WINDOW_BEFORE_DAYS * DAY_MS),
      },
    };
  } else {
    return null;
  }

  const invoices = await db.fiscalInvoice.findMany({
    where: {
      ...where,
      eFacturaStatus: { in: STATEMENT_EFACTURA_STATUSES },
      totalAmount: tx.amount,
      // Settled at the POS: nothing to take back from the bank side.
      receiptSettledAt: null,
      // A written-off remainder closed it on purpose: undo the write-off first.
      writtenOffAmount: null,
      AND: [excludeNonDeliveryWhere()],
    },
    select: {
      id: true,
      seria: true,
      number: true,
      totalAmount: true,
      issueDate: true,
      buyerIdno: true,
      buyerName: true,
      allocations: {
        select: {
          id: true,
          bankTransactionId: true,
          fiscalInvoiceId: true,
          amount: true,
          matchedBy: true,
          confidence: true,
          bankTransaction: { select: { purpose: true, bookingDate: true } },
        },
      },
    },
  });
  if (invoices.length === 0) return null;
  // Two invoices of the buyer with the same total: nothing says which one.
  if (kind === "idno_exact" && invoices.length !== 1) return null;

  const own = await db.paymentAllocation.findMany({
    where: { bankTransactionId: tx.id },
    select: {
      id: true,
      bankTransactionId: true,
      fiscalInvoiceId: true,
      amount: true,
      matchedBy: true,
      confidence: true,
      fiscalInvoice: { select: { issueDate: true } },
    },
  });
  // The payment itself was matched or confirmed by a person: leave it alone.
  if (own.some((a) => a.matchedBy !== "AUTO")) return null;
  const bookingDate = own.length > 0 ? await ensureBookingDate(db, tx) : tx.bookingDate ?? null;

  for (const inv of invoices) {
    if (inv.totalAmount == null) continue;
    const token = `${inv.seria}${inv.number}`;
    const idnoMatch = !!idno && inv.buyerIdno === idno;
    const plan = planReplan({
      claim: {
        txId: tx.id,
        amountCents: toCents(tx.amount),
        idnoMatch,
        kind,
        citedCount: tokens.length,
        allocations: own.map((a) => ({
          id: a.id,
          bankTransactionId: a.bankTransactionId,
          fiscalInvoiceId: a.fiscalInvoiceId,
          amountCents: toCents(a.amount),
          matchedBy: a.matchedBy,
          confidence: a.confidence,
          bookingDate,
          invoiceIssueDate: a.fiscalInvoice?.issueDate ?? null,
        })),
      },
      invoice: { id: inv.id, totalCents: toCents(inv.totalAmount) },
      others: inv.allocations
        .filter((a) => a.bankTransactionId !== tx.id)
        .map((a) => ({
          id: a.id,
          bankTransactionId: a.bankTransactionId,
          fiscalInvoiceId: a.fiscalInvoiceId,
          amountCents: toCents(a.amount),
          matchedBy: a.matchedBy,
          confidence: a.confidence,
          bookingDate: a.bankTransaction.bookingDate,
          invoiceIssueDate: inv.issueDate,
          paymentCitesInvoice: extractInvoiceRefs(a.bankTransaction.purpose).fiscalTokens.includes(token),
        })),
    });
    if (!plan) continue;
    const releasedOthers = plan.releases.filter((r) => r.kind === "other_payment").length;
    return {
      plan,
      suggestion: {
        fiscalInvoiceId: inv.id,
        fiscalNumber: token,
        buyerName: buyerLabel(inv.buyerName),
        buyerIdno: inv.buyerIdno,
        amount: inv.totalAmount.toFixed(2),
        confidence: plan.confidence,
        signals: {
          numberMatch: kind === "cited",
          idnoMatch,
          amountExact: true,
          uniqueOpenForClient: false,
        },
        reason: fuzzyReason(kind === "cited" ? "replan_cited" : "replan_idno_exact", {
          released: releasedOthers,
        }),
        replan: {
          autoApply: plan.autoApply,
          releases: plan.releases.map((r) => ({
            allocationId: r.allocationId,
            bankTransactionId: r.bankTransactionId,
            fiscalInvoiceId: r.fiscalInvoiceId,
            amount: (r.amountCents / 100).toFixed(2),
            kind: r.kind,
          })),
        },
      },
    };
  }
  return null;
}

/** MATCHED / SUGGESTED / UNMATCHED from what is allocated on a credit. */
async function refreshCreditStatus(db: Db, txId: string): Promise<void> {
  const tx = await db.bankTransaction.findUnique({
    where: { id: txId },
    select: { amount: true, matchStatus: true, allocations: { select: { amount: true } } },
  });
  if (!tx) return;
  if (!["MATCHED", "SUGGESTED", "UNMATCHED"].includes(tx.matchStatus)) return;
  const allocated = tx.allocations.reduce((s, a) => s.plus(a.amount), ZERO);
  const status = allocated.greaterThanOrEqualTo(tx.amount)
    ? "MATCHED"
    : allocated.greaterThan(0)
      ? "SUGGESTED"
      : "UNMATCHED";
  if (status !== tx.matchStatus) {
    await db.bankTransaction.update({ where: { id: txId }, data: { matchStatus: status } });
  }
}

export interface ReplanOutcome {
  invoiceId: string;
  document: string;
  released: number;
  audit: AuditEntry[];
}

/**
 * Executes the re-plan for one credit inside `db` (a transaction): releases
 * the AUTO allocations, gives the whole invoice to the citing payment, sends
 * the released payments back to FIFO (60-day guard) or leaves them as
 * overpayment. Returns the journal entries for the caller to write after the
 * transaction (a failed log line must not abort it), or null when there is
 * nothing to do (or, with requireAuto, nothing unambiguous).
 */
export async function applyReplanForTx(
  db: Db,
  txId: string,
  opts: {
    requireAuto: boolean;
    matchedBy: "AUTO" | "MANUAL";
    matchedById?: string | null;
    note?: string | null;
  },
): Promise<ReplanOutcome | null> {
  const tx = await db.bankTransaction.findUnique({
    where: { id: txId },
    select: {
      id: true,
      direction: true,
      amount: true,
      counterpartyIdno: true,
      counterpartyName: true,
      purpose: true,
      bookingDate: true,
      documentNumber: true,
    },
  });
  if (!tx || tx.direction !== "CREDIT") return null;
  const loaded = await loadReplan(db, tx);
  if (!loaded) return null;
  const { plan, suggestion } = loaded;
  if (opts.requireAuto && !plan.autoApply) return null;

  const releases = await db.paymentAllocation.findMany({
    where: { id: { in: plan.releases.map((r) => r.allocationId) }, matchedBy: "AUTO" },
    select: {
      id: true,
      amount: true,
      confidence: true,
      bankTransactionId: true,
      bankTransaction: { select: { documentNumber: true, bookingDate: true, counterpartyIdno: true } },
      fiscalInvoice: { select: { id: true, seria: true, number: true, buyerIdno: true } },
    },
  });
  // Something changed since planning (a person confirmed one): stop.
  if (releases.length !== plan.releases.length) return null;

  await db.paymentAllocation.deleteMany({
    where: { id: { in: releases.map((r) => r.id) }, matchedBy: "AUTO" },
  });
  const touchedInvoices = [
    ...new Set([plan.invoiceId, ...releases.map((r) => r.fiscalInvoice?.id ?? null)]),
  ];
  await reopenUncoveredFiscalInvoices(db, touchedInvoices);

  await applyAllocation(db, {
    bankTransactionId: tx.id,
    fiscalInvoiceId: plan.invoiceId,
    amount: (plan.allocateCents / 100).toFixed(2),
    matchedBy: opts.matchedBy,
    confidence: plan.confidence,
    matchedById: opts.matchedById ?? null,
    note: opts.note ?? null,
  });
  await refreshCreditStatus(db, tx.id);

  const releasedTxIds = [...new Set(releases.map((r) => r.bankTransactionId))].filter(
    (id) => id !== tx.id,
  );
  for (const id of releasedTxIds) {
    await allocateRemainderFifo(db, id);
    await refreshCreditStatus(db, id);
  }

  const action = opts.matchedBy === "AUTO" ? "auto_replan" : "replan";
  const audit: AuditEntry[] = releases.map((r) => ({
    action,
    entityType: "bank_transaction",
    entityId: r.bankTransactionId,
    counterpartyIdno: r.fiscalInvoice?.buyerIdno ?? r.bankTransaction.counterpartyIdno,
    amount: r.amount.negated().toFixed(2),
    details: {
      released: true,
      fiscalInvoiceId: r.fiscalInvoice?.id ?? null,
      document: r.fiscalInvoice ? `${r.fiscalInvoice.seria}${r.fiscalInvoice.number}` : null,
      paymentDocument: r.bankTransaction.documentNumber,
      paymentDate: r.bankTransaction.bookingDate.toISOString().slice(0, 10),
      previousConfidence: r.confidence,
      claimTransactionId: tx.id,
      reason:
        `Снято с ${r.fiscalInvoice ? `${r.fiscalInvoice.seria}${r.fiscalInvoice.number}` : "фактуры"}: ` +
        `её оплатил платёж ${tx.documentNumber?.trim() || "—"} от ${tx.bookingDate.toISOString().slice(0, 10)} ` +
        `с номером фактуры в назначении`,
    },
  }));
  audit.push({
    action,
    entityType: "bank_transaction",
    entityId: tx.id,
    counterpartyIdno: suggestion.buyerIdno ?? tx.counterpartyIdno,
    amount: suggestion.amount,
    details: {
      fiscalInvoiceId: plan.invoiceId,
      document: suggestion.fiscalNumber,
      paymentDocument: tx.documentNumber,
      confidence: plan.confidence,
      releasedAllocations: releases.length,
      releasedPayments: releasedTxIds,
      reason: suggestion.reason?.label ?? null,
    },
  });
  return {
    invoiceId: plan.invoiceId,
    document: suggestion.fiscalNumber,
    released: releases.length,
    audit,
  };
}

/* ------------------------------------------------------------------ */
/* Fuzzy: combinations and foreign payers                              */
/* ------------------------------------------------------------------ */

interface FuzzyInvoice {
  id: string;
  seria: string;
  number: string;
  totalAmount: Prisma.Decimal;
  issueDate: Date | null;
  buyerIdno: string | null;
  buyerName: string | null;
}

const OPEN_INVOICE_SELECT = {
  id: true,
  seria: true,
  number: true,
  totalAmount: true,
  issueDate: true,
  buyerIdno: true,
  buyerName: true,
} as const;

/** Unallocated credits still in the queue. */
const FREE_CREDIT_WHERE: Prisma.BankTransactionWhereInput = {
  direction: "CREDIT",
  matchStatus: { in: ["UNMATCHED", "SUGGESTED"] },
  allocations: { none: {} },
};

/**
 * Combination / foreign-name suggestions for a credit with nothing allocated.
 *
 *  - IDNO payer (13 digits): 2–3 unallocated payments of the same IDNO whose
 *    sum equals an open invoice exactly. autoApply when that combination is
 *    the only reading for each of its payments.
 *  - No IDNO / foreign code: invoices whose buyer name matches the payer
 *    name; 1–3 payments of that payer settling one within the fee tolerance.
 *    Never applied automatically.
 */
export async function computeFuzzySuggestions(
  db: Db,
  tx: TxForMatch,
): Promise<MatchSuggestion[]> {
  if (tx.direction !== "CREDIT") return [];
  const own = await db.paymentAllocation.count({ where: { bankTransactionId: tx.id } });
  if (own > 0) return [];
  const bookingDate = await ensureBookingDate(db, tx);
  if (!bookingDate) return [];
  const idno = tx.counterpartyIdno?.trim() || null;
  const self: ComboPayment = { id: tx.id, amountCents: toCents(tx.amount), bookingDate };

  if (idno && isMoldovanIdno(idno)) {
    return idnoComboSuggestions(db, idno, self);
  }
  return foreignNameSuggestions(db, tx, self);
}

async function openInvoicesWithRemaining(
  db: Db,
  invoices: readonly FuzzyInvoice[],
): Promise<Array<FuzzyInvoice & { remaining: Prisma.Decimal }>> {
  const allocated = await allocatedByFiscal(db, invoices.map((i) => i.id));
  return invoices
    .map((i) => ({ ...i, remaining: i.totalAmount.minus(allocated.get(i.id) ?? ZERO) }))
    .filter((i) => i.remaining.greaterThan(0));
}

function comboSuggestion(
  inv: FuzzyInvoice & { remaining: Prisma.Decimal },
  self: ComboPayment,
  match: ComboMatch,
  payments: ReadonlyMap<string, ComboPayment>,
  extra: {
    confidence: number;
    reason: FuzzyReason;
    idnoMatch: boolean;
    autoApply: boolean;
    feeTolerant: boolean;
  },
): MatchSuggestion {
  const allocate = Math.min(self.amountCents, toCents(inv.remaining));
  return {
    fiscalInvoiceId: inv.id,
    fiscalNumber: `${inv.seria}${inv.number}`,
    buyerName: buyerLabel(inv.buyerName),
    buyerIdno: inv.buyerIdno,
    amount: (allocate / 100).toFixed(2),
    confidence: extra.confidence,
    signals: {
      numberMatch: false,
      idnoMatch: extra.idnoMatch,
      amountExact: match.paymentIds.length === 1 && match.shortfallCents === 0,
      uniqueOpenForClient: false,
    },
    reason: extra.reason,
    combo: {
      transactions: match.paymentIds.map((id) => {
        const p = payments.get(id)!;
        return {
          id,
          amount: (p.amountCents / 100).toFixed(2),
          bookingDate: p.bookingDate.toISOString(),
        };
      }),
      total: (match.sumCents / 100).toFixed(2),
      shortfall: (match.shortfallCents / 100).toFixed(2),
      autoApply: extra.autoApply,
    },
    ...(extra.feeTolerant ? { feeTolerant: true } : {}),
  };
}

async function idnoComboSuggestions(
  db: Db,
  idno: string,
  self: ComboPayment,
): Promise<MatchSuggestion[]> {
  const t = self.bookingDate.getTime();
  // Invoices whose window may hold this payment or a payment combined with it.
  const invoices = await db.fiscalInvoice.findMany({
    where: {
      buyerIdno: idno,
      eFacturaStatus: { in: STATEMENT_EFACTURA_STATUSES },
      paidAt: null,
      receiptSettledAt: null,
      totalAmount: { not: null },
      issueDate: {
        gte: new Date(t - (2 * COMBO_WINDOW_AFTER_DAYS + COMBO_WINDOW_BEFORE_DAYS) * DAY_MS),
        lte: new Date(t + (2 * COMBO_WINDOW_BEFORE_DAYS + COMBO_WINDOW_AFTER_DAYS) * DAY_MS),
      },
      AND: [excludeNonDeliveryWhere()],
    },
    select: OPEN_INVOICE_SELECT,
  });
  const open = await openInvoicesWithRemaining(db, invoices as FuzzyInvoice[]);
  if (open.length === 0) return [];
  const issueTimes = open.flatMap((i) => (i.issueDate ? [i.issueDate.getTime()] : []));
  if (issueTimes.length === 0) return [];

  const rows = await db.bankTransaction.findMany({
    where: {
      ...FREE_CREDIT_WHERE,
      counterpartyIdno: idno,
      bookingDate: {
        gte: new Date(Math.min(...issueTimes) - COMBO_WINDOW_BEFORE_DAYS * DAY_MS),
        lte: new Date(Math.max(...issueTimes) + COMBO_WINDOW_AFTER_DAYS * DAY_MS),
      },
    },
    select: { id: true, amount: true, bookingDate: true, purpose: true },
    take: 200,
  });
  // A payment naming a document is for that document, not for a sum puzzle.
  const payments: ComboPayment[] = rows
    .filter((r) => r.id === self.id || !shouldSkipFifoForPurpose(r.purpose))
    .map((r) => ({ id: r.id, amountCents: toCents(r.amount), bookingDate: r.bookingDate }));
  if (!payments.some((p) => p.id === self.id)) payments.push(self);
  const byId = new Map(payments.map((p) => [p.id, p]));

  const comboInvoices = open.map((i) => ({
    id: i.id,
    targetCents: toCents(i.remaining),
    totalCents: toCents(i.totalAmount),
    issueDate: i.issueDate,
  }));
  // All exact combinations of the payer (for the uniqueness check), 2–3 payments:
  // a single exact payment is the exact matcher's job.
  const all = findPaymentCombinations({ payments, invoices: comboInvoices, mode: "exact", minSize: 2 });
  const mine = all.filter((c) => c.paymentIds.includes(self.id));
  if (mine.length === 0) return [];
  const unique = new Set(unambiguousCombos(all));

  const out: MatchSuggestion[] = [];
  for (const inv of open) {
    const forInv = mine.filter((c) => c.invoiceId === inv.id);
    const best = bestCombo(forInv, (id) => byId.get(id)!.bookingDate.getTime());
    if (!best) continue;
    const autoApply = mine.length === 1 && unique.has(best);
    out.push(
      comboSuggestion(inv, self, best, byId, {
        confidence: autoApply ? IDNO_COMBO_AUTO_CONFIDENCE : IDNO_COMBO_CONFIDENCE,
        reason: fuzzyReason("idno_combo", { payments: best.paymentIds.length }),
        idnoMatch: true,
        autoApply,
        feeTolerant: false,
      }),
    );
  }
  return out;
}

async function foreignNameSuggestions(
  db: Db,
  tx: TxForMatch,
  self: ComboPayment,
): Promise<MatchSuggestion[]> {
  const words = nameSearchWords(tx.counterpartyName);
  if (words.length === 0) return [];
  const t = self.bookingDate.getTime();
  const invoices = await db.fiscalInvoice.findMany({
    where: {
      eFacturaStatus: { in: STATEMENT_EFACTURA_STATUSES },
      paidAt: null,
      receiptSettledAt: null,
      totalAmount: { not: null },
      OR: words.map((w) => ({ buyerName: { contains: w, mode: "insensitive" as const } })),
      // This payment must fall in the invoice window.
      issueDate: {
        gte: new Date(t - COMBO_WINDOW_AFTER_DAYS * DAY_MS),
        lte: new Date(t + COMBO_WINDOW_BEFORE_DAYS * DAY_MS),
      },
      AND: [excludeNonDeliveryWhere()],
    },
    select: OPEN_INVOICE_SELECT,
    take: 100,
  });
  const named = (invoices as FuzzyInvoice[]).filter((i) =>
    companyNamesMatch(tx.counterpartyName, i.buyerName),
  );
  const open = await openInvoicesWithRemaining(db, named);
  if (open.length === 0) return [];
  const issueTimes = open.flatMap((i) => (i.issueDate ? [i.issueDate.getTime()] : []));

  const rows = await db.bankTransaction.findMany({
    where: {
      ...FREE_CREDIT_WHERE,
      OR: words.map((w) => ({ counterpartyName: { contains: w, mode: "insensitive" as const } })),
      bookingDate: {
        gte: new Date(Math.min(...issueTimes) - COMBO_WINDOW_BEFORE_DAYS * DAY_MS),
        lte: new Date(Math.max(...issueTimes) + COMBO_WINDOW_AFTER_DAYS * DAY_MS),
      },
    },
    select: { id: true, amount: true, bookingDate: true, counterpartyIdno: true, counterpartyName: true },
    take: 200,
  });
  const payments: ComboPayment[] = rows
    .filter(
      (r) =>
        r.id === self.id ||
        (!isMoldovanIdno(r.counterpartyIdno) &&
          companyNamesMatch(r.counterpartyName, tx.counterpartyName)),
    )
    .map((r) => ({ id: r.id, amountCents: toCents(r.amount), bookingDate: r.bookingDate }));
  if (!payments.some((p) => p.id === self.id)) payments.push(self);
  const byId = new Map(payments.map((p) => [p.id, p]));

  const matches = findPaymentCombinations({
    payments,
    invoices: open.map((i) => ({
      id: i.id,
      targetCents: toCents(i.remaining),
      totalCents: toCents(i.totalAmount),
      issueDate: i.issueDate,
    })),
    mode: "fee",
    mustInclude: self.id,
    minSize: 1,
  });

  const out: MatchSuggestion[] = [];
  for (const inv of open) {
    const best = bestCombo(
      matches.filter((m) => m.invoiceId === inv.id),
      (id) => byId.get(id)!.bookingDate.getTime(),
    );
    if (!best) continue;
    const verdict = foreignComboVerdict(best);
    out.push(
      comboSuggestion(inv, self, best, byId, {
        confidence: verdict.confidence,
        reason: verdict.reason,
        idnoMatch: false,
        autoApply: false,
        feeTolerant: best.shortfallCents > 0,
      }),
    );
  }
  return out;
}

/**
 * Applies an exact IDNO combination: each payment goes whole to the invoice.
 * Returns the ids of the payments allocated.
 */
async function applyCombo(
  db: Db,
  suggestion: MatchSuggestion,
): Promise<string[]> {
  if (!suggestion.combo) return [];
  // Still as planned? Every payment free, and the sum is what is left open.
  const ids = suggestion.combo.transactions.map((p) => p.id);
  const busy = await db.paymentAllocation.count({ where: { bankTransactionId: { in: ids } } });
  if (busy > 0) return [];
  const inv = await db.fiscalInvoice.findUnique({
    where: { id: suggestion.fiscalInvoiceId },
    select: { totalAmount: true, paidAt: true },
  });
  if (!inv?.totalAmount || inv.paidAt) return [];
  const held = (await allocatedByFiscal(db, [suggestion.fiscalInvoiceId])).get(
    suggestion.fiscalInvoiceId,
  ) ?? ZERO;
  if (!inv.totalAmount.minus(held).equals(new Prisma.Decimal(suggestion.combo.total))) return [];
  const done: string[] = [];
  for (const p of suggestion.combo.transactions) {
    await applyAllocation(db, {
      bankTransactionId: p.id,
      fiscalInvoiceId: suggestion.fiscalInvoiceId,
      amount: p.amount,
      matchedBy: "AUTO",
      confidence: suggestion.confidence,
    });
    done.push(p.id);
  }
  return done;
}

export interface AutoMatchResult {
  scanned: number;
  applied: number;
  suggested: number;
  /** CREDITS closed because the buyer's act balance is ~0. */
  actSettled: number;
  /** SUGGESTED leftovers FIFO'd onto other open invoices of the same buyer. */
  remaindersApplied: number;
  /** Citing payments that took their invoice back from AUTO allocations. */
  replanned: number;
  /** Exact IDNO combinations (2–3 payments → one invoice) applied. */
  combosApplied: number;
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
      bookingDate: true,
    },
    // Oldest first: earlier payments settle earlier invoices.
    orderBy: [{ bookingDate: "asc" }, { createdAt: "asc" }],
  });

  let applied = 0;
  let suggested = 0;
  let remaindersApplied = 0;
  let replanned = 0;
  let combosApplied = 0;
  /** Credits already settled earlier in this run (as part of a combination). */
  const handled = new Set<string>();
  const replanAudit: AuditEntry[] = [];

  async function maybeAllocateRemainder(txId: string, idno: string | null) {
    if (!idno?.trim()) return;
    const rem = await prisma.$transaction((dbtx) =>
      allocateRemainderFifo(dbtx, txId),
    );
    if (rem.allocated) remaindersApplied += 1;
  }

  for (const tx of txs) {
    if (handled.has(tx.id)) continue;
    let suggestions = await computeSuggestions(prisma, tx);
    if (!suggestions[0]) continue;
    if (!autoApply) {
      suggested++;
      continue;
    }

    const idno = tx.counterpartyIdno;

    // Re-plan: the invoice this payment settles exactly is held by AUTO
    // allocations of other payments. Applied only when unambiguous.
    const replan = suggestions.find((s) => s.replan);
    if (replan) {
      const outcome = replan.replan?.autoApply
        ? await prisma.$transaction((dbtx) =>
            applyReplanForTx(dbtx, tx.id, { requireAuto: true, matchedBy: "AUTO" }),
          )
        : null;
      if (outcome) {
        replanned++;
        applied++;
        replanAudit.push(...outcome.audit);
        continue;
      }
      // Not unambiguous: route as before the re-plan existed (the queue keeps
      // showing the re-plan for a human) — except that a payment naming an
      // invoice that is fully held is never FIFO'd away onto other invoices.
      suggestions = await computeExactSuggestions(prisma, tx);
      const citedStillOpen = suggestions.some(
        (s) => s.fiscalInvoiceId === replan.fiscalInvoiceId,
      );
      if (!suggestions[0] || (replan.signals.numberMatch && !citedStillOpen)) {
        suggested++;
        continue;
      }
    }
    const best = suggestions[0];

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

    // Exact IDNO combination that is the only reading for its payments:
    // applied like FIFO would, but onto the invoice the sum points at.
    const combo = suggestions.find((s) => s.combo?.autoApply);
    if (combo && !shouldSkipFifoForPurpose(tx.purpose)) {
      const done = await prisma.$transaction((dbtx) => applyCombo(dbtx, combo));
      if (done.length > 0) {
        for (const id of done) handled.add(id);
        combosApplied++;
        applied++;
      } else {
        suggested++;
      }
      continue;
    }
    // A foreign-payer reading (name, fee) is for a human. An ambiguous IDNO
    // combination falls through to the routing it always had (FIFO); the
    // queue still shows it.
    if (suggestions.some((s) => s.reason?.code.startsWith("foreign_"))) {
      suggested++;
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
        allocateFifoByBuyer(
          dbtx,
          { id: tx.id, amount: tx.amount, bookingDate: tx.bookingDate },
          idno,
          best.confidence,
        ),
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

  if (replanAudit.length > 0) await writeAudit(null, replanAudit);

  const actSettled = await settleActBalancedCredits({
    statementId: options.statementId,
  });

  return {
    scanned: txs.length,
    applied,
    suggested,
    actSettled,
    remaindersApplied,
    replanned,
    combosApplied,
  };
}
