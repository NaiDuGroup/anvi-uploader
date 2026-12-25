/**
 * Fuzzy incoming-payment matching: pure helpers (no DB) for the cases the
 * exact matcher in `match.ts` leaves UNMATCHED.
 *
 *  - Foreign payers: no IDNO (or a foreign code), the name carries their IBAN
 *    and a foreign legal form, the purpose cites THEIR invoice numbers, and the
 *    bank withholds a fee, so the money arrives slightly short.
 *  - Several payments of one payer that together settle one invoice
 *    (advance + final payment).
 *
 * Everything here works in integer cents so sums stay exact.
 */

const DAY_MS = 86_400_000;

/** A Moldovan fiscal code (IDNO / IDNP) is exactly 13 digits. */
export function isMoldovanIdno(idno: string | null | undefined): boolean {
  return /^\d{13}$/.test((idno ?? "").trim());
}

/* ------------------------------------------------------------------ */
/* Names                                                               */
/* ------------------------------------------------------------------ */

/**
 * IBAN-like tokens: 2 letters, 2 check digits, 10–30 alphanumerics
 * ("DE80501900006000353700", "MD24AG000000022512345678").
 */
const IBAN_RE = /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g;

/**
 * Legal forms that identify nobody. Moldovan / Romanian forms are dotted
 * ("S.R.L.", "Î.I.") and are handled as letter runs; these are whole words.
 */
const COMPANY_FORM_WORDS = new Set([
  "SRL",
  "SA",
  "II",
  "IP",
  "SC",
  "GT",
  "FPC",
  "INTREPRINZATOR",
  "INDIVIDUAL",
  "INTREPRINDEREA",
  "SOCIETATEA",
  "COMERCIALA",
  "FIRMA",
  "COMPANIA",
  // Foreign forms.
  "GMBH",
  "MBH",
  "AG",
  "KG",
  "OHG",
  "UG",
  "LLC",
  "LTD",
  "LIMITED",
  "INC",
  "CORP",
  "PLC",
  "BV",
  "NV",
  "OOO",
  "SPZOO",
  "SARL",
  "SAS",
  "SPA",
]);

/** Dotted forms that survive as runs of single letters, longest first. */
const DOTTED_FORMS = ["SPZOO", "GMBH", "SARL", "SRL", "LLC", "LTD", "FPC", "SAS", "SPA", "SA", "SC", "II", "IP", "GT", "AG", "KG", "BV", "NV"];

function stripDottedForms(run: string): string {
  let out = run;
  let changed = true;
  while (changed && out) {
    changed = false;
    for (const form of DOTTED_FORMS) {
      if (out === form) return "";
      if (out.length <= form.length) continue;
      if (out.endsWith(form)) {
        out = out.slice(0, -form.length);
        changed = true;
      } else if (out.startsWith(form)) {
        out = out.slice(form.length);
        changed = true;
      }
    }
  }
  return out;
}

/** Upper-case, no diacritics, IBANs removed. */
function foldName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(IBAN_RE, " ");
}

/**
 * Words of a company name that identify it: IBANs, legal forms, quotes and
 * punctuation removed. Runs of single letters ("S.R.L.", "W P") are glued.
 */
export function companyNameWords(name: string | null | undefined): string[] {
  if (!name) return [];
  const words = foldName(name).split(/[^A-Z0-9]+/).filter(Boolean);
  const parts: string[] = [];
  let run = "";
  const flush = () => {
    if (!run) return;
    const stripped = stripDottedForms(run);
    if (stripped) parts.push(stripped);
    run = "";
  };
  for (const raw of words) {
    // Digits carry no name identity (account numbers, dates, codes).
    const word = raw.replace(/\d+/g, "");
    if (!word) continue;
    if (word.length === 1) {
      run += word;
      continue;
    }
    flush();
    if (!COMPANY_FORM_WORDS.has(word)) parts.push(word);
  }
  flush();
  return parts;
}

/**
 * Company name reduced to comparable letters:
 * "DE80501900006000353700 WP Logistik GmbH" and «WP LOGISTIK gMBH» both give
 * "WPLOGISTIK"; «Î.I. "STRUC ALINA"» gives "STRUCALINA".
 */
export function normalizeCompanyName(name: string | null | undefined): string {
  return companyNameWords(name).join("");
}

/** Shortest name for an exact comparison, and for a prefix one (bank truncation). */
const MIN_EQUAL_NAME = 4;
const MIN_PREFIX_NAME = 6;

/** Same company? Equal normalized names, or one a truncation of the other. */
export function companyNamesMatch(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const na = normalizeCompanyName(a);
  const nb = normalizeCompanyName(b);
  if (na.length < MIN_EQUAL_NAME || nb.length < MIN_EQUAL_NAME) return false;
  if (na === nb) return true;
  const shorter = na.length <= nb.length ? na : nb;
  const longer = shorter === na ? nb : na;
  return shorter.length >= MIN_PREFIX_NAME && longer.startsWith(shorter);
}

/**
 * Words to look a payer up by in SQL (`contains`, case-insensitive): the
 * longest identifying words, at least 4 letters.
 */
export function nameSearchWords(name: string | null | undefined, max = 3): string[] {
  return [...new Set(companyNameWords(name).filter((w) => w.length >= 4))]
    .sort((a, b) => b.length - a.length)
    .slice(0, max);
}

/* ------------------------------------------------------------------ */
/* Amounts                                                             */
/* ------------------------------------------------------------------ */

/** A foreign transfer may arrive short by up to max(1 % of the invoice, 150 lei). */
export const FEE_TOLERANCE_RATE = 0.01;
export const FEE_TOLERANCE_MIN_CENTS = 150_00;
/** Never more than 1 ban over the invoice. */
export const OVERPAY_TOLERANCE_CENTS = 1;

export const toCents = (v: number | string | { toString(): string }): number =>
  Math.round(Number(typeof v === "number" ? v : v.toString()) * 100);

/** Largest shortfall accepted as a bank fee for an invoice of this size. */
export function feeToleranceCents(invoiceCents: number): number {
  return Math.max(Math.round(invoiceCents * FEE_TOLERANCE_RATE), FEE_TOLERANCE_MIN_CENTS);
}

/**
 * Shortfall (cents, ≥ 0) when `sumCents` covers `targetCents` within the fee
 * tolerance, else null. A sum over the target by more than 1 ban never fits.
 */
export function feeShortfallCents(
  sumCents: number,
  targetCents: number,
  toleranceCents: number = feeToleranceCents(targetCents),
): number | null {
  if (targetCents <= 0) return null;
  const diff = targetCents - sumCents;
  if (diff < -OVERPAY_TOLERANCE_CENTS) return null;
  if (diff > toleranceCents) return null;
  return Math.max(diff, 0);
}

/* ------------------------------------------------------------------ */
/* Combinations                                                        */
/* ------------------------------------------------------------------ */

/** Payments considered around an invoice: 30 days before to 90 days after. */
export const COMBO_WINDOW_BEFORE_DAYS = 30;
export const COMBO_WINDOW_AFTER_DAYS = 90;
/** At most this many payments of one payer per invoice (closest to its date). */
export const MAX_COMBO_PAYMENTS = 12;
export const MAX_COMBO_SIZE = 3;

export interface ComboPayment {
  id: string;
  amountCents: number;
  bookingDate: Date;
}

export interface ComboInvoice {
  id: string;
  /** What is still open on the invoice (total − allocations − fees). */
  targetCents: number;
  /** Invoice total: the fee tolerance is a share of the invoice, not of what is left. */
  totalCents?: number;
  issueDate: Date | null;
}

export interface ComboMatch {
  invoiceId: string;
  /** Payment ids, oldest first. */
  paymentIds: string[];
  sumCents: number;
  /** Invoice open amount − sum (0 for exact). */
  shortfallCents: number;
}

export interface ComboSearch {
  payments: readonly ComboPayment[];
  invoices: readonly ComboInvoice[];
  /** exact: sum = open amount; fee: within the bank-fee tolerance. */
  mode: "exact" | "fee";
  /** Only combinations containing this payment. */
  mustInclude?: string;
  minSize?: number;
  maxSize?: number;
  maxPayments?: number;
}

/** Payments inside an invoice's window, capped to the closest by date. */
export function windowPayments(
  payments: readonly ComboPayment[],
  issueDate: Date,
  maxPayments = MAX_COMBO_PAYMENTS,
  mustInclude?: string,
): ComboPayment[] {
  const from = issueDate.getTime() - COMBO_WINDOW_BEFORE_DAYS * DAY_MS;
  const to = issueDate.getTime() + COMBO_WINDOW_AFTER_DAYS * DAY_MS;
  const inside = payments.filter((p) => {
    const t = p.bookingDate.getTime();
    return t >= from && t <= to && p.amountCents > 0;
  });
  if (inside.length <= maxPayments) return inside;
  const dist = (p: ComboPayment) => Math.abs(p.bookingDate.getTime() - issueDate.getTime());
  const sorted = [...inside].sort((a, b) => dist(a) - dist(b) || a.id.localeCompare(b.id));
  const kept = sorted.slice(0, maxPayments);
  if (mustInclude && !kept.some((p) => p.id === mustInclude)) {
    const must = inside.find((p) => p.id === mustInclude);
    if (must) kept[kept.length - 1] = must;
  }
  return kept;
}

/**
 * Every combination of 1–3 payments (bounded) whose sum settles one open
 * invoice. Bounded: ≤ 12 payments per invoice → ≤ 298 subsets per invoice.
 */
export function findPaymentCombinations(search: ComboSearch): ComboMatch[] {
  const minSize = search.minSize ?? 1;
  const maxSize = Math.min(search.maxSize ?? MAX_COMBO_SIZE, MAX_COMBO_SIZE);
  const maxPayments = search.maxPayments ?? MAX_COMBO_PAYMENTS;
  const out: ComboMatch[] = [];

  for (const inv of search.invoices) {
    if (!inv.issueDate || inv.targetCents <= 0) continue;
    const pool = windowPayments(search.payments, inv.issueDate, maxPayments, search.mustInclude);
    if (search.mustInclude && !pool.some((p) => p.id === search.mustInclude)) continue;

    const fits = (sum: number): number | null =>
      search.mode === "exact"
        ? sum === inv.targetCents
          ? 0
          : null
        : feeShortfallCents(sum, inv.targetCents, feeToleranceCents(inv.totalCents ?? inv.targetCents));

    const n = pool.length;
    const pick: number[] = [];
    const walk = (start: number, sum: number) => {
      const size = pick.length;
      if (size >= minSize) {
        const ids = pick.map((i) => pool[i].id);
        if (!search.mustInclude || ids.includes(search.mustInclude)) {
          const shortfall = fits(sum);
          if (shortfall != null) {
            const chosen = pick
              .map((i) => pool[i])
              .sort((a, b) => a.bookingDate.getTime() - b.bookingDate.getTime() || a.id.localeCompare(b.id));
            out.push({
              invoiceId: inv.id,
              paymentIds: chosen.map((p) => p.id),
              sumCents: sum,
              shortfallCents: shortfall,
            });
          }
        }
      }
      if (size === maxSize) return;
      for (let i = start; i < n; i++) {
        // Sums only grow: past the target (+1 ban) nothing further fits.
        const next = sum + pool[i].amountCents;
        if (next > inv.targetCents + OVERPAY_TOLERANCE_CENTS) continue;
        pick.push(i);
        walk(i + 1, next);
        pick.pop();
      }
    };
    walk(0, 0);
  }
  return out;
}

/**
 * For exact IDNO combinations: the combinations that are the only reading
 * for every payment in them (no member appears in another matching
 * combination). Only these may be applied without a human.
 */
export function unambiguousCombos(all: readonly ComboMatch[]): ComboMatch[] {
  const uses = new Map<string, number>();
  for (const c of all) for (const id of c.paymentIds) uses.set(id, (uses.get(id) ?? 0) + 1);
  return all.filter((c) => c.paymentIds.every((id) => uses.get(id) === 1));
}

/* ------------------------------------------------------------------ */
/* Reasons                                                             */
/* ------------------------------------------------------------------ */

export type FuzzyReasonCode =
  | "foreign_name_exact"
  | "foreign_name_fee"
  | "foreign_name_combo"
  | "foreign_name_combo_fee"
  | "idno_combo"
  | "replan_cited"
  | "replan_idno_exact";

export interface FuzzyReasonParams {
  shortfallCents?: number;
  payments?: number;
  released?: number;
}

export interface FuzzyReason {
  code: FuzzyReasonCode;
  /** Russian text for the review queue. */
  label: string;
  /** What the text was built from (ro / en texts: `fuzzyReasonText`). */
  params?: FuzzyReasonParams;
}

/** «57,45», «19 137,55». */
export function formatLei(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${sign}${whole},${String(abs % 100).padStart(2, "0")}`;
}

function paymentsWord(n: number): string {
  return n === 2 ? "Два платежа" : n === 3 ? "Три платежа" : `${n} платежей`;
}

export function fuzzyReason(
  code: FuzzyReasonCode,
  opts: { shortfallCents?: number; payments?: number; released?: number } = {},
): FuzzyReason {
  const fee = opts.shortfallCents ?? 0;
  const n = opts.payments ?? 1;
  const feeText = `сумма меньше на ${formatLei(fee)} (комиссия банка)`;
  let label: string;
  switch (code) {
    case "foreign_name_exact":
      label = "Иностранный плательщик: совпало название и сумма";
      break;
    case "foreign_name_fee":
      label = `Иностранный плательщик: совпало название, ${feeText}`;
      break;
    case "foreign_name_combo":
      label = `Иностранный плательщик: совпало название. ${paymentsWord(n)} вместе дают сумму фактуры`;
      break;
    case "foreign_name_combo_fee":
      label = `Иностранный плательщик: совпало название. ${paymentsWord(n)} вместе дают сумму фактуры, ${feeText}`;
      break;
    case "idno_combo":
      label = `${paymentsWord(n)} вместе дают сумму фактуры`;
      break;
    case "replan_cited": {
      const k = opts.released ?? 0;
      label =
        `Фактура указана в назначении и сумма совпадает, но её уже закрыли автоматически ` +
        `другими платежами (${k}) — они будут сняты с этой фактуры`;
      break;
    }
    case "replan_idno_exact": {
      const k = opts.released ?? 0;
      label =
        `Тот же IDNO и сумма равна единственной такой фактуре клиента, но её уже закрыли ` +
        `автоматически другими платежами (${k}) — они будут сняты с этой фактуры`;
      break;
    }
  }
  return { code, label, params: { ...opts } };
}

/** The reason in the interface language (ru = `label`). Old rows without params fall back to ru. */
export function fuzzyReasonText(reason: FuzzyReason, locale: "ru" | "ro" | "en"): string {
  if (locale === "ru" || !reason.params) return reason.label;
  const fee = reason.params.shortfallCents ?? 0;
  const n = reason.params.payments ?? 1;
  const k = reason.params.released ?? 0;
  if (locale === "ro") {
    const feeText = `suma e mai mică cu ${formatLei(fee)} (comision bancar)`;
    const pays = `${n} plăți împreună dau suma facturii`;
    switch (reason.code) {
      case "foreign_name_exact":
        return "Plătitor străin: coincid numele și suma";
      case "foreign_name_fee":
        return `Plătitor străin: coincide numele, ${feeText}`;
      case "foreign_name_combo":
        return `Plătitor străin: coincide numele. ${pays}`;
      case "foreign_name_combo_fee":
        return `Plătitor străin: coincide numele. ${pays}, ${feeText}`;
      case "idno_combo":
        return pays;
      case "replan_cited":
        return `Factura e indicată în destinație și suma coincide, dar a fost deja închisă automat cu alte plăți (${k}) — acestea vor fi scoase de pe factură`;
      case "replan_idno_exact":
        return `Același IDNO și suma egală cu singura astfel de factură a clientului, dar a fost deja închisă automat cu alte plăți (${k}) — acestea vor fi scoase de pe factură`;
    }
  }
  const feeText = `${formatLei(fee)} less (bank fee)`;
  const pays = `${n} payments together make the invoice total`;
  switch (reason.code) {
    case "foreign_name_exact":
      return "Foreign payer: name and amount match";
    case "foreign_name_fee":
      return `Foreign payer: name matches, ${feeText}`;
    case "foreign_name_combo":
      return `Foreign payer: name matches. ${pays}`;
    case "foreign_name_combo_fee":
      return `Foreign payer: name matches. ${pays}, ${feeText}`;
    case "idno_combo":
      return pays;
    case "replan_cited":
      return `The invoice is cited in the purpose and the amount matches, but it was already closed automatically by other payments (${k}) — they will be taken off this invoice`;
    case "replan_idno_exact":
      return `Same IDNO and the amount equals the client's only such invoice, but it was already closed automatically by other payments (${k}) — they will be taken off this invoice`;
  }
  return reason.label;
}

/* ------------------------------------------------------------------ */
/* Confidence                                                          */
/* ------------------------------------------------------------------ */

/**
 * All below AUTO_APPLY_THRESHOLD (60): a human confirms. The only exception
 * is an exact IDNO combination that is the single reading for all of its
 * payments (IDNO_COMBO_AUTO_CONFIDENCE).
 */
export const FOREIGN_NAME_EXACT_CONFIDENCE = 55;
export const FOREIGN_NAME_FEE_CONFIDENCE = 50;
export const FOREIGN_NAME_COMBO_CONFIDENCE = 45;
export const IDNO_COMBO_CONFIDENCE = 58;
export const IDNO_COMBO_AUTO_CONFIDENCE = 65;

/** Reason + confidence for a foreign (name-matched) combination. */
export function foreignComboVerdict(match: ComboMatch): {
  reason: FuzzyReason;
  confidence: number;
} {
  const n = match.paymentIds.length;
  const fee = match.shortfallCents;
  if (n === 1) {
    return fee > 0
      ? { reason: fuzzyReason("foreign_name_fee", { shortfallCents: fee }), confidence: FOREIGN_NAME_FEE_CONFIDENCE }
      : { reason: fuzzyReason("foreign_name_exact"), confidence: FOREIGN_NAME_EXACT_CONFIDENCE };
  }
  return fee > 0
    ? {
        reason: fuzzyReason("foreign_name_combo_fee", { shortfallCents: fee, payments: n }),
        confidence: FOREIGN_NAME_COMBO_CONFIDENCE,
      }
    : {
        reason: fuzzyReason("foreign_name_combo", { payments: n }),
        confidence: FOREIGN_NAME_COMBO_CONFIDENCE,
      };
}

/** Best of several combinations for one invoice: least fee, fewest payments, tightest dates. */
export function bestCombo(
  matches: readonly ComboMatch[],
  dateOf: (paymentId: string) => number,
): ComboMatch | null {
  if (matches.length === 0) return null;
  const spread = (m: ComboMatch) => {
    const ts = m.paymentIds.map(dateOf);
    return Math.max(...ts) - Math.min(...ts);
  };
  return [...matches].sort(
    (a, b) =>
      a.shortfallCents - b.shortfallCents ||
      a.paymentIds.length - b.paymentIds.length ||
      spread(a) - spread(b),
  )[0];
}
