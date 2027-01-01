import { Prisma } from "@prisma/client";
import { lostChoiceNote, notesWith } from "@/lib/walkIn/printRecord";
import { isAtListPrice, listUnitPrice } from "@/lib/walkIn/listPrice";
import { hasPhotoMagnets, isWalkInPrintRecord, photoRecordAfterEdit, photoRecordQuote } from "./photoLineRecord";

/**
 * Photo magnets and walk-in prints of an order after its `File` rows were changed outside the
 * order edit (a file replaced, removed, its size or copies set): the print
 * record of each line is rebuilt from the rows. `renamed` = storage key of a
 * replaced file → the key of its replacement, which keeps size and finish
 * (and the price: only a change of the print itself follows the price list).
 * Orders without them cost one query and nothing is written.
 */
export async function syncPhotoRecordsInTx(
  tx: Prisma.TransactionClient,
  orderId: string,
  renamed?: ReadonlyMap<string, string>,
): Promise<void> {
  const lines = await tx.orderLine.findMany({
    where: { orderId, productType: "paper_print", shopLineData: { path: ["kind"], equals: "print" } },
    select: {
      id: true,
      shopLineData: true,
      manualUnitPriceMdl: true,
      order: { select: { source: true, shopLocale: true, notes: true, price: true, studioClient: { select: { isDealer: true } } } },
      files: { select: { fileName: true, fileUrl: true, copies: true, color: true, pageCount: true, paperType: true } },
    },
  });
  const lost: (string | null)[] = [];
  let repriced = false;
  const totals: { before: number | null; after: number | null }[] = [];
  for (const line of lines) {
    // Photos of a site order keep their record; a replaced file must stay findable in it (finish, for the lab).
    const sitePhotos: boolean = renamed !== undefined && line.order.source === "shop" && photoRecordQuote(line.shopLineData) !== null;
    if (!hasPhotoMagnets(line.shopLineData) && !isWalkInPrintRecord(line.shopLineData) && !sitePhotos) continue;
    const stored = line.shopLineData as Record<string, unknown>;
    const items = Array.isArray(stored.printItems) ? (stored.printItems as { fileKey?: unknown }[]) : [];
    // Rows come in no order: the record keeps its own.
    const order = items.map((r) => (typeof r?.fileKey === "string" ? (renamed?.get(r.fileKey) ?? r.fileKey) : ""));
    const places = new Map(order.map((url, i) => [url, i]));
    const rank = (url: string): number => places.get(url) ?? order.length;
    const files = [...line.files].sort((a, b) => rank(a.fileUrl) - rank(b.fileUrl));
    const matched = { ...stored, printItems: items.map((r, i) => ({ ...r, fileKey: order[i] })) };
    const atList: boolean = !renamed && line.order.source !== "shop" && line.order.studioClient?.isDealer !== true && isAtListPrice(stored, line.manualUnitPriceMdl);
    const listed = atList ? listUnitPrice(matched, files) : undefined;
    const unit: number | null = listed === undefined ? line.manualUnitPriceMdl : listed;
    repriced ||= unit !== line.manualUnitPriceMdl;
    const copies: number = files.reduce((n, f) => n + f.copies, 0);
    totals.push({ before: typeof stored.total === "number" ? stored.total : null, after: unit === null ? null : Math.round(unit * copies * 100) / 100 });
    const next = photoRecordAfterEdit({
      stored: matched,
      isPaper: true,
      files,
      site: line.order.source === "shop",
      manualUnitPriceMdl: unit,
      locale: line.order.shopLocale,
    });
    if (next === undefined) {
      const nameOf = new Map(files.map((f) => [f.fileUrl, f.fileName]));
      const printItems = matched.printItems.map((r) => (nameOf.has(r.fileKey) ? { ...r, fileName: nameOf.get(r.fileKey) } : r));
      if (sitePhotos) await tx.orderLine.update({ where: { id: line.id }, data: { shopLineData: { ...matched, printItems } as Prisma.InputJsonValue } });
      continue;
    }
    lost.push(lostChoiceNote(stored, files, next));
    // Nothing left to print: the size of a file is no longer a magnet's, or the files are gone.
    await tx.orderLine.update({
      where: { id: line.id },
      data: { shopLineData: next === null ? Prisma.DbNull : (next as Prisma.InputJsonValue), ...(unit !== line.manualUnitPriceMdl ? { manualUnitPriceMdl: unit } : {}) },
    });
  }
  // An order price that was the sum of its lines follows them, one set apart stays (`walkIn/listOrderPrice.ts`).
  if (repriced && totals.length === (await tx.orderLine.count({ where: { orderId } }))) {
    const sum = (of: (number | null)[]): number | null => (of.includes(null) ? null : of.reduce<number>((n, v) => n + v!, 0));
    const was: number | null = sum(totals.map((x) => x.before));
    const price = lines[0]!.order.price;
    if (was !== null && price !== null && Math.abs(Number(price) - was) < 0.05) {
      await tx.order.update({ where: { id: orderId }, data: { price: sum(totals.map((x) => x.after)) } });
    }
  }
  const before: string | null = lines[0]?.order.notes ?? null;
  const notes: string | null = notesWith(before, lost);
  if (notes !== before) await tx.order.update({ where: { id: orderId }, data: { notes } });
}
