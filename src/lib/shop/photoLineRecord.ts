import { parseShopLang, shopT } from "@/lib/storefront/i18n";
import {
  isMagnetItem,
  isMagnetSize,
  isShopPrintQuote,
  photoPaperType,
  polaroidLook,
  SHOP_DOC_FORMATS,
  SHOP_PHOTO_SIZES,
  SHOP_PRINT_MAX_COPIES,
  shopPrintPrice,
  type PolaroidLook,
  type ShopDocFormat,
  type ShopDocItem,
  type ShopPhotoFinish,
  type ShopPhotoItem,
  type ShopPrintQuote,
} from "@/lib/storefront/printPrices";
import { printLineTitle, printOptionsText, type ShopPrintItemRecord } from "./printLine";

/**
 * Photo magnets on order lines. A magnet is a `paper_print` file whose finish
 * and «magnet» live in the line's print record (`OrderLine.shopLineData`,
 * kind «print», mode «photo»), written by the anvi.md checkout, and for staff
 * and dealer orders by the order pipeline from `photoMagnet` of each file.
 *
 * The record of a line without `Order.source = "shop"` is production data
 * only: whether an order came from the site is told by `source`, never by it.
 *
 * Everything that changes the files of a line rebuilds the record here
 * (`photoRecordAfterEdit`). Pure, client-safe.
 */

/** What a file is as a magnet; null = printed on paper. */
export interface PhotoMagnet extends PolaroidLook {
  size: string;
  finish: ShopPhotoFinish;
}

/** The fields of a `File` row (or file input) a record is matched by. */
export interface PhotoFileRef {
  fileUrl: string;
  fileName: string;
  paperType?: string | null;
}

export interface PhotoRecordFile extends PhotoFileRef {
  copies: number;
  color?: string;
  pageCount?: number | null;
  /** undefined = as stored for this file. */
  photoMagnet?: PhotoMagnet | null;
  /** «Фото» chosen by staff: the finish of a photo on paper; null = no photo; undefined = as stored. */
  photoFinish?: ShopPhotoFinish | null;
  /** Polaroid on paper: its card and the photo kept whole; undefined = as stored. */
  photoLook?: PolaroidLook;
  /** A document of the price list (a repeated order): one or both sides. */
  docSides?: ShopDocItem["sides"];
}

/** Polaroid files of orders before 2026-12-28 (the size on the site was a guess): the same card. */
const OLD_POLAROID_PAPER_TYPE = "other:8.8x10.7";

export function currentPhotoPaperType(paperType: string | null | undefined): string | null {
  return paperType === OLD_POLAROID_PAPER_TYPE ? photoPaperType("polaroid") : (paperType ?? null);
}

const SIZE_BY_PAPER_TYPE: ReadonlyMap<string, string> = new Map(SHOP_PHOTO_SIZES.map((s) => [photoPaperType(s.id), s.id]));

/** Photo size of a stored `paperType` («other:10x15» → «10x15»), or null. */
export function photoSizeOfPaperType(paperType: string | null | undefined): string | null {
  return SIZE_BY_PAPER_TYPE.get(currentPhotoPaperType(paperType) ?? "") ?? null;
}

type PhotoQuote = Extract<ShopPrintQuote, { mode: "photo" }>;

/** The print record of a photo line, or null for any other line data. */
export function photoRecordQuote(shopLineData: unknown): PhotoQuote | null {
  if (shopLineData == null || typeof shopLineData !== "object") return null;
  const d = shopLineData as { kind?: unknown; quote?: unknown };
  return d.kind === "print" && isShopPrintQuote(d.quote) && d.quote.mode === "photo" ? d.quote : null;
}

/** Whether a line has a photo magnet on it. */
export function hasPhotoMagnets(shopLineData: unknown): boolean {
  return photoRecordQuote(shopLineData)?.items.some(isMagnetItem) === true;
}

/** Whether every photo of a line is a magnet. */
export function isMagnetLine(shopLineData: unknown): boolean {
  return photoRecordQuote(shopLineData)?.items.every(isMagnetItem) === true;
}

/**
 * The photo item each file of a line was ordered as: by the stored key, then
 * by the name (a file replaced under the same name), then by the size when
 * everything left of that size is of one kind and finish. Null = not known.
 * Undefined for a line that is not a photo line.
 */
export function photoItemsOfFiles(shopLineData: unknown, files: readonly PhotoFileRef[]): (ShopPhotoItem | null)[] | undefined {
  return photoRecordQuote(shopLineData) ? matchPhotoItems(shopLineData, files, []) : undefined;
}

/**
 * {@link photoItemsOfFiles} with the photos that have a size off the list now: what they were ordered
 * as, for the edit that gives them a size of the list again. Never for the lab: it prints no such size.
 */
export function orderedPhotosOfFiles(shopLineData: unknown, files: readonly PhotoFileRef[]): (ShopPhotoItem | null)[] | undefined {
  const parked = parkedPhotos(shopLineData);
  return photoRecordQuote(shopLineData) || parked.length > 0 ? matchPhotoItems(shopLineData, files, parked) : undefined;
}

/** A walk-in photo whose size left the price list: kept beside the record (`parked`), else its finish would be lost. */
interface ParkedPhoto {
  fileName: string;
  fileKey: string;
  item: ShopPhotoItem;
}

/** `kind` of a walk-in record when no photo of the line has a size of the list: there is nothing to price or to show. */
export const OFF_LIST_RECORD_KIND = "print_off_list";

export function parkedPhotos(shopLineData: unknown): ParkedPhoto[] {
  if (!isWalkInPrintRecord(shopLineData)) return [];
  const { parked } = shopLineData as { parked?: unknown };
  return Array.isArray(parked) ? (parked as ParkedPhoto[]).filter((p) => typeof p?.item?.finish === "string") : [];
}

function matchPhotoItems(shopLineData: unknown, files: readonly PhotoFileRef[], parked: readonly ParkedPhoto[]): (ShopPhotoItem | null)[] {
  const ordered: readonly ShopPhotoItem[] = photoRecordQuote(shopLineData)?.items ?? [];
  const printItems = (shopLineData as { printItems?: unknown }).printItems;
  const records: unknown[] = Array.isArray(printItems) ? printItems : [];
  const free = [
    ...ordered.map((item, i) => {
      const r = (records[i] ?? {}) as { fileKey?: unknown; fileName?: unknown };
      return { item, fileKey: r.fileKey, fileName: r.fileName };
    }),
    ...parked.map((r) => ({ item: r.item, fileKey: r.fileKey as unknown, fileName: r.fileName as unknown })),
  ];
  const out: (ShopPhotoItem | null)[] = files.map(() => null);
  const take = (pick: (f: PhotoFileRef) => number): void => {
    files.forEach((f, i) => {
      if (out[i]) return;
      const k = pick(f);
      if (k >= 0) out[i] = free.splice(k, 1)[0]!.item;
    });
  };
  take((f) => free.findIndex((r) => r.fileKey === f.fileUrl));
  take((f) => free.findIndex((r) => r.fileName === f.fileName));
  take((f) => {
    const same = free.filter((r) => photoPaperType(r.item.size) === currentPhotoPaperType(f.paperType));
    const kinds = new Set(same.map((r) => `${isMagnetItem(r.item)}|${r.item.finish}`));
    if (kinds.size !== 1) return -1;
    // Polaroids laid out differently: which is which is not known, so none is guessed.
    if (new Set(same.map((r) => `${r.item.card}|${r.item.whole}`)).size > 1) {
      for (const r of same) r.item = { ...r.item, card: undefined, whole: undefined };
    }
    return free.indexOf(same[0]!);
  });
  return out;
}

/** A stored magnet at the size its file has now; null when that size is not made as a magnet. */
export function magnetAtPaperSize(magnet: Omit<PhotoMagnet, "size"> | null | undefined, paperType: string | null | undefined): PhotoMagnet | null {
  if (!magnet) return null;
  const size = photoSizeOfPaperType(paperType);
  return size && isMagnetSize(size) ? { size, finish: magnet.finish, ...polaroidLook(size, magnet) } : null;
}

const storedMagnet = (item: ShopPhotoItem | null | undefined): ShopPhotoItem | null => (item && isMagnetItem(item) ? item : null);

/** Magnet of every file of a stored line, in the files' order (null = on paper). */
export function photoMagnetsOfFiles(shopLineData: unknown, files: readonly PhotoFileRef[]): (PhotoMagnet | null)[] {
  const items = photoItemsOfFiles(shopLineData, files);
  return files.map((f, i) => magnetAtPaperSize(storedMagnet(items?.[i]), f.paperType));
}

/** Copies a magnet may have: a whole number up to the limit of the site. */
export function isMagnetCopies(copies: number): boolean {
  return Number.isInteger(copies) && copies >= 1 && copies <= SHOP_PRINT_MAX_COPIES;
}

/** List price of a line of magnets (retail and dealer alike), or null when any file is not a magnet. */
export function magnetLineTotalMdl(files: readonly { copies: number; photoMagnet?: PhotoMagnet | null }[]): number | null {
  if (files.length === 0) return null;
  const items: ShopPhotoItem[] = [];
  for (const f of files) {
    if (!f.photoMagnet) return null;
    items.push({ size: f.photoMagnet.size, finish: f.photoMagnet.finish, copies: f.copies, magnet: true });
  }
  return shopPrintPrice({ kind: "print", mode: "photo", items })?.total ?? null;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Texts, totals and files of a print record. */
function recordFields(quote: ShopPrintQuote, files: readonly PhotoFileRef[], itemTotals: readonly number[], locale?: string | null) {
  const t = shopT(parseShopLang(locale ?? undefined));
  const quantity: number = quote.mode === "doc" ? quote.items.reduce((n, d) => n + d.pages * d.copies, 0) : quote.items.reduce((n, p) => n + p.copies, 0);
  const total: number = round2(itemTotals.reduce((n, v) => n + v, 0));
  return {
    kind: "print" as const,
    title: printLineTitle(quote, t),
    optionsText: printOptionsText(quote, t),
    quantity,
    unitPrice: round2(total / quantity),
    total,
    quote,
    printItems: files.map((f, i): ShopPrintItemRecord => ({ fileName: f.fileName, fileKey: f.fileUrl, total: itemTotals[i] ?? 0 })),
  };
}

/**
 * Record of a position ordered on print.anvi.md (`/`), with a photo or a
 * document. `walkIn` keeps it on the line through the staff's edits, as
 * `source = "shop"` does for the site; it is no site order.
 */
export function walkInPrintRecord(quote: ShopPrintQuote, files: readonly PhotoFileRef[], itemTotals: readonly number[]): Record<string, unknown> {
  return { ...recordFields(quote, files, itemTotals), walkIn: true };
}

/** The record with what is printed and no lei: a dealer's upload, whose price the studio names. */
export function withoutRecordPrices(record: Record<string, unknown>): Record<string, unknown> {
  const items = Array.isArray(record.printItems) ? (record.printItems as object[]) : [];
  return { ...record, unitPrice: null, total: null, printItems: items.map((r) => ({ ...r, total: null })) };
}

/** A print record of the walk-in page, of photos or of documents; also of photos of no size of the list ({@link OFF_LIST_RECORD_KIND}). */
export function isWalkInPrintRecord(shopLineData: unknown): boolean {
  if (shopLineData == null || typeof shopLineData !== "object") return false;
  const d = shopLineData as { kind?: unknown; walkIn?: unknown };
  return (d.kind === "print" || d.kind === OFF_LIST_RECORD_KIND) && d.walkIn === true;
}

/** A walk-in record of photos, whatever their size is now. */
export function isWalkInPhotoRecord(shopLineData: unknown): boolean {
  return isWalkInPrintRecord(shopLineData) && (photoRecordQuote(shopLineData) !== null || parkedPhotos(shopLineData).length > 0);
}

/** Documents of a new line whose sides are known: they get a record as on the walk-in page. */
export function isNewDocLine(files: readonly PhotoRecordFile[]): boolean {
  return files.length > 0 && files.every((f) => f.docSides && !f.photoFinish && !f.photoMagnet);
}

/** The walk-in document after an edit: size, colour, pages and copies of its file, both sides as chosen; null when the list has no such document. */
function walkInDocAfterEdit(stored: unknown, files: readonly PhotoRecordFile[], unit: number | null, locale?: string | null): Record<string, unknown> | null {
  const quote = (stored as { quote?: unknown } | null | undefined)?.quote;
  const before: readonly ShopDocItem[] | null = isShopPrintQuote(quote) && quote.mode === "doc" && files.length === quote.items.length ? quote.items : null;
  if (!before && !isNewDocLine(files)) return null;
  const items: ShopDocItem[] = files.map((f, i) => {
    const old = before?.[i];
    return {
      format: f.paperType as ShopDocFormat,
      color: f.color === "bw" || f.color === "color" ? f.color : (old?.color ?? "color"),
      sides: f.docSides ?? old?.sides ?? "one",
      pages: f.pageCount ?? old?.pages ?? 1,
      copies: f.copies,
    };
  });
  if (items.some((i) => !(SHOP_DOC_FORMATS as readonly unknown[]).includes(i.format))) return null;
  const next: ShopPrintQuote = { kind: "print", mode: "doc", items };
  const price = shopPrintPrice(next);
  return price ? { ...recordFields(next, files, unit != null ? items.map((i) => round2(unit * i.copies)) : price.itemTotals, locale), walkIn: true } : null;
}

function sameItem(a: ShopPhotoItem, b: ShopPhotoItem | undefined): boolean {
  return !!b && a.size === b.size && a.finish === b.finish && a.copies === b.copies && isMagnetItem(a) === isMagnetItem(b);
}

/**
 * The print record of a line after its files changed:
 * - undefined — leave `shopLineData` alone (no magnet before or after: every
 *   other paper line and the photo lines of the site stay as they are);
 * - null — clear it (the magnets are gone); walk-in photos of no listed size
 *   keep what they were ordered as (`parked`);
 * - else the record to store, in step with the files' sizes, finish and copies.
 *
 * A line of the site keeps its own fields (title, options and total follow
 * the change, an unchanged order keeps the price it was sold at) and its
 * photos on paper. A paper file the record knows nothing about is left out.
 * So do the records of the walk-in page ({@link walkInPrintRecord}), at the
 * staff's price per piece.
 */
export function photoRecordAfterEdit(params: {
  stored: unknown;
  /** False when the line became another product. */
  isPaper: boolean;
  files: readonly PhotoRecordFile[];
  /** Site order (`Order.source = "shop"`): a line left with photos on paper keeps its record. */
  site: boolean;
  /** Staff price per piece of a studio line. */
  manualUnitPriceMdl?: number | null;
  /** Language of the texts (`Order.shopLocale`). */
  locale?: string | null;
}): Record<string, unknown> | null | undefined {
  const { stored, files } = params;
  const walkIn: boolean = !params.site && (isWalkInPrintRecord(stored) || (params.isPaper && (files.some((f) => f.photoFinish) || isNewDocLine(files))));
  // A dealer's upload gets lei on its record only with the studio's price.
  const noPrices: boolean = walkIn && params.manualUnitPriceMdl == null && (stored as { total?: unknown } | null | undefined)?.total == null;
  const priced = (record: Record<string, unknown> | null) => (record && noPrices ? withoutRecordPrices(record) : record);
  // A document made a magnet or a photo is a photo from here on, as a line without a record is.
  if (walkIn && !photoRecordQuote(stored) && parkedPhotos(stored).length === 0 && !(params.isPaper && files.some((f) => f.photoMagnet || f.photoFinish))) {
    return params.isPaper ? priced(walkInDocAfterEdit(stored, files, params.manualUnitPriceMdl ?? null, params.locale)) : null;
  }
  const hadMagnets = hasPhotoMagnets(stored);
  const before = walkIn ? orderedPhotosOfFiles(stored, files) : photoItemsOfFiles(stored, files);
  const parked: ParkedPhoto[] = [];
  const kept: { file: PhotoRecordFile; item: ShopPhotoItem }[] = [];
  if (params.isPaper) {
    files.forEach((file, i) => {
      const old = before?.[i] ?? null;
      const magnet = file.photoMagnet !== undefined ? file.photoMagnet : magnetAtPaperSize(storedMagnet(old), file.paperType);
      if (magnet) {
        kept.push({ file, item: { size: magnet.size, finish: magnet.finish, copies: file.copies, magnet: true, ...polaroidLook(magnet.size, magnet) } });
        return;
      }
      const size = photoSizeOfPaperType(file.paperType);
      const finish = file.photoFinish !== undefined ? file.photoFinish : old?.finish;
      if (finish && size) kept.push({ file, item: { size, finish, copies: file.copies, ...polaroidLook(size, file.photoLook ?? old) } });
      else if (finish && old && walkIn) parked.push({ fileName: file.fileName, fileKey: file.fileUrl, item: { ...old, finish, copies: file.copies } });
    });
  }
  const hasMagnets = kept.some((k) => isMagnetItem(k.item));
  if (!hasMagnets && !hadMagnets && !walkIn) return undefined;
  if (kept.length === 0 && parked.length > 0) return { kind: OFF_LIST_RECORD_KIND, walkIn: true, total: noPrices ? null : 0, parked };
  if (kept.length === 0 || (!hasMagnets && !params.site && !walkIn)) return null;
  const quote: ShopPrintQuote = { kind: "print", mode: "photo", items: kept.map((k) => k.item) };
  const price = shopPrintPrice(quote);
  if (!price) return null;

  const prev = photoRecordQuote(stored) ? (stored as Record<string, unknown>) : null;
  const prevItems = prev ? photoRecordQuote(stored)!.items : [];
  const unit = params.site ? null : (params.manualUnitPriceMdl ?? null);
  const keptFiles = kept.map((k) => k.file);

  // The same goods of a site order: only the files' names and keys and the polaroid look may differ, the price stays as sold.
  if (params.site && prev && prevItems.length === kept.length && kept.every((k, i) => sameItem(k.item, prevItems[i]))) {
    const old = Array.isArray(prev.printItems) ? (prev.printItems as Partial<ShopPrintItemRecord>[]) : [];
    const sold = kept.map((_, i) => (typeof old[i]?.total === "number" ? old[i]!.total! : price.itemTotals[i]!));
    return { ...prev, quote, printItems: recordFields(quote, keptFiles, sold).printItems };
  }

  const itemTotals = unit != null ? kept.map((k) => round2(unit * k.item.copies)) : price.itemTotals;
  return priced({
    ...(params.site ? prev : null),
    ...recordFields(quote, keptFiles, itemTotals, params.locale),
    ...(walkIn ? { walkIn: true } : null),
    ...(parked.length > 0 ? { parked } : null),
  });
}
