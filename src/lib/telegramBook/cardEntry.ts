/**
 * Which «Верно» needs the card-debit picker (pure; shared by `confirm.ts`, `cardLink.ts`, the page).
 */
import type { TgData, TgKind } from "./types";

/** A paper invoice paid by the firm card: «📄 Накладная» «Картой фирмы» / «🛒 Купил» without the invoice in the program. */
export function isPaperCardEntry(kind: TgKind | string | null, d: TgData): boolean {
  return (kind === "paper_invoice" && d.payment === "card") || (kind === "purchase_paid" && d.noInvoice === true && d.paySource === "firm_card");
}

/** «Карта фирмы» of an existing invoice (not a paper one entered by «Верно»). */
export function isInvoiceCardEntry(kind: TgKind | string | null, d: TgData): boolean {
  return kind === "purchase_paid" && !d.noInvoice && d.paySource === "firm_card" && !!d.purchaseInvoiceId;
}

/** The day the card paid a paper invoice: the purchase day, else the invoice day. */
export function paperCardDay(d: TgData): string | undefined {
  return d.paidDay ?? d.issueDate;
}

/** Data for {@link loadCardCandidates} / {@link linkCardDebits} once the paper invoice exists. */
export function paperCardData(d: TgData, invoiceId: string): TgData {
  return { purchaseInvoiceId: invoiceId, paySource: "firm_card", paidDay: paperCardDay(d) };
}
