/**
 * maib operation type («TD» column of the CSV export): "1" = a transfer to or
 * from another party, "6" = a bank fee / card operation, 47 / 51 / 70 = other
 * bank-side operations. Only the CSV carries it; the maib Business API XML has
 * no such field, so API rows were stored with `txTypeCode = null` — and every
 * rule that counts «a transfer = TD 1» (supplier balance, supplier matching,
 * «Поставщики → Переводы») silently dropped them (prod, 24.12.2026: INPRINT
 * 6 822 on 10.12, PRINTERRA 1 158 on 22.12).
 *
 * On prod every CSV row whose counterparty is a firm or a person other than
 * the bank and us has TD 1; the other codes only appear on rows booked to
 * maib's own IDNO, our own IDNO or without an IDNO. So a code-less row with
 * such a counterparty is a transfer; for bank / own / IDNO-less rows the code
 * stays unknown (card purchases, fees and own transfers go their own ways).
 *
 * Pure: no Prisma.
 */
import { MAIB_IDNO, OWN_IDNO } from "@/lib/bookkeeping/bankKinds";

/** maib TD of a transfer to / from another party. */
export const TRANSFER_TX_TYPE = "1";

export interface TxTypeRow {
  txTypeCode?: string | null;
  counterpartyIdno?: string | null;
}

/**
 * The TD a row without one would have had in the CSV: "1" for a transfer with
 * a counterparty other than maib and us, else null (unknown).
 */
export function inferTxTypeCode(row: Pick<TxTypeRow, "counterpartyIdno">, ownIdno?: string | null): string | null {
  const idno = (row.counterpartyIdno ?? "").trim();
  if (!idno) return null;
  const own = (ownIdno ?? "").trim() || OWN_IDNO;
  if (idno === MAIB_IDNO || idno === own || idno === OWN_IDNO) return null;
  return TRANSFER_TX_TYPE;
}

/** The stored TD, or the inferred one when the row has none (API rows). */
export function effectiveTxTypeCode(row: TxTypeRow, ownIdno?: string | null): string | null {
  const code = (row.txTypeCode ?? "").trim();
  return code || inferTxTypeCode(row, ownIdno);
}

/** A transfer to / from another party (TD 1, stored or inferred). */
export function isTransferRow(row: TxTypeRow, ownIdno?: string | null): boolean {
  return effectiveTxTypeCode(row, ownIdno) === TRANSFER_TX_TYPE;
}
