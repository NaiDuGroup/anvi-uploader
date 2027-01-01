import { photoSizeOfPaperType } from "@/lib/shop/photoLineRecord";
import { SHOP_PRINT_COUNT_MAX_BYTES } from "@/lib/shop/printPageCheck";
import {
  photoPaperType,
  polaroidLook,
  PRINT_LINE_MAX_FILES,
  SHOP_DOC_FORMATS,
  SHOP_PHOTO_SIZES,
  SHOP_PRINT_MAX_COPIES,
  SHOP_PRINT_MAX_PAGES,
  shopPrintPrice,
  type PolaroidLook,
  type ShopDocFormat,
  type ShopDocItem,
  type ShopPhotoFinish,
  type ShopPhotoItem,
  type ShopPrintSides,
} from "@/lib/storefront/printPrices";

/**
 * Price of a walk-in upload (print.anvi.md, `/`): the same list and engine as
 * anvi.md (`storefront/printPrices.ts`). One module for the live price in the
 * form and for `POST /api/orders`, which prices the order again from the
 * choices; a total is never sent. Pure, client-safe.
 *
 * Only what the list names has a price. A5, A2, a custom size, a link, a Word
 * file (its pages cannot be counted) have none: «цену подтвердит студия», and
 * an order with such a file is stored without a price.
 */

/** Files of one order. */
export const WALK_IN_MAX_FILES = PRINT_LINE_MAX_FILES;
/** Positions of one order (`MAX_ORDER_LINES`): photos of one kind share one, every other file takes its own. */
export const WALK_IN_MAX_LINES = 50;

/** What the customer chose for a file, next to its copies, paper size and colour. Absent: a page opened before the choice existed. */
export type WalkInPrintChoice =
  | ({
      kind: "photo";
      /** Photo size of the list; null = a custom size (`paperType`). */
      size: string | null;
      finish: ShopPhotoFinish;
      magnet?: true;
    } & PolaroidLook)
  | { kind: "doc"; sides: ShopPrintSides };

export interface WalkInPrintFile {
  /** Name of the file, or the address of a link. */
  fileName: string;
  /** Name in the storage key, where the file is stored: it decides what the file is, whatever `fileName` says. */
  storedName?: string;
  /** An external link: nobody knows what is behind it. */
  link?: boolean;
  /** Size in bytes where it is known (the browser): over the server's reading limit a PDF or a TIFF has no price. */
  bytes?: number;
  copies: number;
  color: "bw" | "color";
  paperType?: string;
  /** Pages of a PDF or a TIFF; absent = not counted. */
  pageCount?: number;
  print?: WalkInPrintChoice;
}

/** A TIFF is a picture that may have several pages. */
export type WalkInFileKind = "picture" | "tiff" | "pdf" | "other";

/** The pictures of `isPhotoFile` by name (that module runs in the browser only). */
const PICTURE_NAME = /\.(jpe?g|png|webp|heic|heif|gif|bmp|avif)$/i;

function kindOfName(name: string): WalkInFileKind {
  if (/\.pdf$/i.test(name)) return "pdf";
  if (/\.tiff?$/i.test(name)) return "tiff";
  return PICTURE_NAME.test(name) ? "picture" : "other";
}

/** By the name, as the server sees it too; the stored key's name wins. */
export function walkInFileKind(f: Pick<WalkInPrintFile, "fileName" | "link" | "storedName">): WalkInFileKind {
  if (f.link) return "other";
  const shown = kindOfName(f.fileName);
  return shown === "other" || f.storedName === undefined ? shown : kindOfName(f.storedName);
}

/** Photo size of a typed size, either way round («15×10» = 10×15); null when the list has none. The polaroid is a card, not a size to type. */
export function listedPhotoSize(paperType: string | undefined): string | null {
  const m = /^other:([\d.,]+)x([\d.,]+)$/.exec(paperType ?? "");
  if (!m) return null;
  const [a, b] = [m[1]!, m[2]!].map((v) => Number(v.replace(",", "."))).sort((x, y) => x - y) as [number, number];
  return SHOP_PHOTO_SIZES.find((s) => !s.cards && s.widthCm === a && s.heightCm === b)?.id ?? null;
}

/**
 * The file as it is stored: a photo of the list has the list's paper size and is in
 * colour, whatever else was sent; a typed size that is in the list is that size.
 */
export function normalizeWalkInFile<F extends WalkInPrintFile>(f: F): F {
  if (f.print?.kind !== "photo") return f;
  const size: string | null = f.print.size ?? listedPhotoSize(f.paperType);
  if (!size) return { ...f, color: "color" };
  return { ...f, color: "color", paperType: photoPaperType(size), print: { ...f.print, size } };
}

export type WalkInQuoteItem = { mode: "doc"; item: ShopDocItem } | { mode: "photo"; item: ShopPhotoItem };

/** The file as a row of the price list, or null when the list has no price for it. */
export function walkInQuoteItem(file: WalkInPrintFile): WalkInQuoteItem | null {
  const f = normalizeWalkInFile(file);
  const print = f.print;
  const kind = walkInFileKind(f);
  if (!print || !Number.isInteger(f.copies) || f.copies < 1 || f.copies > SHOP_PRINT_MAX_COPIES) return null;
  const tooBig: boolean = (f.bytes ?? 0) > SHOP_PRINT_COUNT_MAX_BYTES;
  if (print.kind === "photo") {
    // One print of one picture: what to do with more pages the studio asks.
    if (!(kind === "picture" || (kind === "tiff" && f.pageCount === 1 && !tooBig)) || !print.size || photoSizeOfPaperType(f.paperType) !== print.size) return null;
    const item: ShopPhotoItem = { size: print.size, finish: print.finish, copies: f.copies, ...(print.magnet ? { magnet: true as const } : {}), ...polaroidLook(print.size, print) };
    return { mode: "photo", item };
  }
  if (kind === "other" || !(SHOP_DOC_FORMATS as readonly unknown[]).includes(f.paperType)) return null;
  if (kind !== "picture" && tooBig) return null;
  const pages: number | undefined = kind === "picture" ? 1 : f.pageCount;
  if (!pages || !Number.isInteger(pages) || pages > SHOP_PRINT_MAX_PAGES) return null;
  // One page has no second side.
  const sides: ShopPrintSides = pages === 1 ? "one" : print.sides;
  return { mode: "doc", item: { format: f.paperType as ShopDocFormat, color: f.color, sides, pages, copies: f.copies } };
}

export interface WalkInPrice {
  /** Lei per file, in the files' order; null = the studio names the price. */
  items: (number | null)[];
  /** Sum of the priced files. */
  subtotal: number;
  /** Files without a price. */
  unpriced: number;
  /** Price of the order: only when every file has one. */
  total: number | null;
}

/** Prices of an upload: documents and photos are quoted each as one line of the shop. */
export function walkInPrice(files: readonly WalkInPrintFile[]): WalkInPrice {
  const quoted = files.map(walkInQuoteItem);
  const items: (number | null)[] = files.map(() => null);
  const fill = (at: number[], totals: readonly number[] | undefined): void => at.forEach((i, k) => (items[i] = totals?.[k] ?? null));
  const docs = quoted.flatMap((q, i) => (q?.mode === "doc" ? [{ i, item: q.item }] : []));
  const photos = quoted.flatMap((q, i) => (q?.mode === "photo" ? [{ i, item: q.item }] : []));
  if (docs.length) fill(docs.map((d) => d.i), shopPrintPrice({ kind: "print", mode: "doc", items: docs.map((d) => d.item) })?.itemTotals);
  if (photos.length) fill(photos.map((p) => p.i), shopPrintPrice({ kind: "print", mode: "photo", items: photos.map((p) => p.item) })?.itemTotals);
  const subtotal: number = items.reduce<number>((s, v) => s + (v ?? 0), 0);
  const unpriced: number = items.filter((v) => v === null).length;
  return { items, subtotal, unpriced, total: files.length > 0 && unpriced === 0 ? subtotal : null };
}

/**
 * The positions of an upload, as places in `files`: photos of the list with the
 * same size, finish and look are one position with many files, as on anvi.md;
 * a document and a file without a price are one each. A position stands where
 * its first file does.
 */
export function walkInLines(files: readonly WalkInPrintFile[]): number[][] {
  const lines: number[][] = [];
  const photos = new Map<string, number[]>();
  files.forEach((f, i) => {
    const q = walkInQuoteItem(f);
    if (q?.mode !== "photo") return void lines.push([i]);
    const { size, finish, magnet, card, whole } = q.item;
    const key: string = [size, finish, magnet, card, whole].join("|");
    const line = photos.get(key);
    if (line) return void line.push(i);
    const started: number[] = [i];
    photos.set(key, started);
    lines.push(started);
  });
  return lines;
}
