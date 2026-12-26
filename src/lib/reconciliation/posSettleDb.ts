/**
 * DB side of the manual POS / cash settlement of open fiscal invoices («Клиент заплатил на месте»).
 * One function for the debtors list (`POST …/debtors/[idno]/settle-pos`) and the Telegram bot
 * («Верно» on a «Клиент заплатил» entry), plus the receipt photo storage (`receipts/<idno>/…`,
 * same layout as the presigned upload of the debtors list).
 */
import { Prisma } from "@prisma/client";
import { nanoid } from "nanoid";
import { prisma } from "@/lib/prisma";
import { isLocalObjectStorage, putObjectBuffer } from "@/lib/r2";
import { saveLocalFile } from "@/lib/local-storage";
import { STATEMENT_EFACTURA_STATUSES } from "./autoMatch";
import { excludeNonDeliveryWhere } from "./fiscalFlags";
import type { PosSettleMethod } from "./posSettle";

/** Open = not paid, not settled by a receipt, live e-Factura status, not a «Non-livrare» one. */
export function openFiscalInvoiceWhere(): Prisma.FiscalInvoiceWhereInput {
  return {
    paidAt: null,
    receiptSettledAt: null,
    eFacturaStatus: { in: STATEMENT_EFACTURA_STATUSES },
    AND: [excludeNonDeliveryWhere()],
  };
}

export type PosSettleResult =
  | { ok: true; settled: number; settledAmount: number }
  | { ok: false; error: "invoices_not_open_or_wrong_buyer" };

/**
 * Settles the given open fiscal invoices as paid on the spot: `receiptMethod`,
 * `receiptSettledAt = paidAt = at`, `receiptRef` (≤ 200 chars), `receiptPhotoKey` (null = no photo).
 * Every id must be open (and of `buyerIdno` when given), else nothing changes.
 */
export async function settleFiscalInvoicesPos(input: {
  ids: readonly string[];
  buyerIdno?: string | null;
  method: PosSettleMethod;
  receiptRef: string;
  photoKey: string | null;
  at: Date;
}): Promise<PosSettleResult> {
  const ids = [...new Set(input.ids)];
  if (ids.length === 0) return { ok: false, error: "invoices_not_open_or_wrong_buyer" };
  const where: Prisma.FiscalInvoiceWhereInput = {
    id: { in: ids },
    ...(input.buyerIdno ? { buyerIdno: input.buyerIdno } : {}),
    ...openFiscalInvoiceWhere(),
  };
  const found = await prisma.fiscalInvoice.findMany({ where, select: { id: true, totalAmount: true } });
  if (found.length !== ids.length) return { ok: false, error: "invoices_not_open_or_wrong_buyer" };

  // Guarded: an invoice paid in between is not touched (and then the count tells).
  const res = await prisma.fiscalInvoice.updateMany({
    where,
    data: {
      receiptMethod: input.method,
      receiptSettledAt: input.at,
      paidAt: input.at,
      receiptRef: input.receiptRef.slice(0, 200),
      receiptPhotoKey: input.photoKey,
    },
  });
  if (res.count === 0) return { ok: false, error: "invoices_not_open_or_wrong_buyer" };
  const settledAmount = found.reduce((s, f) => s + Number(f.totalAmount?.toFixed(2) ?? 0), 0);
  return { ok: true, settled: res.count, settledAmount };
}

/** `receipts/<idno>/<ms>-<8 chars>-<safe name>` — the debtors list's presigned upload layout. */
export function buildReceiptPhotoKey(idno: string, fileName: string, now: number, rand: string): string {
  const safeIdno = idno.replace(/[^0-9A-Za-z]/g, "").slice(0, 32) || "unknown";
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/\.{2,}/g, "_").slice(0, 120) || "photo.jpg";
  return `receipts/${safeIdno}/${now}-${rand}-${safeName}`;
}

/** Stores one receipt photo on the server side (Telegram bot) and returns its key. */
export async function storeReceiptPhoto(input: {
  idno: string;
  fileName: string;
  contentType: string;
  data: Buffer;
}): Promise<string> {
  const key = buildReceiptPhotoKey(input.idno, input.fileName, Date.now(), nanoid(8));
  if (isLocalObjectStorage()) await saveLocalFile(key, input.data);
  else await putObjectBuffer(key, input.data, input.contentType);
  return key;
}
