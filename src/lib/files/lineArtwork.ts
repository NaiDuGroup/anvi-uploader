import { THERMOS_CATEGORY_CODE } from "@/lib/orderTypeHint/orderTypeHint";
import { checkBusinessCardArtwork } from "@/lib/businessCard/businessCardArtworkCheck";
import { BUSINESS_CARD_BLEED_CM } from "@/lib/businessCard/businessCardConstants";
import { LAYOUT_MIN_DPI } from "@/lib/imageDimensions";
import { MUG_DEFAULT_PRINT, NOTEBOOK_DEFAULT_PRINT } from "@/lib/printDimensions";
import { isSheetProductType, sheetFootprintFromTrim, sheetProductConfig } from "@/lib/sheetProduct/sheetProductConfig";
import { takesAnyPicture } from "@/lib/sublimation/flatSheet";
import { uvZoneFilePaperType } from "@/lib/uv/uvConstants";
import { printsAtRealSize, wholeSheetPictureSize } from "@/lib/sheetProduct/wholeSheet";
import type { PrintSizeCm } from "./declaredPrintSize";
import type { FileMetaJson, FileMetaText } from "./fileMetaFormat";

/**
 * One rule for every product whose layout has an exact size, given by the item
 * (owner 2026-12-15): a file of another size or other proportions is refused in
 * the order wizard, the cabinet, print.anvi.md, anvi.md and on the server.
 *
 * Exact sizes: the main print of a UV stock item (its card's print area; every
 * zone of a ready gift set), mugs / notebooks / pens from the catalog,
 * sublimation stock items (not pillows or puzzles: they fit any picture themselves),
 * business cards / flyers / postcards (trim + bleed; flyers and postcards may
 * come without bleed, it is generated), a whole-sheet postcard (the sheet:
 * the file is printed over all of it). Customer-chosen sizes (paper, large
 * format, DTF, stickers, a client's own item) keep their warnings.
 *
 * How a file is judged:
 * - picture: proportions from its pixels only (the dpi written in it means
 *   nothing: phones and Canva write 72 or 96), within {@link ASPECT_TOLERANCE};
 *   turned 90° is fine; a smaller picture of the right shape passes (the
 *   resolution warning stays);
 * - PDF: the page (trim box) within {@link PAGE_TOLERANCE} / {@link PAGE_MIN_CM};
 *   a whole-sheet postcard's may also be a little smaller than the sheet (A4 on
 *   A4+): it prints at its real size in the middle (owner 2026-12-21), and so
 *   does a picture whose real size is known (`wholeSheetPictureSize`);
 * - cards: {@link checkBusinessCardArtwork}, pictures read at 300 dpi;
 * - a size we cannot read (CDR, EPS, AI without PDF, a link): refused for
 *   customers (`strict`), let through for staff and dealers.
 * Pure: the browser and the server run the same code.
 */

/** Error code of a refused file (HTTP 422, with the sizes in `artwork`). */
export const ARTWORK_SIZE_CODE = "artwork_size";
/** The code the thermos-only rule answered with (55eb3bb7); still understood. */
export const LEGACY_THERMOS_ARTWORK_SIZE_CODE = "thermos_artwork_size";

/** Pictures: proportions within 3 % (log scale), either way round. */
const ASPECT_TOLERANCE = Math.log(1.03);
/** PDF pages: each side within 3 %, at least 3 mm. */
const PAGE_TOLERANCE = 0.03;
const PAGE_MIN_CM = 0.3;
/** Cards: pictures are measured at the studio's print resolution. */
const CARD_RASTER_DPI = 300;

export interface LineArtworkRule {
  /** Size of the main print: files without a zone tag or with an unknown one. */
  size: PrintSizeCm;
  /** Other zones with their own exact size (a ready gift set), by file tag. */
  zoneSizes?: { tag: string; size: PrintSizeCm }[];
  /** File tags of zones that are not checked (extra UV zones): their files pass. */
  otherZoneTags: string[];
  /** Cards, flyers, postcards: `size` is the trim, the file must carry the bleed. */
  card?: { bleedCm: number; allowNoBleed: boolean };
  /** Whole-sheet postcards: the file prints at its real size when that is known, so one a little smaller than the sheet fits too. */
  realSize?: true;
  /** A postcard «Пакет файлов»: every file is one design, and only the first page of a PDF would print. */
  onePage?: true;
  /** What the size belongs to (item / snapshot / card size): an edit that keeps it keeps the old files. */
  key: string;
}

export type ArtworkProblemReason = "size" | "proportions" | "no_bleed" | "unreadable" | "low_dpi" | "pages";

export interface ArtworkProblem {
  fileName?: string;
  /** What the file must be: the print size; for cards the size with bleed. */
  needed: PrintSizeCm;
  /** The file's own size; null when only its proportions are known (pictures) or nothing is. */
  actual: PrintSizeCm | null;
  /** Absent on answers of the thermos-only rule: «size» when `actual` is set, else «proportions». */
  reason?: ArtworkProblemReason;
  /** Cards: the finished size the customer ordered. */
  trim?: PrintSizeCm;
  /** «low_dpi»: what the picture gives at the needed size, and the least we take. */
  dpi?: number;
  minDpi?: number;
  /** «pages»: how many the PDF has. */
  pages?: number;
}

/** A stored order line or a resolved new one, in the columns' own names. */
export interface LineArtworkSource {
  productType: string;
  uvLineData?: unknown;
  sublimationLineData?: unknown;
  businessCardLineData?: unknown;
  mugProductSnapshot?: unknown;
  notebookProductSnapshot?: unknown;
  penProductSnapshot?: unknown;
  /** «Набор»: the line's set data (`OrderLine.setData`). */
  setData?: unknown;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v != null && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const positive = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const sizeOf = (w: unknown, h: unknown): PrintSizeCm | null => {
  const widthCm = positive(w);
  const heightCm = positive(h);
  return widthCm && heightCm ? { widthCm, heightCm } : null;
};
const sizeKey = (s: PrintSizeCm): string => `${s.widthCm}x${s.heightCm}`;

function uvRule(data: unknown, setData: unknown): LineArtworkRule | null {
  const d = obj(data);
  if (!d || d.source !== "stock") return null;
  const zones = Array.isArray(d.zones) ? (d.zones as unknown[]).map(obj).filter((z): z is Obj => z != null) : [];
  const main = zones[0];
  const item = obj(d.item);
  const size = main ? sizeOf(main.widthCm, main.heightCm) : null;
  if (!main || !size) return null;
  const readySet = obj(setData) != null;
  // The card fixes the main print (`customSize` false); thermoses always had one size.
  if (!readySet && main.customSize === true && item?.categoryCode !== THERMOS_CATEGORY_CODE) return null;
  const rest = zones.slice(1);
  const tag = (z: Obj): string => uvZoneFilePaperType(String(z.id));
  const zoneSizes = readySet
    ? rest.flatMap((z) => {
        const s = sizeOf(z.widthCm, z.heightCm);
        return s ? [{ tag: tag(z), size: s }] : [];
      })
    : [];
  return {
    size,
    ...(zoneSizes.length ? { zoneSizes } : {}),
    otherZoneTags: readySet ? [] : rest.map(tag),
    key: `uv:${String(item?.itemId ?? item?.variantId ?? "")}:${readySet ? zones.map((z) => sizeKey(sizeOf(z.widthCm, z.heightCm) ?? size)).join(",") : sizeKey(size)}`,
  };
}

function snapshotRule(kind: "mug" | "notebook" | "pen", snapshot: unknown): LineArtworkRule | null {
  const s = obj(snapshot);
  if (!s || s.isOther === true || s.isFallback === true) return null;
  const fallback = kind === "mug" ? MUG_DEFAULT_PRINT : kind === "notebook" ? NOTEBOOK_DEFAULT_PRINT : null;
  const size = sizeOf(s.printWidthCm, s.printHeightCm) ?? (fallback ? { widthCm: fallback.widthCm, heightCm: fallback.heightCm } : null);
  if (!size) return null;
  return { size, otherZoneTags: [], key: `${kind}:${String(s.sku ?? s.id ?? "")}:${sizeKey(size)}` };
}

function sublimationRule(data: unknown): LineArtworkRule | null {
  const d = obj(data);
  if (!d || (d.source != null && d.source !== "stock")) return null;
  const item = obj(d.item);
  // Pillows: any picture is fitted to the A3 sheet (never cropped); puzzles, Christmas balls: a picture of other
  // proportions is cut to fill or fitted whole with white fields, and the customer is told
  // (`checkExactArtwork`). Their shape is free. A mouse pad's file is exact, as any other blank's.
  if (!item || takesAnyPicture(item.categoryCode as string | undefined)) return null;
  const ps = obj(d.printSize);
  const size = ps ? sizeOf(ps.widthCm, ps.heightCm) : null;
  if (!size) return null;
  return { size, otherZoneTags: [], key: `subl:${String(item.itemId ?? item.variantId ?? "")}:${sizeKey(size)}` };
}

/**
 * «Лист целиком» postcards: the client's own layout of the whole sheet, at its
 * real size in the middle (a PDF, a picture whose size is known), else — a
 * picture without one — fitted to the sheet (`wholeSheet.ts`; no bleed: the client cuts).
 */
export function wholeSheetArtworkRule(sheet: PrintSizeCm): LineArtworkRule {
  return { size: sheet, otherZoneTags: [], realSize: true, key: `postcard:sheet:${sizeKey(sheet)}` };
}

function sheetRule(productType: string, data: unknown): LineArtworkRule | null {
  if (!isSheetProductType(productType) || productType === "sticker_sheet") return null;
  const d = obj(data);
  if (!d) return null;
  const pc = obj(d.postcard);
  if (pc?.wholeSheet === true) {
    // The piece is the sheet (trim = sheet, no bleed).
    const sheet = sizeOf(d.cardTrimWidthCm, d.cardTrimHeightCm) ?? sizeOf(pc.sheetWidthCm, pc.sheetHeightCm) ?? sizeOf(d.cardWidthCm, d.cardHeightCm);
    return sheet ? wholeSheetArtworkRule(sheet) : null;
  }
  // A print-shop line is fitted (cover / contain) by the imposition.
  if (d.artworkFit != null) return null;
  const bleedCm =
    positive(d.bleedCm) ?? (productType === "business_card" ? BUSINESS_CARD_BLEED_CM : 0.2);
  const trim =
    sizeOf(d.cardTrimWidthCm, d.cardTrimHeightCm) ??
    (() => {
      const card = sizeOf(d.cardWidthCm, d.cardHeightCm);
      return card ? { widthCm: card.widthCm - 2 * bleedCm, heightCm: card.heightCm - 2 * bleedCm } : null;
    })();
  if (!trim || !(trim.widthCm > 0) || !(trim.heightCm > 0)) return null;
  const allowNoBleed = sheetProductConfig(productType).generatesMissingBleed;
  return { size: trim, otherZoneTags: [], card: { bleedCm, allowNoBleed }, ...(pc?.pack != null ? { onePage: true as const } : {}), key: `${productType}:${sizeKey(trim)}:${bleedCm}` };
}

/** The exact-size rule of a line; null when its files have no fixed size. */
export function lineArtworkRule(src: LineArtworkSource | null | undefined): LineArtworkRule | null {
  if (!src) return null;
  switch (src.productType) {
    case "uv_print":
      return uvRule(src.uvLineData, src.setData);
    case "mug":
      return snapshotRule("mug", src.mugProductSnapshot);
    case "notebook":
      return snapshotRule("notebook", src.notebookProductSnapshot);
    case "pen":
      return snapshotRule("pen", src.penProductSnapshot);
    case "sublimation_print":
      return sublimationRule(src.sublimationLineData);
    default:
      return sheetRule(src.productType, src.businessCardLineData);
  }
}

/** The size a file of the line must have; null = the file is not checked (another zone's). */
export function ruleSizeForFile(rule: LineArtworkRule, paperType: string | null | undefined): PrintSizeCm | null {
  if (paperType) {
    const zone = rule.zoneSizes?.find((z) => z.tag === paperType);
    if (zone) return zone.size;
    if (rule.otherZoneTags.includes(paperType)) return null;
  }
  return rule.size;
}

/** The file is checked against the rule (not a file of another, unchecked zone). */
export function ruleCoversFile(rule: LineArtworkRule, paperType: string | null | undefined): boolean {
  return ruleSizeForFile(rule, paperType) != null;
}

const turnedEither = (a: PrintSizeCm, b: PrintSizeCm, near: (x: number, y: number) => boolean): boolean =>
  (near(a.widthCm, b.widthCm) && near(a.heightCm, b.heightCm)) || (near(a.widthCm, b.heightCm) && near(a.heightCm, b.widthCm));

function sameProportions(w: number, h: number, size: PrintSizeCm): boolean {
  const want = size.widthCm / size.heightCm;
  const got = w / h;
  return Math.min(Math.abs(Math.log(got / want)), Math.abs(Math.log(got * want))) <= ASPECT_TOLERANCE;
}

const pageNear = (x: number, y: number): boolean => Math.abs(x - y) <= Math.max(PAGE_MIN_CM, y * PAGE_TOLERANCE);

export interface ArtworkCheckOptions {
  /** Customers (anvi.md, print.anvi.md guests and clients): a file whose size cannot be read is refused. */
  strict?: boolean;
  /** A picture of the right shape is refused under this resolution ({@link replacementMinDpi}); absent = any passes. */
  minDpi?: number;
}

/**
 * A new file for a line that already exists: ready layouts of mugs, notebooks
 * and pens need the resolution the order form asks for (`validateLayoutSize`,
 * owner 2026-12-21), or a refused file would come in by «Заменить файл».
 */
export function replacementMinDpi(productType: string): number | undefined {
  return productType === "mug" || productType === "notebook" || productType === "pen" ? LAYOUT_MIN_DPI : undefined;
}

/** The resolution a picture gives at this size (either way round), by the longer side: whole-pixel rounding matters least there. */
export function pictureDpiAt(widthPx: number, heightPx: number, size: PrintSizeCm): number {
  return Math.round((Math.max(widthPx, heightPx) * 2.54) / Math.max(size.widthCm, size.heightCm));
}

/**
 * What is wrong with the file for this size; null = it fits, or (staff, dealers)
 * its size cannot be told. `size` is the file's own zone size ({@link ruleSizeForFile}).
 */
export function artworkProblem(
  meta: FileMetaJson | null | undefined,
  size: PrintSizeCm,
  rule: Pick<LineArtworkRule, "card" | "realSize" | "onePage">,
  opts: ArtworkCheckOptions = {},
): ArtworkProblem | null {
  if (!meta || meta.metaStatus === "missing") return null;
  const unreadable = (): ArtworkProblem | null =>
    opts.strict ? { needed: rule.card ? cardFootprint(size, rule.card.bleedCm) : size, actual: null, reason: "unreadable" } : null;
  if (meta.metaStatus !== "ok") return unreadable();
  const px = meta.pixelWidth && meta.pixelHeight ? { w: meta.pixelWidth, h: meta.pixelHeight } : null;
  const page = !px && meta.widthMm && meta.heightMm ? { widthCm: meta.widthMm / 10, heightCm: meta.heightMm / 10 } : null;
  if (!px && !page) return unreadable();

  if (rule.onePage && (meta.pageCount ?? 1) > 1) return { needed: size, actual: null, reason: "pages", pages: meta.pageCount! };
  if (rule.card) {
    // A print PDF: its bleed lies around the trim box, in the media box.
    const withBleed: PrintSizeCm | null =
      page && meta.mediaWidthMm && meta.mediaHeightMm ? { widthCm: meta.mediaWidthMm / 10, heightCm: meta.mediaHeightMm / 10 } : null;
    const actual: PrintSizeCm = withBleed ?? page ?? { widthCm: (px!.w / CARD_RASTER_DPI) * 2.54, heightCm: (px!.h / CARD_RASTER_DPI) * 2.54 };
    const check = checkBusinessCardArtwork(actual, size, rule.card.bleedCm);
    if (check.ok || (check.issue === "no_bleed" && rule.card.allowNoBleed)) return null;
    return {
      needed: check.required,
      actual: page ? round2(actual) : null,
      reason: check.issue === "no_bleed" ? "no_bleed" : page || check.issue === "too_small" ? "size" : "proportions",
      trim: size,
    };
  }
  if (px) {
    if (rule.realSize && wholeSheetPictureSize(meta, size)) return null;
    if (!sameProportions(px.w, px.h, size)) return { needed: size, actual: null, reason: "proportions" };
    const dpi = pictureDpiAt(px.w, px.h, size);
    return opts.minDpi && dpi < opts.minDpi ? { needed: size, actual: null, reason: "low_dpi", dpi, minDpi: opts.minDpi } : null;
  }
  if (rule.realSize) {
    return printsAtRealSize(page!, size) ? null : { needed: size, actual: round2(page!), reason: "size" };
  }
  return turnedEither(page!, size, pageNear) ? null : { needed: size, actual: round2(page!), reason: "size" };
}

function cardFootprint(trim: PrintSizeCm, bleedCm: number): PrintSizeCm {
  const f = sheetFootprintFromTrim(trim.widthCm, trim.heightCm, bleedCm);
  return { widthCm: f.cardWidthCm, heightCm: f.cardHeightCm };
}

const round2 = (s: PrintSizeCm): PrintSizeCm => ({ widthCm: Math.round(s.widthCm * 100) / 100, heightCm: Math.round(s.heightCm * 100) / 100 });

/** «Нужен макет 21 × 9,6 см, а этот — 10 × 5 см» and its variants. */
export function artworkProblemText(problem: ArtworkProblem, text: FileMetaText, locale: string): string {
  const num = (n: number): string => n.toLocaleString(locale, { maximumFractionDigits: 2 });
  const cm = (s: PrintSizeCm): string => `${num(s.widthCm)} × ${num(s.heightCm)} ${text.cm}`;
  const reason: ArtworkProblemReason = problem.reason ?? (problem.actual ? "size" : "proportions");
  if (reason === "unreadable") return text.check.unreadable(cm(problem.needed));
  if (reason === "low_dpi") return text.check.exactLowDpi(cm(problem.needed), problem.minDpi ?? 0, problem.dpi ?? 0);
  if (reason === "pages") return text.check.onePage(problem.pages ?? 2);
  if (reason === "no_bleed") return text.check.exactBleed(cm(problem.needed), cm(problem.trim ?? problem.needed));
  return problem.actual ? text.check.exactSize(cm(problem.needed), cm(problem.actual)) : text.check.exactProportions(cm(problem.needed));
}

/** The browser's side of the server's refusal. */
export class ArtworkSizeError extends Error {
  readonly code = ARTWORK_SIZE_CODE;
  constructor(readonly problem: ArtworkProblem) {
    super(ARTWORK_SIZE_CODE);
    this.name = "ArtworkSizeError";
  }
}

/** Reads the refusal out of an API answer (`{ code, artwork }`); null for any other answer. */
export function artworkProblemOf(body: unknown): ArtworkProblem | null {
  const b = obj(body) as { code?: unknown; artwork?: ArtworkProblem } | null;
  return (b?.code === ARTWORK_SIZE_CODE || b?.code === LEGACY_THERMOS_ARTWORK_SIZE_CODE) && b.artwork?.needed ? b.artwork : null;
}

/** «file.pdf: Нужен макет …» for a failed submit; null for another error. */
export function artworkErrorText(error: unknown, text: FileMetaText, locale: string): string | null {
  const problem = error instanceof ArtworkSizeError ? error.problem : artworkProblemOf((error as { body?: unknown } | null)?.body);
  if (!problem) return null;
  const line = artworkProblemText(problem, text, locale);
  return problem.fileName ? `${problem.fileName}: ${line}` : line;
}

/**
 * The same rule while a UV line is filled in (order wizard): the card's fixed
 * print area, or a thermos' typed size; extra zones are not checked.
 */
export function uvDraftArtworkRule(
  draft: { source: string; variantId: string | null; zones: readonly { id: string; widthStr: string; heightStr: string }[] } | null | undefined,
  items: readonly { id: string; categoryCode: string; printArea: PrintSizeCm | null }[],
): LineArtworkRule | null {
  const main = draft?.zones[0];
  if (!draft || draft.source !== "stock" || !main) return null;
  const item = items.find((i) => i.id === draft.variantId);
  if (!item) return null;
  const size = item.printArea ?? (item.categoryCode === THERMOS_CATEGORY_CODE ? typedSize(main.widthStr, main.heightStr) : null);
  if (!size) return null;
  return { size, otherZoneTags: draft.zones.slice(1).map((z) => uvZoneFilePaperType(z.id)), key: `uv:${item.id}:${sizeKey(size)}` };
}

/** A sublimation stock line being filled in: the card's print area (not pillows, puzzles, Christmas balls). */
export function sublimationDraftArtworkRule(
  draft: { source?: string; variantId: string | null } | null | undefined,
  items: readonly { id: string; categoryCode: string; printArea: PrintSizeCm | null }[],
): LineArtworkRule | null {
  if (!draft || (draft.source != null && draft.source !== "stock")) return null;
  const item = items.find((i) => i.id === draft.variantId);
  if (!item?.printArea || takesAnyPicture(item.categoryCode)) return null;
  return { size: item.printArea, otherZoneTags: [], key: `subl:${item.id}:${sizeKey(item.printArea)}` };
}

function typedSize(w: string, h: string): PrintSizeCm | null {
  const n = (s: string): number => Number.parseFloat(s.trim().replace(",", "."));
  return sizeOf(n(w), n(h));
}
