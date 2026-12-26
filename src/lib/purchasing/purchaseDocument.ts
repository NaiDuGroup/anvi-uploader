/**
 * The number of a purchase invoice as people see it (lists, supplier card, act of
 * reconciliation, payment-order purpose). Pure: safe for client components.
 *
 * An e-Factura invoice is `seria + number` («EBP000774444»). A paper invoice keeps
 * a unique internal `seria / number` pair, which can differ from what is on paper:
 * - a free-text number («12/45») is stored under the seria {@link FREE_PAPER_SERIA};
 * - a repeat of the same number (another supplier, or «Всё равно сохранить» for the
 *   same supplier) gets an internal tail «#2», «#3»… after the number.
 * Neither the «BF» seria nor the tail is ever shown: the number reads as typed.
 */

/** Seria of a paper invoice whose number is not «3 letters + 7 digits» (free text). */
export const FREE_PAPER_SERIA = "BF";

/**
 * Starts the internal tail that keeps `seria + number` unique. A typed number never
 * contains it (`parsePaperInvoiceNumber` keeps only letters, digits, «/», «-», «.»).
 */
export const INTERNAL_NUMBER_TAIL = "#";

/** «0546002#2» → «0546002»; e-Factura numbers come back unchanged. */
export function visibleNumber(number: string): string {
  const at = number.indexOf(INTERNAL_NUMBER_TAIL);
  return at < 0 ? number : number.slice(0, at);
}

/** Invoice number as people see it: «AAX0546002», «12/45», «EBP000774444». */
export function purchaseDocument(seria: string, number: string): string {
  const n = visibleNumber(number);
  return seria === FREE_PAPER_SERIA ? n : `${seria}${n}`;
}

/** `purchaseDocument` of a row with `seria` and `number`. */
export const purchaseDocumentOf = (r: { seria: string; number: string }): string => purchaseDocument(r.seria, r.number);

/** Same with a space after the seria, as the purchase lists show it: «EBP 000774444», «12/45». */
export function purchaseDocumentSpaced(seria: string, number: string): string {
  const n = visibleNumber(number);
  return seria === FREE_PAPER_SERIA ? n : `${seria} ${n}`;
}
