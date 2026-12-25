/**
 * Supplier bank account from an e-Factura invoice XML (bookkeeping stage 3,
 * «Скопировать реквизиты» / payment orders in stage 4).
 *
 * Shape (real purchase invoice; the same `<BankAccount>` sits under `<Buyer>`
 * with OUR account, so only the `<Supplier>` element is read):
 *   <Supplier IDNO="1010600007382" Title="I.M. &quot;TEX-PLAST GRUP&quot; S.R.L." ...>
 *     <BankAccount BranchTitle="BC'MAIB'S.A. suc.'Miron Costin'" BranchCode="AGRNMD2X437"
 *                  Account="MD52AG000000022512304786"><IsManual>false</IsManual></BankAccount>
 *     ...
 *   </Supplier>
 *   <Buyer IDNO="1023600000396" ...><BankAccount ... Account="MD82AG..."/></Buyer>
 * Seen variants: `Account="IBAN MD25AG…"` (typed by hand), empty attributes,
 * a self-closing `<Supplier …/>`. Pure.
 */
import { attr } from "./parseInvoiceXml";

export interface ParsedBankAccount {
  /** Normalized Moldovan IBAN (MD + 22 characters, no spaces). */
  iban: string;
  bankName: string | null;
  /** BIC / bank code (`BranchCode`), null when empty. */
  bic: string | null;
}

/** MD + 2 check digits + 20 alphanumerics (24 characters). */
const MD_IBAN = /MD\d{2}[A-Z0-9]{20}/;

/** `" iban md25 ag00 …"` → `MD25AG…`, or null when no Moldovan IBAN is inside. */
export function normalizeMdIban(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const compact = raw.toUpperCase().replace(/[\s\-.]/g, "");
  return compact.match(MD_IBAN)?.[0] ?? null;
}

/** Inner XML of the first `<Supplier>` element ("" when self-closing / missing). */
export function supplierSection(xml: string): string {
  // `<Supplier\b` does not match `<SupplierInfo>` (no word boundary inside a name).
  const m = xml.match(/<Supplier\b[^>]*?(\/>|>([\s\S]*?)<\/Supplier>)/);
  return m?.[2] ?? "";
}

/**
 * First supplier bank account with a valid MD IBAN. `excludeIbans`: accounts
 * never to return (ours, from the company profile) — a safety net for XMLs
 * that put our account in the wrong place.
 */
export function parseSupplierBankAccount(
  xml: string | null | undefined,
  excludeIbans: readonly string[] = [],
): ParsedBankAccount | null {
  if (!xml) return null;
  const section = supplierSection(xml);
  if (!section) return null;
  const exclude = new Set(excludeIbans.map((i) => normalizeMdIban(i)).filter((i): i is string => Boolean(i)));
  for (const tag of section.match(/<BankAccount\b[^>]*>/g) ?? []) {
    const iban = normalizeMdIban(attr(tag, "Account"));
    if (!iban || exclude.has(iban)) continue;
    return { iban, bankName: attr(tag, "BranchTitle"), bic: attr(tag, "BranchCode") };
  }
  return null;
}

/** «Скопировать реквизиты»: plain lines for a payment order. */
export function bankDetailsText(input: {
  name: string;
  idno: string;
  account: ParsedBankAccount | null;
  labels: { recipient: string; idno: string; iban: string; bank: string; bic: string; amount: string; purpose: string; noIban: string };
  amount?: string | null;
  purpose?: string | null;
}): string {
  const L = input.labels;
  const lines = [`${L.recipient}: ${input.name}`, `${L.idno}: ${input.idno}`];
  if (input.account) {
    lines.push(`${L.iban}: ${input.account.iban}`);
    if (input.account.bankName) lines.push(`${L.bank}: ${input.account.bankName}`);
    if (input.account.bic) lines.push(`${L.bic}: ${input.account.bic}`);
  } else {
    lines.push(`${L.iban}: ${L.noIban}`);
  }
  if (input.amount) lines.push(`${L.amount}: ${input.amount}`);
  if (input.purpose) lines.push(`${L.purpose}: ${input.purpose}`);
  return lines.join("\n");
}
