/**
 * Sales invoices the buyer has not signed in e-Factura (status 7 «Отправлено»).
 *
 * They stay in the balance (nothing here changes it) but are shown apart from
 * the current debt: «не подписана клиентом». One of them «похоже на дубль» when
 * the same buyer has another fiscal invoice of the same total within ±45 days
 * that is signed (3 / 6 / 8 / 10) or cancelled by us (5): most likely the
 * invoice was issued twice and this copy should be cancelled in e-Factura.
 * Pure.
 */
import { EFACTURA_STATUS } from "@/lib/efactura/types";

export const UNSIGNED_EFACTURA_STATUS: number = EFACTURA_STATUS.SENT_TO_BUYER;

/** Statuses of the «twin» that make a status-7 invoice a likely duplicate. */
export const DUPLICATE_TWIN_STATUSES: readonly number[] = [
  EFACTURA_STATUS.SIGNED_BUYER,
  EFACTURA_STATUS.ACCEPTED_BUYER,
  EFACTURA_STATUS.ARCHIVED,
  EFACTURA_STATUS.TRANSPORTED,
  EFACTURA_STATUS.CANCELLED_SUPPLIER,
];

export const DUPLICATE_WINDOW_DAYS = 45;

export function isUnsignedStatus(status: number | null | undefined): boolean {
  return status === UNSIGNED_EFACTURA_STATUS;
}

export interface FiscalInvoiceLite {
  id: string;
  buyerIdno: string | null;
  totalAmount: number | null;
  issueDate: Date | null;
  status: number | null;
}

const DAY_MS = 86_400_000;
const cents = (n: number): number => Math.round(n * 100);

/**
 * Ids of status-7 invoices that look like duplicates. `invoices` may hold any
 * statuses (the unsigned ones are taken from it, the twins too).
 */
export function duplicateUnsignedIds(invoices: readonly FiscalInvoiceLite[]): Set<string> {
  const twinsByBuyer = new Map<string, FiscalInvoiceLite[]>();
  for (const i of invoices) {
    if (!i.buyerIdno || i.totalAmount == null || !i.issueDate) continue;
    if (i.status == null || !DUPLICATE_TWIN_STATUSES.includes(i.status)) continue;
    const list = twinsByBuyer.get(i.buyerIdno) ?? [];
    list.push(i);
    twinsByBuyer.set(i.buyerIdno, list);
  }
  const out = new Set<string>();
  for (const i of invoices) {
    if (!isUnsignedStatus(i.status) || !i.buyerIdno || i.totalAmount == null || !i.issueDate) continue;
    const amount = cents(i.totalAmount);
    if (amount <= 0) continue;
    const t = i.issueDate.getTime();
    const twin = (twinsByBuyer.get(i.buyerIdno) ?? []).some(
      (o) =>
        o.id !== i.id &&
        cents(o.totalAmount!) === amount &&
        Math.abs(o.issueDate!.getTime() - t) <= DUPLICATE_WINDOW_DAYS * DAY_MS,
    );
    if (twin) out.add(i.id);
  }
  return out;
}

/** «Не подписана клиентом» / «похоже на дубль» marks of one invoice (for the screens). */
export interface InvoiceSignMark {
  unsigned: boolean;
  duplicate: boolean;
}
