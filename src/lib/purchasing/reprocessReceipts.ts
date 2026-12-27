import { prisma } from "@/lib/prisma";
import { parseInvoiceXml } from "@/lib/efactura/parseInvoiceXml";
import { purchaseReceiptFromXml } from "./syncPurchaseInvoices";
import { PAPER_CARD_RECEIPT_REF } from "./paperInvoiceCore";

/**
 * Card / receipt marks put by the bookkeeping bot or a paper invoice («Оплачено картой фирмы
 * (Telegram, …)», the paper card ref): set by people, not read from the XML — a re-read never clears them.
 */
export function isManualReceiptMark(ref: string | null | undefined): boolean {
  return !!ref && (ref.includes("Telegram") || ref === PAPER_CARD_RECEIPT_REF);
}

const NOT_MANUAL_MARK = {
  NOT: [{ receiptRef: { contains: "Telegram" } }, { receiptRef: PAPER_CARD_RECEIPT_REF }],
};

export interface ReprocessReceiptsResult {
  processed: number;
  settledFound: number;
  /** Stored XMLs not checked yet (call again while > 0). */
  remaining: number;
  /** Invoices with no stored XML yet (history totals not fetched) — skipped. */
  withoutXml: number;
  /** Rows whose receipt_checked_at was cleared by `reset` in this call. */
  reset: number;
}

/** Max rows one `reset` call clears (call again with reset while it returns this many). */
export const RECEIPT_RESET_LIMIT = 10_000;

/**
 * Re-reads already stored supplier XMLs for a fiscal receipt (B/f) reference
 * and fills receipt_ref / receipt_method / receipt_settled_at. Bounded and
 * idempotent: only rows with `receipt_checked_at IS NULL` are touched, so
 * repeated calls walk the backlog and then do nothing.
 *
 * `reset: true` (after a parser change) first clears receipt_checked_at on up
 * to RECEIPT_RESET_LIMIT already-checked rows with stored XML, so the same
 * walk re-parses them: B/f found → refreshed, no longer a receipt → cleared.
 * Purchase side only — sales (fiscal_invoices) are never touched here.
 * Marks put by the bot / a paper invoice ({@link isManualReceiptMark}) are never reset or cleared.
 */
export async function reprocessPurchaseReceipts(options: {
  maxRows?: number;
  chunk?: number;
  timeBudgetMs?: number;
  reset?: boolean;
} = {}): Promise<ReprocessReceiptsResult> {
  const maxRows = Math.max(1, Math.min(options.maxRows ?? 2000, 10_000));
  const chunk = Math.max(1, Math.min(options.chunk ?? 100, 500));
  const deadline = Date.now() + (options.timeBudgetMs ?? 45_000);
  let processed = 0;
  let settledFound = 0;
  let reset = 0;

  if (options.reset) {
    const ids = await prisma.purchaseInvoice.findMany({
      where: { rawXml: { not: null }, receiptCheckedAt: { not: null }, OR: [{ receiptRef: null }, NOT_MANUAL_MARK] },
      orderBy: { id: "asc" },
      take: RECEIPT_RESET_LIMIT,
      select: { id: true },
    });
    if (ids.length > 0) {
      const res = await prisma.purchaseInvoice.updateMany({
        where: { id: { in: ids.map((r) => r.id) } },
        data: { receiptCheckedAt: null },
      });
      reset = res.count;
    }
  }

  while (processed < maxRows && Date.now() < deadline) {
    const rows = await prisma.purchaseInvoice.findMany({
      where: { rawXml: { not: null }, receiptCheckedAt: null },
      orderBy: { id: "asc" },
      take: Math.min(chunk, maxRows - processed),
      select: { id: true, rawXml: true, issueDate: true, receiptRef: true },
    });
    if (rows.length === 0) break;
    for (const row of rows) {
      if (isManualReceiptMark(row.receiptRef)) {
        // A bot / paper card mark: only noted as checked, the mark stays.
        await prisma.purchaseInvoice.update({ where: { id: row.id }, data: { receiptCheckedAt: new Date() } });
        processed += 1;
        continue;
      }
      let data;
      try {
        data = purchaseReceiptFromXml(parseInvoiceXml(row.rawXml!), row.issueDate);
      } catch (err) {
        console.error(`reprocess receipts: invoice ${row.id}:`, err);
        data = { receiptCheckedAt: new Date() };
      }
      await prisma.purchaseInvoice.update({ where: { id: row.id }, data });
      processed += 1;
      if ("receiptSettledAt" in data && data.receiptSettledAt) settledFound += 1;
    }
  }

  const [remaining, withoutXml] = await Promise.all([
    prisma.purchaseInvoice.count({ where: { rawXml: { not: null }, receiptCheckedAt: null } }),
    prisma.purchaseInvoice.count({ where: { rawXml: null } }),
  ]);
  return { processed, settledFound, remaining, withoutXml, reset };
}
