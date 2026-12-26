/**
 * «Создать платёжки в maib» (bookkeeping stage 4): statuses of a payment order
 * and the plan of orders from a selection of supplier invoices. Pure — the
 * server feeds it its own data (payables, bank accounts, active orders); what
 * the browser sends is only: which invoices, and per supplier the purpose
 * text, payment type, date and amount mode. Amounts, IBANs, BICs and names are
 * never taken from the browser.
 */
import { resolveBic, isValidMdIban, compactIban, type BicSource } from "@/lib/maibApi/iban";
import {
  beneficiaryName,
  checkTransferText,
  disallowedChars,
  invoicePurpose,
  PURPOSE_MAX,
  type TransferTextProblem,
} from "@/lib/maibApi/transferText";
import { isPrepaidSupplier, type PayableSupplier, type PayableOrderRef } from "./payables";

// ── Statuses ────────────────────────────────────────────────────────────────

export const ORDER_STATUSES = [
  /** Saved, not posted to the bank yet. */
  "draft",
  /** The POST is under way (or the process died during it). */
  "sending",
  /** The bank answered 200 with an INSTRUCTION_ID (received; it validates afterwards). */
  "sent",
  /** Timeout / 5xx / unreadable answer: it may exist in maib business — check there. Never re-sent. */
  "send_unknown",
  /** The bank refused it (400 …) — it was not created. */
  "failed_validation",
  /** RequiresAction / RequiresConfirmation: waits for the owner's signature in maib business. */
  "waiting_signature",
  /** Signed: Processing / ComplianceOnHold. */
  "processing",
  "succeeded",
  "rejected",
  "failed",
  "canceled",
  "expired",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Its invoices cannot go into another order while an order is in one of these. */
export const ACTIVE_ORDER_STATUSES: readonly OrderStatus[] = [
  "draft",
  "sending",
  "sent",
  "send_unknown",
  "waiting_signature",
  "processing",
  "succeeded",
];

export const FINAL_ORDER_STATUSES: readonly OrderStatus[] = [
  "succeeded",
  "rejected",
  "failed",
  "canceled",
  "expired",
  "failed_validation",
];

/** Have an INSTRUCTION_ID and may still change at the bank. */
export const TRACKED_ORDER_STATUSES: readonly OrderStatus[] = ["sent", "waiting_signature", "processing"];

/** «Ждут подписи в maib» on «Сегодня» / «К оплате». */
export const WAITING_ORDER_STATUSES: readonly OrderStatus[] = ["sent", "waiting_signature"];

export const isOrderStatus = (v: unknown): v is OrderStatus =>
  typeof v === "string" && (ORDER_STATUSES as readonly string[]).includes(v);
export const isFinalOrderStatus = (s: string): boolean => (FINAL_ORDER_STATUSES as readonly string[]).includes(s);
export const isActiveOrderStatus = (s: string): boolean => (ACTIVE_ORDER_STATUSES as readonly string[]).includes(s);

/** INSTRUCTION_STATUS → our status (null = not a status we know: keep the order as it is). */
export function orderStatusFromBank(status: string): OrderStatus | null {
  switch (status.trim().toLowerCase()) {
    case "initiated":
    case "validated":
      return "sent";
    case "requiresaction":
    case "requiresconfirmation":
      return "waiting_signature";
    case "processing":
    case "complianceonhold":
      return "processing";
    case "succeeded":
      return "succeeded";
    case "rejected":
      return "rejected";
    case "failed":
      return "failed";
    case "canceled":
    case "cancelled":
      return "canceled";
    case "expired":
      return "expired";
    default:
      return null;
  }
}

/** A state query 404 right after creation means «not registered yet»; later it means the bank dropped it. */
export const NOT_FOUND_GRACE_MS = 5 * 60_000;
/** A «draft» / «sending» order older than this was left by a request that died. */
export const STALE_SEND_MS = 5 * 60_000;
/** Automatic state refresh looks at orders this young. */
export const REFRESH_WINDOW_DAYS = 35;

export function effectiveStatus(o: { status: string; createdAt: Date; sentAt: Date | null }, now: Date): string {
  if (o.status === "sending" && now.getTime() - (o.sentAt ?? o.createdAt).getTime() > STALE_SEND_MS) return "send_unknown";
  return o.status;
}

/**
 * «Отметить отменённой» (local only, no bank call): orders that do not exist
 * at the bank or whose fate is unknown. An order the bank has (sent, waiting
 * for a signature …) is cancelled in maib business — the state query brings
 * «Canceled» here.
 */
export function canCancelLocally(o: { status: string; createdAt: Date; sentAt: Date | null }, now: Date): boolean {
  const s = effectiveStatus(o, now);
  if (s === "send_unknown") return true;
  if (s === "draft") return now.getTime() - o.createdAt.getTime() > STALE_SEND_MS;
  return false;
}

// ── Document numbers ────────────────────────────────────────────────────────

/** `2026-12-25` → `261225`. */
export function documentNumberPrefix(dayIso: string): string {
  return dayIso.slice(2, 4) + dayIso.slice(5, 7) + dayIso.slice(8, 10);
}

/** DOCUMENT_NUMBER: YYMMDD + 3-digit counter of the day (9 digits ≤ 12). */
export function documentNumberFor(dayIso: string, seq: number): string {
  if (!Number.isInteger(seq) || seq < 1 || seq > 999) throw new Error(`Bad document counter: ${seq}`);
  return `${documentNumberPrefix(dayIso)}${String(seq).padStart(3, "0")}`;
}

/** Next counter after the numbers already used with this day's prefix. */
export function nextDocumentSeq(used: readonly string[], dayIso: string): number {
  const prefix = documentNumberPrefix(dayIso);
  let max = 0;
  for (const n of used) {
    if (n.length === prefix.length + 3 && n.startsWith(prefix)) max = Math.max(max, Number(n.slice(prefix.length)) || 0);
  }
  return max + 1;
}

// ── Plan ────────────────────────────────────────────────────────────────────

const cents = (n: number): number => Math.round(n * 100);

export type AmountMode = "invoices" | "balance";
export type PaymentTypeChoice = "NORMAL" | "URGENT";

/** What the browser may choose per supplier. */
export interface PaymentRowChoice {
  idno: string;
  purpose?: string | null;
  paymentType?: string | null;
  paymentDate?: string | null;
  amountMode?: string | null;
}

export type PaymentWarningCode =
  | "no_iban"
  | "iban_invalid"
  | "bic_unknown"
  | "bic_mismatch"
  | "amount_zero"
  | "in_order"
  | "owed_less"
  /** Supplier not in our debt by the balance (advance / zero): paid by invoice only. */
  | "prepaid"
  /** A selected invoice is closed by our earlier unlinked payment by the balance: paid by invoice only. */
  | "covered"
  /** A selected invoice seems paid already by our payment (suggested link / cited number) and the
   * person did not say «оплатить ещё раз» for it: blocks. */
  | "seems_paid"
  /** Same, but the person chose to pay it again on purpose: a reminder only. */
  | "seems_paid_again"
  | "not_payable"
  | "bad_idno"
  | "name_changed"
  | "past_date";

export interface PaymentWarning {
  code: PaymentWarningCode;
  /** Blocks creating this supplier's order. */
  blocking: boolean;
  documents?: string[];
  owed?: number;
  selected?: number;
  /** «prepaid»: our advance with the supplier by the balance; «covered»: the part of the
   * selected invoices the balance counts as paid by our unlinked payments (MDL, ≥ 0). */
  advance?: number;
}

export interface PaymentPlanInvoice {
  id: string;
  document: string;
  issueDate: string | null;
  /** Unpaid part (MDL). */
  amount: number;
}

export interface PaymentPlanRow {
  idno: string;
  name: string;
  /** As it goes to the bank (transliterated, ≤ 146). */
  beneficiaryName: string;
  iban: string | null;
  bankName: string | null;
  bic: string | null;
  bicSource: BicSource | null;
  invoices: PaymentPlanInvoice[];
  /** Σ unpaid parts of the selected invoices (MDL). */
  invoicesAmount: number;
  /** What the balance says we owe, less amounts already in active orders. */
  available: number;
  /**
   * Supplier from «Неоплаченные фактуры при авансе у поставщика»: the balance is not
   * in our debt, the amount is always «по фактурам» (no «по балансу»).
   */
  prepaid: boolean;
  /**
   * A selected invoice is closed by our advance by the balance (`coveredByAdvance`):
   * the amount is always «по фактурам» (no «по балансу»).
   */
  covered: boolean;
  /** Amount of the order under the chosen mode (MDL). */
  amount: number;
  amountMode: AmountMode;
  purpose: string;
  defaultPurpose: string;
  purposeProblems: TransferTextProblem[];
  badChars: string[];
  paymentType: PaymentTypeChoice;
  paymentDate: string;
  warnings: PaymentWarning[];
  blocked: boolean;
}

export interface PlanInput {
  suppliers: readonly PayableSupplier[];
  /** Selected invoice ids (any supplier). */
  invoiceIds: readonly string[];
  /** invoice id → active order (fresh from the DB). */
  inOrder: ReadonlyMap<string, PayableOrderRef>;
  /** supplier IDNO → Σ amounts of its active, not yet statement-linked orders (MDL). */
  activeBySupplier: ReadonlyMap<string, number>;
  choices?: readonly PaymentRowChoice[];
  /** Chișinău today, YYYY-MM-DD. */
  today: string;
  /** invoice id → VAT rate in % (vat / ex-VAT), null when unknown — for the «TVA 20» tail. */
  vatRates?: ReadonlyMap<string, number | null>;
  /**
   * Invoices «похоже, уже оплачена» the person explicitly chose to pay again. Any other
   * selected invoice with `seemsPaid` blocks its supplier's order («seems_paid»).
   */
  payAgain?: ReadonlySet<string>;
}

/** «TVA 20» / «TVA 8» / «fara TVA» when every invoice has the same rate; else null. */
export function vatTail(rates: ReadonlyArray<number | null | undefined>): string | null {
  if (rates.length === 0) return null;
  const known = rates.map((r) => (typeof r === "number" && Number.isFinite(r) ? Math.round(r) : null));
  if (known.some((r) => r === null)) return null;
  const first = known[0]!;
  if (!known.every((r) => r === first)) return null;
  if (first === 0) return "fara TVA";
  return first === 20 || first === 8 || first === 12 ? `TVA ${first}` : null;
}

export interface PaymentPlan {
  rows: PaymentPlanRow[];
  /** Selected ids that are not (or no longer) payable invoices. */
  unknownInvoiceIds: string[];
  count: number;
  total: number;
  blocked: boolean;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function validDay(s: string | null | undefined): s is string {
  if (!s || !ISO_DAY.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

/**
 * One row per supplier with selected invoices. Every number comes from the
 * server-side `suppliers` (payables) — choices only pick purpose / type / date
 * / mode. Invoices already in an active order block the row.
 */
export function planPaymentOrders(input: PlanInput): PaymentPlan {
  const wanted = new Set(input.invoiceIds);
  const choiceBy = new Map((input.choices ?? []).map((c) => [c.idno, c]));
  const found = new Set<string>();
  const rows: PaymentPlanRow[] = [];

  for (const s of input.suppliers) {
    const picked = s.invoices.filter((i) => wanted.has(i.id));
    if (picked.length === 0) continue;
    picked.forEach((i) => found.add(i.id));
    const choice = choiceBy.get(s.idno);
    const warnings: PaymentWarning[] = [];

    const busy = picked.filter((i) => input.inOrder.has(i.id) || i.order);
    if (busy.length > 0) warnings.push({ code: "in_order", blocking: true, documents: busy.map((i) => i.document) });

    // «Похоже, уже оплачена»: our payment already seems to pay it — paid again only on purpose.
    const seems = picked.filter((i) => i.seemsPaid);
    const notConfirmed = seems.filter((i) => !input.payAgain?.has(i.id));
    const again = seems.filter((i) => input.payAgain?.has(i.id));
    if (notConfirmed.length > 0) {
      warnings.push({ code: "seems_paid", blocking: true, documents: notConfirmed.map((i) => i.document) });
    }
    if (again.length > 0) warnings.push({ code: "seems_paid_again", blocking: false, documents: again.map((i) => i.document) });

    const invoices: PaymentPlanInvoice[] = picked.map((i) => ({
      id: i.id,
      document: i.document,
      issueDate: i.issueDate,
      amount: i.left,
    }));
    const invoicesCents = invoices.reduce((t, i) => t + cents(i.amount), 0);
    const prepaid = isPrepaidSupplier(s);
    const covered = !prepaid && picked.some((i) => i.coveredByAdvance);
    const availableCents = prepaid ? 0 : Math.max(0, cents(s.owed) - cents(input.activeBySupplier.get(s.idno) ?? 0));
    let mode: AmountMode = "invoices";
    let amountCents = invoicesCents;
    if (prepaid) {
      // Not in our debt by the balance (an advance or zero): «по балансу» would be 0, so
      // the order always pays the selected invoices in full — with a warning to check
      // that the advance is closed by another document (e.g. a paper invoice).
      warnings.push({ code: "prepaid", blocking: false, advance: Math.max(cents(s.advance ?? 0), 0) / 100 });
    } else if (covered) {
      // The balance counts part of the selection as paid by our earlier payment without a
      // document (an «advance»): «по балансу» would leave those invoices unpaid, so the
      // order pays every selected invoice in full, with a warning naming that part.
      const toPayCents = picked.reduce((t, i) => t + cents(i.toPay), 0);
      warnings.push({
        code: "covered",
        blocking: false,
        advance: Math.max(invoicesCents - toPayCents, 0) / 100,
        documents: picked.filter((i) => i.coveredByAdvance).map((i) => i.document),
      });
    } else {
      // «К оплате» of the selected invoices — the very number the page shows and sums
      // (`toPay`: what the balance still owes on each), capped by the firm balance less
      // active orders. «по фактурам» pays every selected invoice in full when chosen.
      const toPayCents = picked.reduce((t, i) => t + cents(i.toPay ?? i.left), 0);
      const balanceCents = Math.min(toPayCents, availableCents);
      mode =
        choice?.amountMode === "balance" || choice?.amountMode === "invoices"
          ? choice.amountMode
          : balanceCents < invoicesCents
            ? "balance"
            : "invoices";
      amountCents = mode === "balance" ? balanceCents : invoicesCents;
      if (balanceCents < invoicesCents) {
        warnings.push({ code: "owed_less", blocking: false, owed: balanceCents / 100, selected: invoicesCents / 100 });
      }
    }
    if (amountCents <= 0) warnings.push({ code: "amount_zero", blocking: true });

    const iban = compactIban(s.bank?.iban ?? null);
    if (!iban) warnings.push({ code: "no_iban", blocking: true });
    else if (!isValidMdIban(iban)) warnings.push({ code: "iban_invalid", blocking: true });
    const bic = iban ? resolveBic({ iban, xmlBic: s.bank?.bic ?? null, manualBic: s.bank?.manualBic ?? null }) : null;
    if (iban && !bic?.bic) warnings.push({ code: "bic_unknown", blocking: true });
    if (bic?.xmlMismatch) warnings.push({ code: "bic_mismatch", blocking: false });

    if (!/^\d{13}$/.test(s.idno)) warnings.push({ code: "bad_idno", blocking: !/^\d{1,13}$/.test(s.idno) });
    const name = beneficiaryName(s.name);
    if (!name) warnings.push({ code: "name_changed", blocking: true });
    else if (name !== s.name.replace(/\s+/g, " ").trim()) warnings.push({ code: "name_changed", blocking: false });

    const defaultPurpose = invoicePurpose(invoices, vatTail(invoices.map((i) => input.vatRates?.get(i.id) ?? null)));
    const purpose = typeof choice?.purpose === "string" && choice.purpose.trim() ? choice.purpose.replace(/\s+/g, " ").trim() : defaultPurpose;
    const purposeProblems = checkTransferText(purpose, PURPOSE_MAX);
    const paymentType: PaymentTypeChoice = choice?.paymentType === "URGENT" ? "URGENT" : "NORMAL";
    const askedDate = choice?.paymentDate ?? null;
    const paymentDate = askedDate ? askedDate : input.today;
    if (askedDate && !isPaymentDateOk(askedDate, input.today)) warnings.push({ code: "past_date", blocking: true });

    const blocked = warnings.some((w) => w.blocking) || purposeProblems.length > 0;
    rows.push({
      idno: s.idno,
      name: s.name,
      beneficiaryName: name,
      iban,
      bankName: s.bank?.bankName ?? null,
      bic: bic?.bic ?? null,
      bicSource: bic?.source ?? null,
      invoices,
      invoicesAmount: invoicesCents / 100,
      available: availableCents / 100,
      prepaid,
      covered,
      amount: amountCents / 100,
      amountMode: mode,
      purpose,
      defaultPurpose,
      purposeProblems,
      badChars: disallowedChars(purpose),
      paymentType,
      paymentDate,
      warnings,
      blocked,
    });
  }

  const unknownInvoiceIds = input.invoiceIds.filter((id) => !found.has(id));
  const total = rows.reduce((t, r) => t + cents(r.amount), 0) / 100;
  return {
    rows,
    unknownInvoiceIds,
    count: rows.length,
    total,
    blocked: rows.length === 0 || unknownInvoiceIds.length > 0 || rows.some((r) => r.blocked),
  };
}

/** A payment date the browser sent: valid day, not in the past. */
export function isPaymentDateOk(day: string | null | undefined, today: string): boolean {
  return validDay(day) && day >= today;
}
