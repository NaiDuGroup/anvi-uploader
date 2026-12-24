/**
 * Re-plan of automatic allocations when a payment names its own invoice.
 *
 * FIFO by IDNO used to spread old surplus payments onto invoices issued long
 * after them. When the payment that really settles such an invoice arrives —
 * its purpose cites the invoice number and the amount equals the invoice
 * total — the invoice already looks covered and the payment stays UNMATCHED.
 *
 * The cited, exact payment wins over lower-confidence AUTO allocations on that
 * invoice: they are released (the released payments go back to FIFO or stay
 * as overpayment). MANUAL allocations — anything a person matched or
 * confirmed — are never touched.
 *
 * Pure: the DB loader / executor live in `autoMatch.ts`.
 */

/** Claim strength: number cited + exact amount + same IDNO. */
export const REPLAN_FULL_CONFIDENCE = 100;
/** Number cited + exact amount, payer IDNO differs or is missing. */
export const REPLAN_NO_IDNO_CONFIDENCE = 95;
/**
 * No number cited, but the payer's IDNO is the buyer's and the amount equals
 * the total of the only invoice of that buyer with this total (around the
 * payment date) — same score as the exact matcher's IDNO + amount.
 */
export const REPLAN_IDNO_EXACT_CONFIDENCE = 82;
/**
 * Allocations at or below this confidence are FIFO / IDNO-only spreads
 * (40 / 50 / 60) — the only ones a re-plan may move without a human.
 */
export const REPLAN_RELEASABLE_MAX_AUTO = 60;

export interface ReplanAllocation {
  id: string;
  bankTransactionId: string;
  fiscalInvoiceId: string | null;
  amountCents: number;
  matchedBy: string;
  confidence: number | null;
  /** The allocation's payment cites this invoice in its own purpose. */
  paymentCitesInvoice?: boolean;
  /** Booking date of the allocation's payment. */
  bookingDate?: Date | null;
  /** Issue date of the allocation's invoice. */
  invoiceIssueDate?: Date | null;
}

/**
 * The allocation spreads a payment onto an invoice issued more than 60 days
 * after it — FIFO no longer does that (see fifoIssueDateLimit).
 */
export function violatesFifoGuard(a: Pick<ReplanAllocation, "bookingDate" | "invoiceIssueDate">): boolean {
  if (!a.bookingDate || !a.invoiceIssueDate) return false;
  return a.invoiceIssueDate.getTime() > fifoIssueDateLimit(a.bookingDate).getTime();
}

export interface ReplanInput {
  claim: {
    txId: string;
    amountCents: number;
    idnoMatch: boolean;
    /**
     * cited: the purpose names the invoice; idno_exact: it does not, but the
     * IDNO matches and this is the buyer's only invoice with that total.
     */
    kind?: "cited" | "idno_exact";
    /** Fiscal tokens cited in the purpose (all of them). */
    citedCount: number;
    /** All allocations of the claiming payment. */
    allocations: readonly ReplanAllocation[];
  };
  invoice: {
    id: string;
    totalCents: number;
  };
  /** Allocations on the invoice from OTHER payments. */
  others: readonly ReplanAllocation[];
}

export interface ReplanRelease {
  allocationId: string;
  bankTransactionId: string;
  fiscalInvoiceId: string | null;
  amountCents: number;
  confidence: number | null;
  /** other_payment: another payment's share of the invoice; own_other_invoice: this payment's FIFO share elsewhere. */
  kind: "other_payment" | "own_other_invoice";
  /** Would not be created by FIFO today (payment > 60 days before the invoice). */
  guardViolation: boolean;
}

export interface ReplanPlan {
  invoiceId: string;
  claimTxId: string;
  confidence: number;
  releases: ReplanRelease[];
  /** Amount the claiming payment ends up with on the invoice (its total). */
  allocateCents: number;
  /** Safe to apply in the automatic run; otherwise a SUGGESTED change. */
  autoApply: boolean;
}

/**
 * Plans the re-plan, or null when none is needed or allowed:
 *  - the payment amount must equal the invoice TOTAL (exact),
 *  - other payments must hold part of the invoice, all of it AUTO with a
 *    lower confidence than the claim (any MANUAL share → null),
 *  - the payment must have room for the whole invoice, freeing its own AUTO
 *    shares on other invoices if needed (never its MANUAL ones).
 *
 * autoApply only for the unambiguous cases (every released share being a
 * FIFO / IDNO-only spread, ≤ 60, whose payment does not cite the invoice):
 *  - cited: number + amount + IDNO (100) and the purpose cites only this invoice;
 *  - idno_exact: every released share is one FIFO would no longer make
 *    (payment more than 60 days before that invoice).
 */
export function planReplan(input: ReplanInput): ReplanPlan | null {
  const { claim, invoice, others } = input;
  const kind = claim.kind ?? "cited";
  if (invoice.totalCents <= 0 || claim.amountCents !== invoice.totalCents) return null;
  if (kind === "idno_exact" && !claim.idnoMatch) return null;
  const heldByOthers = others.filter((a) => a.amountCents > 0);
  if (heldByOthers.length === 0) return null;

  const confidence =
    kind === "idno_exact"
      ? REPLAN_IDNO_EXACT_CONFIDENCE
      : claim.idnoMatch
        ? REPLAN_FULL_CONFIDENCE
        : REPLAN_NO_IDNO_CONFIDENCE;
  for (const a of heldByOthers) {
    if (a.matchedBy !== "AUTO") return null;
    if ((a.confidence ?? 0) >= confidence) return null;
  }

  const releases: ReplanRelease[] = heldByOthers.map((a) => ({
    allocationId: a.id,
    bankTransactionId: a.bankTransactionId,
    fiscalInvoiceId: a.fiscalInvoiceId,
    amountCents: a.amountCents,
    confidence: a.confidence,
    kind: "other_payment",
    guardViolation: violatesFifoGuard(a),
  }));

  const ownOnInvoice = claim.allocations
    .filter((a) => a.fiscalInvoiceId === invoice.id)
    .reduce((s, a) => s + a.amountCents, 0);
  const ownElsewhere = claim.allocations.filter(
    (a) => a.fiscalInvoiceId !== invoice.id && a.amountCents > 0,
  );
  const needed = invoice.totalCents - ownOnInvoice;
  let free =
    claim.amountCents - ownOnInvoice - ownElsewhere.reduce((s, a) => s + a.amountCents, 0);
  if (free < needed) {
    // Free the payment's own spreads elsewhere, weakest first.
    const movable = [...ownElsewhere].sort(
      (a, b) => (a.confidence ?? 0) - (b.confidence ?? 0) || a.amountCents - b.amountCents,
    );
    for (const a of movable) {
      if (free >= needed) break;
      if (a.matchedBy !== "AUTO" || (a.confidence ?? 0) >= confidence) return null;
      releases.push({
        allocationId: a.id,
        bankTransactionId: a.bankTransactionId,
        fiscalInvoiceId: a.fiscalInvoiceId,
        amountCents: a.amountCents,
        confidence: a.confidence,
        kind: "own_other_invoice",
        guardViolation: violatesFifoGuard(a),
      });
      free += a.amountCents;
    }
    if (free < needed) return null;
  }

  const spreadsOnly =
    releases.every((r) => (r.confidence ?? 0) <= REPLAN_RELEASABLE_MAX_AUTO) &&
    !heldByOthers.some((a) => a.paymentCitesInvoice);
  const autoApply =
    spreadsOnly &&
    (kind === "cited"
      ? confidence === REPLAN_FULL_CONFIDENCE && claim.citedCount === 1
      : releases.every((r) => r.guardViolation));

  return {
    invoiceId: invoice.id,
    claimTxId: claim.txId,
    confidence,
    releases,
    allocateCents: invoice.totalCents,
    autoApply,
  };
}

/** FIFO never spreads a payment onto an invoice issued more than this many days after it. */
export const FIFO_MAX_DAYS_BEFORE_INVOICE = 60;

/** Latest invoice issue date FIFO may reach for a payment booked on `bookingDate`. */
export function fifoIssueDateLimit(bookingDate: Date): Date {
  return new Date(bookingDate.getTime() + FIFO_MAX_DAYS_BEFORE_INVOICE * 86_400_000);
}
