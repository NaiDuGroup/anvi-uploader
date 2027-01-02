import { orderedPhotosOfFiles, photoMagnetsOfFiles, type PhotoFileRef } from "@/lib/shop/photoLineRecord";
import { isShopPrintQuote, polaroidLook, type PolaroidLook, type ShopDocItem, type ShopPhotoFinish } from "@/lib/storefront/printPrices";

/**
 * «Повторить заказ» of photos and documents: what the print record of the line
 * (anvi.md or the walk-in page) says of each file and the file itself does not.
 * Pure, client-safe.
 */
export interface RepeatedPrint {
  /** A photo on paper. */
  finish?: ShopPhotoFinish;
  look?: PolaroidLook;
  /** A document. */
  sides?: ShopDocItem["sides"];
  pages?: number;
}

/** In the files' order; null = the record says nothing of the file. */
export function repeatedPrints(record: unknown, files: readonly PhotoFileRef[]): (RepeatedPrint | null)[] {
  const photos = orderedPhotosOfFiles(record, files);
  if (photos) return photos.map((p) => (p ? { finish: p.finish, look: polaroidLook(p.size, p) } : null));
  const { quote, printItems } = (record ?? {}) as { quote?: unknown; printItems?: { fileKey?: unknown; fileName?: unknown }[] };
  if (!isShopPrintQuote(quote) || quote.mode !== "doc") return files.map(() => null);
  const free = quote.items.map((item, i) => ({ item, ...printItems?.[i] }));
  const out = files.map((): ShopDocItem | null => null);
  const take = (pick: (f: PhotoFileRef) => number): void =>
    files.forEach((f, i) => {
      const k = out[i] ? -1 : pick(f);
      if (k >= 0) out[i] = free.splice(k, 1)[0]!.item;
    });
  take((f) => free.findIndex((r) => r.fileKey === f.fileUrl));
  take((f) => free.findIndex((r) => r.fileName === f.fileName));
  // A file replaced under another name: known when nothing else it could be is left.
  take(() => (new Set(free.map((r) => `${r.item.sides}|${r.item.pages}`)).size === 1 ? 0 : -1));
  return out.map((d) => (d ? { sides: d.sides, pages: d.pages } : null));
}

/**
 * Whether the files may be repeated as one row: it has one magnet (or none)
 * for all. Documents have their own pages, so each is a row unless they do not fit.
 */
export function repeatsAsOneRow(record: unknown, files: readonly PhotoFileRef[], maxRows: number): boolean {
  if (files.length <= maxRows && repeatedPrints(record, files).some((p) => p?.sides)) return false;
  return new Set(photoMagnetsOfFiles(record, files).map((m) => JSON.stringify(m))).size <= 1;
}

const CHOICE_NOTE = /^(Двусторонняя печать: |Фото · |Фотомагнит · )/;

/** The lines of the notes written by `choiceNote`: for files without a price they are the only place the choice is kept. */
export function choiceLinesOfNotes(notes: string | null | undefined): string {
  return (notes ?? "").split("\n").filter((l) => CHOICE_NOTE.test(l)).join("\n");
}
