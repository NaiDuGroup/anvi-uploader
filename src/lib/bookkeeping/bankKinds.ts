/**
 * «Итоги» (bookkeeping stage 5): what each bank row is — a client paying an
 * invoice, retail through the bank, a tax, a fee, a loan, our own transfer…
 * Pure and deterministic; the profit and the «Деньги по банку» table group
 * by these kinds.
 *
 * maib purposes are Romanian and the bank wraps long lines, so words come with
 * stray spaces inside («ANVI-STUDIO GRO UP», «Servici i comunale»): every
 * keyword test runs on the purpose with spaces, case and diacritics removed.
 */
import type { CounterpartyCategoryCode } from "@/lib/settlements/types";

export const OWN_IDNO = "1023600000396";
export const TREASURY_IDNO = "1006601000037";
export const MAIB_IDNO = "1002600003778";
export const EVS_IDNO = "1022600043213";

export const BANK_IN_KINDS = [
  "in_client",
  "in_retail_card",
  "in_cod",
  "in_loan",
  "in_own",
  "in_other",
] as const;

export const BANK_OUT_KINDS = [
  "out_supplier",
  "out_tax_vat",
  "out_tax_payroll",
  "out_tax_other",
  "out_customs",
  "out_bank_fee",
  "out_loan_interest",
  "out_loan_repay",
  "out_card",
  "out_salary",
  "out_people",
  "out_no_invoice",
  "out_cash",
  "out_own",
  "out_other",
] as const;

export type BankInKind = (typeof BANK_IN_KINDS)[number];
export type BankOutKind = (typeof BANK_OUT_KINDS)[number];
export type BankKind = BankInKind | BankOutKind;

export const BANK_KINDS: readonly BankKind[] = [...BANK_IN_KINDS, ...BANK_OUT_KINDS];

export function isBankKind(v: unknown): v is BankKind {
  return typeof v === "string" && (BANK_KINDS as readonly string[]).includes(v);
}

/** Moves between our own accounts: shown greyed, never in the net. */
export const OWN_KINDS: ReadonlySet<BankKind> = new Set(["in_own", "out_own"]);

/** Incoming money counted as revenue (÷ 1.2, VAT inside): no e-Factura behind it. */
export const REVENUE_KINDS = ["in_retail_card", "in_cod"] as const satisfies readonly BankInKind[];
export type RevenueKind = (typeof REVENUE_KINDS)[number];

/**
 * Outgoing money counted as a cost: nothing in e-Factura stands behind it.
 * Supplier payments (their invoice is the cost), VAT, loan principal, cash
 * withdrawals and own transfers stay out of the profit.
 */
export const COST_KINDS = [
  "out_tax_payroll",
  "out_tax_other",
  "out_bank_fee",
  "out_loan_interest",
  "out_card",
  "out_salary",
  "out_people",
  "out_no_invoice",
  "out_customs",
] as const satisfies readonly BankOutKind[];
export type CostKind = (typeof COST_KINDS)[number];

const REVENUE_SET: ReadonlySet<string> = new Set(REVENUE_KINDS);
const COST_SET: ReadonlySet<string> = new Set(COST_KINDS);
export const isRevenueKind = (k: BankKind): k is RevenueKind => REVENUE_SET.has(k);
export const isCostKind = (k: BankKind): k is CostKind => COST_SET.has(k);

export const RETAIL_VAT_DIVISOR = 1.2;

export interface BankRowInput {
  id?: string;
  direction: string;
  counterpartyName?: string | null;
  counterpartyIdno?: string | null;
  counterpartyIban?: string | null;
  purpose?: string | null;
  txTypeCode?: string | null;
  matchStatus?: string | null;
}

export interface BankKindContext {
  /** Our IDNO (company profile; defaults to {@link OWN_IDNO}). */
  ownIdno?: string | null;
  /** Our IBANs (company profile + statement accounts), any case / spacing. */
  ownIbans?: Iterable<string>;
  /** Suppliers with purchase invoices (a debit to them is a supplier payment). */
  supplierIdnos?: ReadonlySet<string>;
  /** Manual «Сальдо всех фирм» categories; built-in defaults apply under them. */
  categories?: ReadonlyMap<string, CounterpartyCategoryCode>;
  /** Card debits the settlements attributed to a supplier (paid by card, invoice is the cost). */
  cardToSupplierIds?: ReadonlySet<string>;
}

/** Lower case, no diacritics, no whitespace: «Servici i comunale» → «serviciicomunale». */
export function squash(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, "");
}

const normIban = (s: string | null | undefined): string => (s ?? "").replace(/\s+/g, "").toUpperCase();

/** 13-digit personal code (IDNP) of a private person: starts with 0 or 2 (firms start with 1). */
export function isPersonalCode(idno: string | null | undefined): boolean {
  return /^[02]\d{12}$/.test((idno ?? "").trim());
}

/** 13-digit company code (IDNO, starts with 1). */
export function isCompanyIdno(idno: string | null | undefined): boolean {
  return /^1\d{12}$/.test((idno ?? "").trim());
}

const BUILT_IN: Readonly<Record<string, CounterpartyCategoryCode>> = {
  [TREASURY_IDNO]: "tax",
  [OWN_IDNO]: "own",
  [MAIB_IDNO]: "bank",
  [EVS_IDNO]: "courier",
};

const has = (text: string, ...words: string[]) => words.some((w) => text.includes(w));

const FEE_WORDS = ["retinereacomision", "incasarecomision", "comision", "comisioane"];
const INTEREST_WORDS = ["dobinda", "dobanda", "dobinzi", "dobanzi"];
const LOAN_REPAY_WORDS = ["achitarecredit", "rambursarecredit", "stingerecredit", "achitareacreditului", "rambursareacreditului"];
const CARD_WORDS = ["cumparaturilacomercianti", "cumparaturi", "cumparatura"];
const CASH_WORDS = ["retragerenumerar", "eliberarenumerar", "extragerenumerar", "numerarlaatm", "cashwithdrawal"];
const SALARY_WORDS = ["salariu", "salariul", "salarii", "salarizare"];
const GOODS_WORDS = ["platapentrumarfuri", "platapentrumarfa", "platapentruservicii", "pentrumarfuri", "pentruservicii", "marfuri", "servicii"];

/** Tax paid to the treasury: the text after «//» names it (falls back to the whole purpose). */
export function taxKindOf(purpose: string | null | undefined): Extract<BankOutKind, `out_tax_${string}`> | "out_customs" {
  const raw = purpose ?? "";
  const tail = raw.includes("//") ? raw.slice(raw.indexOf("//") + 2) : raw;
  const t = squash(tail) || squash(raw);
  if (has(t, "import", "vamal", "vama")) return "out_customs";
  if (has(t, "taxapevaloareaadaugata", "tva")) return "out_tax_vat";
  if (
    has(
      t,
      "contributiideasigurarisociale",
      "contributiiasigurarisociale",
      "asigurarisociale",
      "asigurareobligatoriedeasistentamedicala",
      "asistentamedicala",
      "impozitpevenitulretinutdinsalariu",
      "dinsalariu",
    )
  ) {
    return "out_tax_payroll";
  }
  return "out_tax_other";
}

/**
 * The kind of one bank row. Order matters: fees / interest / loans are read
 * from the purpose first (they come from the bank or our own IDNO), then the
 * counterparty decides (own, treasury, bank, courier, people, suppliers).
 */
export function classifyBankRow(tx: BankRowInput, ctx: BankKindContext = {}): BankKind {
  const text = squash(tx.purpose);
  const name = squash(tx.counterpartyName);
  const idno = (tx.counterpartyIdno ?? "").trim();
  const ownIdno = (ctx.ownIdno ?? "").trim() || OWN_IDNO;
  const ibans = new Set([...(ctx.ownIbans ?? [])].map(normIban).filter(Boolean));
  const iban = normIban(tx.counterpartyIban);
  const category: CounterpartyCategoryCode | null =
    (idno && (ctx.categories?.get(idno) ?? BUILT_IN[idno])) || null;
  const own = (idno !== "" && (idno === ownIdno || category === "own")) || (iban !== "" && ibans.has(iban));
  const bank = idno === MAIB_IDNO || category === "bank";
  const tax = idno === TREASURY_IDNO || category === "tax" || has(name, "trezorer", "ministerulfinantelor");
  const internal = (tx.txTypeCode ?? "").trim() === "6";

  if (tx.direction === "CREDIT") {
    if (own) return internal && has(text, "credit", "acordare") ? "in_loan" : "in_own";
    if (bank && has(text, "acordarecredit", "acordareacreditului", "creditacordat", "tragerecredit")) return "in_loan";
    if (tx.matchStatus === "MATCHED" || tx.matchStatus === "ACT_SETTLED" || tx.matchStatus === "HISTORICAL") {
      return "in_client";
    }
    if (bank) return "in_retail_card";
    if (idno === EVS_IDNO || category === "courier") return "in_cod";
    if (tax) return "in_other";
    if (isCompanyIdno(idno) && category !== "staff" && category !== "no_efactura") return "in_client";
    return "in_other";
  }

  // DEBIT
  // Fees, interest and loan repayments are booked against the bank or our own IDNO.
  const bankSide = internal || bank || own || !idno;
  if (bankSide && has(text, ...INTEREST_WORDS)) return "out_loan_interest";
  if (bankSide && has(text, ...FEE_WORDS)) return "out_bank_fee";
  if (bankSide && has(text, ...LOAN_REPAY_WORDS)) return "out_loan_repay";
  if (own) return "out_own";
  if (tax) return taxKindOf(tx.purpose);
  if (has(name, "serviciulvamal") || has(text, "serviciulvamal")) return "out_customs";
  if (has(text, ...CASH_WORDS)) return "out_cash";
  if ((bank || !idno) && has(text, ...CARD_WORDS)) {
    return tx.id && ctx.cardToSupplierIds?.has(tx.id) ? "out_supplier" : "out_card";
  }
  if (has(text, ...SALARY_WORDS)) return "out_salary";
  if (bank) return internal ? "out_bank_fee" : "out_other";
  if (idno === EVS_IDNO || category === "courier") return "out_supplier";
  if (category === "staff" || isPersonalCode(idno)) return "out_people";
  if (category === "no_efactura") return "out_no_invoice";
  if (category === "supplier") return "out_supplier";
  if (isCompanyIdno(idno) && (ctx.supplierIdnos?.has(idno) || has(text, ...GOODS_WORDS))) return "out_supplier";
  if (idno && ctx.supplierIdnos?.has(idno)) return "out_supplier";
  return "out_other";
}

/**
 * Retail money (maib card / P2B, EVS cash on delivery) linked to client invoices
 * for part of its amount: the linked part is a client paying an invoice
 * (`in_client`), only the unlinked rest stays retail — otherwise the linked part
 * counts twice, as a sale by e-Factura and as retail (FAN-FAN: 680 of 770).
 * Fully linked → all `in_client`. Other kinds are returned as they are. Cents.
 */
export function splitLinkedRetail(kind: BankKind, amountCents: number, linkedCents: number): Array<{ kind: BankKind; cents: number }> {
  if (kind !== "in_retail_card" && kind !== "in_cod") return [{ kind, cents: amountCents }];
  const linked = Math.min(Math.max(linkedCents, 0), Math.max(amountCents, 0));
  if (linked <= 0) return [{ kind, cents: amountCents }];
  const rest = amountCents - linked;
  return rest > 0 ? [{ kind: "in_client", cents: linked }, { kind, cents: rest }] : [{ kind: "in_client", cents: amountCents }];
}
