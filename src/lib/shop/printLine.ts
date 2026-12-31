import type { ShopT } from "@/lib/storefront/i18n";
import { SHOP_PHOTO_MAGNET_IMAGE, SHOP_PHOTO_PRINT_IMAGE } from "@/lib/storefront/links";
import {
  isMagnetItem,
  isShopPrintQuote,
  photoLineKind,
  photoSizeText,
  printItemPaperType,
  shopPhotoSize,
  type ShopDocItem,
  type ShopPhotoItem,
  type ShopPrintQuote,
} from "@/lib/storefront/printPrices";
import type { FileInput } from "@/lib/validations";

/**
 * Storefront photo / document printing → the order as production reads it.
 * One `paper_print` order line per cart line; one `File` row per item with
 * copies, colour, `paperType` («A4», «A3», photos «other:10x15») and the
 * page count — exactly what a print.anvi.md upload stores. What a `File`
 * row has no column for (duplex, photo finish, magnet) is in `shopLineData.printItems`
 * and shown by the admin (`ShopPrintLineSummary`) and the staff note.
 * Pure (client-safe: the admin reads `parseShopPrintLine`).
 */

/** Files of a print line: one per item, in the items' order. */
export function shopPrintFilesProblem(quote: ShopPrintQuote, files: readonly unknown[]): "required" | "count_mismatch" | null {
  if (files.length === 0) return "required";
  return files.length === quote.items.length ? null : "count_mismatch";
}

/** `File` rows of a print line (the order pipeline input). */
export function shopPrintFiles(quote: ShopPrintQuote, files: readonly { fileKey: string; fileName: string }[]): FileInput[] {
  return quote.items.map((item, i) => {
    const f = files[i]!;
    const base = { fileName: f.fileName, fileUrl: f.fileKey, copies: item.copies, paperType: printItemPaperType(quote.mode, item) };
    if (quote.mode === "doc") {
      const d = item as ShopDocItem;
      return { ...base, color: d.color, pageCount: d.pages };
    }
    return { ...base, color: "color" as const };
  });
}

/** One file of a stored print line (`shopLineData.printItems`). */
export interface ShopPrintItemRecord {
  fileName: string;
  fileKey: string;
  /** Lei for this file at order time. */
  total: number;
  /** Documents: the page count is the customer's (Word, a PDF too big to read) — not checked by the server. */
  pagesBy?: "customer";
}

export function shopPrintItemRecords(
  files: readonly { fileKey: string; fileName: string }[],
  itemTotals: readonly number[],
  pageSources: readonly ("counted" | "customer")[] = [],
): ShopPrintItemRecord[] {
  return files.map((f, i) => ({
    fileName: f.fileName,
    fileKey: f.fileKey,
    total: itemTotals[i] ?? 0,
    ...(pageSources[i] === "customer" ? { pagesBy: "customer" as const } : {}),
  }));
}

// ─── Text (customer language, or Russian for staff) ──────────────────────────

/** «10×15 · Lucios», a magnet «Magnet · 10×15 · Lucios». */
function photoOptionLabel(p: ShopPhotoItem, t: ShopT): string {
  const size = shopPhotoSize(p.size);
  return [
    isMagnetItem(p) ? t("printMagnet") : null,
    size ? photoSizeText(size) : p.size,
    p.finish === "matte" ? t("printMatte") : t("printGlossy"),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** «A4 · Alb-negru · Față-verso · 12 pag. × 2» / «10×15 · Lucios × 3» / «Magnet · 10×15 · Mat × 3». */
export function printItemText(mode: ShopPrintQuote["mode"], item: ShopDocItem | ShopPhotoItem, t: ShopT): string {
  if (mode === "doc") {
    const d = item as ShopDocItem;
    return [
      d.format,
      d.color === "color" ? t("printColorOpt") : t("printBw"),
      d.sides === "two" ? t("printDuplex") : t("printOneSided"),
      t("printPagesN", { n: d.pages }),
    ].join(" · ") + ` × ${d.copies}`;
  }
  const p = item as ShopPhotoItem;
  const look: string = [
    p.card ? t(p.card === "landscape" ? "printCardLandscape" : "printCardPortrait") : null,
    p.whole ? t("printCardWhole") : null,
  ]
    .filter(Boolean)
    .map((s) => ` · ${s}`)
    .join("");
  return `${photoOptionLabel(p, t)}${look} × ${p.copies}`;
}

/**
 * Options of a print line grouped by price row, for the cart and the staff
 * note: «A4 · Alb-negru · O față: 3 fișiere, 24 pag. tipărite» /
 * «10×15 · Lucios × 12; Magnet · 13×18 · Mat × 2».
 */
export function printOptionsText(quote: ShopPrintQuote, t: ShopT): string {
  if (quote.mode === "doc") {
    const groups = new Map<string, { label: string; files: number; printed: number }>();
    for (const d of quote.items as ShopDocItem[]) {
      const label = [
        d.format,
        d.color === "color" ? t("printColorOpt") : t("printBw"),
        d.sides === "two" ? t("printDuplex") : t("printOneSided"),
      ].join(" · ");
      const g = groups.get(label) ?? { label, files: 0, printed: 0 };
      g.files += 1;
      g.printed += d.pages * d.copies;
      groups.set(label, g);
    }
    return [...groups.values()]
      .map((g) => `${g.label}: ${t("printFilesN", { n: g.files })}, ${t("printPrintedPages", { n: g.printed })}`)
      .join("; ");
  }
  const groups = new Map<string, { label: string; copies: number }>();
  for (const p of quote.items as ShopPhotoItem[]) {
    const label = photoOptionLabel(p, t);
    const g = groups.get(label) ?? { label, copies: 0 };
    g.copies += p.copies;
    groups.set(label, g);
  }
  return [...groups.values()].map((g) => `${g.label} × ${g.copies}`).join("; ");
}

/** «Printare documente» / «Printare foto» / «Magneți foto» / «Fotografii și magneți foto». */
export function printLineTitle(quote: ShopPrintQuote, t: ShopT): string {
  if (quote.mode === "doc") return t("printDocTitle");
  const kind = photoLineKind(quote);
  return t(kind === "magnet" ? "printMagnetTitle" : kind === "mixed" ? "printMixedTitle" : "printPhotoTitle");
}

/** Picture of a print line without a file thumbnail (account, a cart line whose photo the browser cannot open). */
export function printLineImage(quote: unknown): string {
  return isShopPrintQuote(quote) && photoLineKind(quote) === "magnet" ? SHOP_PHOTO_MAGNET_IMAGE : SHOP_PHOTO_PRINT_IMAGE;
}

/** «итого 57 стр.» / «15 фото» / «12 фото, 3 магнита» — the count of a print line. */
export function printQtyText(quote: ShopPrintQuote, t: ShopT): string {
  if (quote.mode === "doc") {
    return t("printPrintedPages", { n: quote.items.reduce((s, d) => s + d.pages * d.copies, 0) });
  }
  const { photos, magnets } = photoCounts(quote.items);
  return [photos || !magnets ? t("printPhotosN", { n: photos }) : null, magnets ? t("printMagnetsN", { n: magnets }) : null]
    .filter(Boolean)
    .join(", ");
}

/** Pieces on paper and as magnets. */
function photoCounts(items: readonly ShopPhotoItem[]): { photos: number; magnets: number } {
  let photos = 0;
  let magnets = 0;
  for (const p of items) {
    if (isMagnetItem(p)) magnets += p.copies;
    else photos += p.copies;
  }
  return { photos, magnets };
}

/** Russian plural: «1 файл / 2 файла / 5 файлов». */
export function ruPlural(n: number, forms: readonly [string, string, string]): string {
  const m10: number = n % 10;
  const m100: number = n % 100;
  const i: number = m10 === 1 && m100 !== 11 ? 0 : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 1 : 2;
  return forms[i]!;
}

/**
 * One Russian line of a print order line for the staff note (the files and
 * their options are in the `File` rows and `ShopPrintLineSummary`):
 * «Печать документов: 4 файла, 20 стр. (A4 ч/б ×13, A4 цвет ×7)» /
 * «Фотопечать: 5 фото (10×15 ×3, 30×45 мат ×2)» /
 * «Фотомагниты: 3 шт. (10×15 мат ×3)»; a line with both names both:
 * «Фотопечать: 2 фото (10×15 ×2) + Фотомагниты: 3 шт. (10×15 мат ×3)». `short` leaves out the
 * groups. `customerPages`: documents whose page count is the customer's
 * (not read by the server) — flagged «стр. указаны клиентом».
 */
export function printStaffSummaryRu(
  quote: ShopPrintQuote,
  opts: { short?: boolean; customerPages?: number } = {},
): string {
  const files: number = quote.items.length;
  const detailRu = (groups: ReadonlyMap<string, number>): string =>
    opts.short || groups.size === 0 ? "" : ` (${[...groups].map(([k, n]) => `${k} ×${n}`).join(", ")})`;
  let text: string;
  if (quote.mode === "doc") {
    const groups = new Map<string, number>();
    let pages = 0;
    for (const d of quote.items as ShopDocItem[]) {
      const key = `${d.format} ${d.color === "color" ? "цвет" : "ч/б"}${d.sides === "two" ? " 2-стор." : ""}`;
      groups.set(key, (groups.get(key) ?? 0) + d.pages * d.copies);
      pages += d.pages * d.copies;
    }
    text = `Печать документов: ${files} ${ruPlural(files, ["файл", "файла", "файлов"])}, ${pages} стр.${detailRu(groups)}`;
  } else {
    const { photos, magnets } = photoCounts(quote.items);
    const photoGroups = new Map<string, number>();
    const magnetGroups = new Map<string, number>();
    for (const p of quote.items) {
      const groups = isMagnetItem(p) ? magnetGroups : photoGroups;
      const size = shopPhotoSize(p.size);
      const key = `${size ? photoSizeText(size) : p.size}${p.finish === "matte" ? " мат" : ""}`;
      groups.set(key, (groups.get(key) ?? 0) + p.copies);
    }
    text = [
      photos || !magnets ? `Фотопечать: ${photos} фото${detailRu(photoGroups)}` : null,
      magnets ? `Фотомагниты: ${magnets} шт.${detailRu(magnetGroups)}` : null,
    ]
      .filter(Boolean)
      .join(" + ");
  }
  const c: number = opts.customerPages ?? 0;
  const flag: string = c > 0 ? ` — стр. указаны клиентом${c < files ? ` (${c} из ${files})` : ""}` : "";
  return text + flag;
}

// ─── Admin view of a stored line ─────────────────────────────────────────────

export interface ShopPrintLineRow {
  fileName: string;
  /** Options in the viewer's language (format / size, colour, sides, pages, finish, copies). */
  text: string;
  total: number | null;
  /** The page count is the customer's (not read by the server). */
  pagesByCustomer: boolean;
  /** Glued on a magnetic sheet after the photo lab. */
  magnet?: true;
}

/**
 * Rows of a stored print line (`OrderLine.shopLineData`), or null when the
 * line is not a storefront print line.
 */
export function parseShopPrintLine(raw: unknown, t: ShopT): { mode: ShopPrintQuote["mode"]; title: string; rows: ShopPrintLineRow[] } | null {
  if (raw == null || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  if (d.kind !== "print" || !isShopPrintQuote(d.quote)) return null;
  const quote = d.quote;
  const records: unknown[] = Array.isArray(d.printItems) ? d.printItems : [];
  const rows: ShopPrintLineRow[] = quote.items.map((item, i) => {
    const r = records[i] as Partial<ShopPrintItemRecord> | undefined;
    return {
      fileName: typeof r?.fileName === "string" ? r.fileName : `#${i + 1}`,
      text: printItemText(quote.mode, item, t),
      total: typeof r?.total === "number" ? r.total : null,
      pagesByCustomer: quote.mode === "doc" && r?.pagesBy === "customer",
      ...(isMagnetItem(item) ? { magnet: true as const } : {}),
    };
  });
  return { mode: quote.mode, title: printLineTitle(quote, t), rows };
}
