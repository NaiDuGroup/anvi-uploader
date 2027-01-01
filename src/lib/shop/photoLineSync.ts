import { Prisma } from "@prisma/client";
import { lostChoiceNote, notesWith } from "@/lib/walkIn/printRecord";
import { hasPhotoMagnets, isWalkInPrintRecord, photoRecordAfterEdit } from "./photoLineRecord";

/**
 * Photo magnets and walk-in prints of an order after its `File` rows were changed outside the
 * order edit (a file replaced, removed, its size or copies set): the print
 * record of each line is rebuilt from the rows. `renamed` = storage key of a
 * replaced file → the key of its replacement, which keeps size and finish.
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
      order: { select: { source: true, shopLocale: true, notes: true } },
      files: { select: { fileName: true, fileUrl: true, copies: true, color: true, pageCount: true, paperType: true } },
    },
  });
  const lost: (string | null)[] = [];
  for (const line of lines) {
    if (!hasPhotoMagnets(line.shopLineData) && !isWalkInPrintRecord(line.shopLineData)) continue;
    const stored = line.shopLineData as Record<string, unknown>;
    const items = Array.isArray(stored.printItems) ? (stored.printItems as { fileKey?: unknown }[]) : [];
    // Rows come in no order: the record keeps its own.
    const order = items.map((r) => (typeof r?.fileKey === "string" ? (renamed?.get(r.fileKey) ?? r.fileKey) : ""));
    const places = new Map(order.map((url, i) => [url, i]));
    const rank = (url: string): number => places.get(url) ?? order.length;
    const files = [...line.files].sort((a, b) => rank(a.fileUrl) - rank(b.fileUrl));
    const next = photoRecordAfterEdit({
      stored: { ...stored, printItems: items.map((r, i) => ({ ...r, fileKey: order[i] })) },
      isPaper: true,
      files,
      site: line.order.source === "shop",
      manualUnitPriceMdl: line.manualUnitPriceMdl,
      locale: line.order.shopLocale,
    });
    if (next === undefined) continue;
    lost.push(lostChoiceNote(stored, files, next));
    // Nothing left to print: the size of a file is no longer a magnet's, or the files are gone.
    await tx.orderLine.update({
      where: { id: line.id },
      data: { shopLineData: next === null ? Prisma.DbNull : (next as Prisma.InputJsonValue) },
    });
  }
  const before: string | null = lines[0]?.order.notes ?? null;
  const notes: string | null = notesWith(before, lost);
  if (notes !== before) await tx.order.update({ where: { id: orderId }, data: { notes } });
}
