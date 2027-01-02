import type { PaperType } from "@/app/admin/_lib/constants";
import { PAPER_OPTIONS } from "@/app/admin/_lib/constants";
import type { SlotPaperPrint } from "@/app/admin/_components/AdminPaperRowFields";
import { businessCardFaces } from "@/lib/businessCard/businessCardConstants";
import { isSheetProductType } from "@/lib/sheetProduct/sheetProductConfig";
import { SUBLIMATION_SIDES } from "@/lib/sublimation/sublimationConstants";
import { NOTEBOOK_SIDES, notebookLineTwoSided } from "@/lib/notebook/notebookSides";
import { parseSublimationLineData } from "@/lib/sublimation/parseSublimationLineData";
import type { PhotoMagnet } from "@/lib/shop/photoLineRecord";
import { polaroidLook, shopPhotoSize } from "@/lib/storefront/printPrices";
import { zoneFileTagFor } from "./zoneFiles";
import { parseDtfLineData } from "@/lib/dtf/parseDtfLineData";
import { parseUvLineData } from "@/lib/uv/parseUvLineData";
import { naturalCompare } from "./lfBulkFiles";
import { stickerNaturalCompare } from "@/lib/stickerSheet/stickerSheetFiles";

/**
 * Zones whose files ride on one wizard row when a stored line comes back
 * (edit, «Повторить заказ»): the DTF / UV line's own zones, the two sides of
 * a two-sided sublimation line, the two covers of a two-sided notebook. Empty for every
 * other line — and for a «Набор» line: a ready gift set keeps one row per
 * print place (its files are the set's zones, each its own row).
 */
export function wizardLineZoneIds(line: {
  productType: string;
  setGroupId?: string | null;
  dtfLineData?: unknown;
  uvLineData?: unknown;
  sublimationLineData?: unknown;
  /** Notebook: a back cover file (`notebook:back`) makes the line two-sided. */
  files?: readonly { paperType: string | null }[];
}): string[] {
  if (line.setGroupId) return [];
  if (line.productType === "notebook") return notebookLineTwoSided(line.files ?? []) ? [...NOTEBOOK_SIDES] : [];
  if (line.productType === "dtf_apparel") return parseDtfLineData(line.dtfLineData)?.zones.map((z) => z.id) ?? [];
  if (line.productType === "uv_print") return parseUvLineData(line.uvLineData)?.zones.map((z) => z.id) ?? [];
  if (line.productType === "sublimation_print") {
    return parseSublimationLineData(line.sublimationLineData)?.sides === 2 ? [...SUBLIMATION_SIDES] : [];
  }
  return [];
}

/**
 * Which stored files of one order line become their own wizard row.
 *
 * Normally that is every file. Two exceptions keep a multi-file line as one row:
 * - a double-sided business-card run: both faces are imposed on the same
 *   sheet, so the reverse is carried alongside the front;
 * - DTF on apparel / UV with `zoneIds` (the line's zones, {@link wizardLineZoneIds}):
 *   one item with a print per zone, so the zone files ride on the row
 *   (`zoneFiles`) instead of each becoming an item of its own. The row file is
 *   the one tagged to the first zone (else the first file). Extra files of a
 *   zone that already has one — or untagged files once every zone has a file —
 *   stay separate rows;
 * - a large-format line that opens as a «Пакет файлов» ({@link lfPackLineIds}):
 *   one row holding every file (`lfBatchFiles`, natural name order);
 * - a pooled sticker line («Наклейки на листе» · «Пакет файлов», even with
 *   one file): one row holding every file with its copies (`lfBatchFiles`,
 *   print order).
 */
export function wizardRowFilesForLine<
  T extends { id: string; paperType: string | null; fileName?: string },
>(
  productType: string,
  files: readonly T[],
  opts: {
    zoneIds?: readonly string[];
    /** Large format: the line opens as a «Пакет файлов» (all files one row); see {@link lfPackLineIds}. */
    lfFileBatch?: boolean;
    /** Sticker sheet: the line is pooled (`stickerSheet.pooled`). */
    stickerPooled?: boolean;
  } = {},
): {
  rowFiles: T[];
  businessCardBack: T | null;
  /** DTF / UV: files of the other zones, in zone order. */
  zoneFiles?: { zoneId: string; file: T }[];
  /** DTF / UV: zone the row's own file prints in. */
  rowZoneId?: string | null;
  /** Large-format / pooled sticker «Пакет файлов»: every file of the line (the row file is the first). */
  lfBatchFiles?: T[];
} {
  const zoneIds: readonly string[] = opts.zoneIds ?? [];
  const zoneIdOf = zoneFileTagFor(productType)?.zoneIdOf ?? null;
  if (zoneIdOf && zoneIds.length > 0 && files.length > 0) {
    return zoneRowFiles(files, zoneIds, zoneIdOf);
  }
  if (productType === "large_format_print" && opts.lfFileBatch && files.length > 1) {
    const sorted = [...files].sort((a, b) => naturalCompare(a.fileName ?? "", b.fileName ?? ""));
    return { rowFiles: [sorted[0]!], businessCardBack: null, lfBatchFiles: sorted };
  }
  if (productType === "sticker_sheet" && opts.stickerPooled && files.length > 0) {
    const sorted = [...files].sort((a, b) => stickerNaturalCompare(a.fileName ?? "", b.fileName ?? "") || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return { rowFiles: [sorted[0]!], businessCardBack: null, lfBatchFiles: sorted };
  }
  if (!isSheetProductType(productType)) {
    return { rowFiles: [...files], businessCardBack: null };
  }
  const { front, back } = businessCardFaces(files);
  return {
    rowFiles: front != null ? [front] : [],
    businessCardBack: back,
  };
}

function zoneRowFiles<T extends { id: string; paperType: string | null }>(
  files: readonly T[],
  zoneIds: readonly string[],
  zoneIdOf: (paperType: string | null) => string | null,
): { rowFiles: T[]; businessCardBack: null; zoneFiles: { zoneId: string; file: T }[]; rowZoneId: string } {
  const known = (f: T): string | null => {
    const z = zoneIdOf(f.paperType);
    return z && zoneIds.includes(z) ? z : null;
  };
  const rowFile: T = files.find((f) => known(f) === zoneIds[0]) ?? files[0]!;
  const rowZoneId: string = known(rowFile) ?? zoneIds[0]!;
  const byZone = new Map<string, T>();
  const leftovers: T[] = [];
  for (const f of files) {
    if (f === rowFile) continue;
    const z = known(f);
    if (z && z !== rowZoneId && !byZone.has(z)) byZone.set(z, f);
    else leftovers.push(f);
  }
  // Untagged / unknown-zone files fill zones still without a file, in zone order.
  const separate: T[] = [];
  for (const f of leftovers) {
    const free = zoneIds.find((z) => z !== rowZoneId && !byZone.has(z));
    if (free && known(f) == null) byZone.set(free, f);
    else separate.push(f);
  }
  return {
    rowFiles: [rowFile, ...separate],
    businessCardBack: null,
    zoneFiles: zoneIds.flatMap((zoneId) => {
      const file = byZone.get(zoneId);
      return file ? [{ zoneId, file }] : [];
    }),
    rowZoneId,
  };
}

/** Paper settings of a «Фотомагнит» row: the photo's size, always in colour. */
export function magnetPaperPrint(magnet: PhotoMagnet): SlotPaperPrint {
  const size = shopPhotoSize(magnet.size)!;
  return {
    color: "color",
    paperType: "other",
    customWidth: String(size.widthCm),
    customHeight: String(size.heightCm),
    pageCount: undefined,
    magnet: { size: magnet.size, finish: magnet.finish, ...polaroidLook(magnet.size, magnet) },
  };
}

/** Restore admin paper row state from stored `File` row on an order line. */
export function paperPrintFromStoredFile(f: {
  paperType: string | null;
  color: string;
  pageCount: number | null;
}, magnet: PhotoMagnet | null = null): SlotPaperPrint {
  if (magnet) return magnetPaperPrint(magnet);
  const raw = f.paperType ?? "A4";
  if (raw.startsWith("other:")) {
    const rest = raw.slice(6);
    const [w, h] = rest.split("x");
    return {
      color: f.color === "color" ? "color" : "bw",
      paperType: "other",
      customWidth: w?.trim() ?? "",
      customHeight: h?.trim() ?? "",
      pageCount: f.pageCount ?? undefined,
    };
  }
  const pt = PAPER_OPTIONS.includes(raw as PaperType)
    ? (raw as PaperType)
    : "A4";
  return {
    color: f.color === "color" ? "color" : "bw",
    paperType: pt,
    customWidth: "",
    customHeight: "",
    pageCount: f.pageCount ?? undefined,
  };
}

/**
 * A stored large-format line is a «Пакет файлов»: several files, each printed
 * once, quantity = number of files. (Older orders could hold a multi-file
 * large-format line with other copies; those keep one row per file.)
 */
export function isLfFileBatchLine(
  productType: string,
  quantity: number | null | undefined,
  files: readonly { copies: number }[],
): boolean {
  return (
    productType === "large_format_print" &&
    files.length > 1 &&
    quantity === files.length &&
    files.every((f) => f.copies === 1)
  );
}

/** «Резка по контуру»: a stored line of up to this many files opens as one row per file, also when each has 1 copy. */
export const LF_CUT_ROWS_MAX_FILES = 10;

/** What {@link lfPackLineIds} needs to know of a line of the opened order. */
export interface LfPackLine {
  id: string;
  productType: string;
  quantity: number | null | undefined;
  files: readonly { copies: number }[];
  /** «Резка по контуру». */
  cut: boolean;
  /**
   * Cut line: its rows would not be one line again (a «ручная цена» of the
   * whole line, a size preset, the buyer's price of a storefront line).
   */
  keepWhole: boolean;
  /** Rows the line takes when it is not a pack. */
  rows: number;
}

/**
 * The large-format lines of an opened order that come back as ONE «Пакет
 * файлов» row, the others as one row per file:
 * - not cut: a stored pack ({@link isLfFileBatchLine}), as it was made;
 * - «Резка по контуру»: up to {@link LF_CUT_ROWS_MAX_FILES} files are rows of
 *   one line (`lfCutMergeRows.ts`), so a file can be removed, get its own
 *   copies, and a new one joins them; more files of one copy each stay a pack.
 *   So does a line that has to be kept whole, and one whose rows would take the
 *   order over `maxRows`.
 */
export function lfPackLineIds(lines: readonly LfPackLine[], maxRows: number): Set<string> {
  const packs = new Set<string>();
  /** Cut lines that may open as rows, while there is room for them. */
  const splittable: LfPackLine[] = [];
  let rows = 0;
  for (const l of lines) {
    const several: boolean = l.productType === "large_format_print" && l.files.length > 1;
    if (!several || (!l.cut && !isLfFileBatchLine(l.productType, l.quantity, l.files))) {
      rows += l.rows;
      continue;
    }
    packs.add(l.id);
    rows += 1;
    const large: boolean = l.files.length > LF_CUT_ROWS_MAX_FILES && l.files.every((f) => f.copies === 1);
    if (l.cut && !l.keepWhole && !large) splittable.push(l);
  }
  for (const l of splittable) {
    if (rows - 1 + l.files.length > maxRows) continue;
    packs.delete(l.id);
    rows += l.files.length - 1;
  }
  return packs;
}

/**
 * Copies of a large-format row loaded from a stored line: the line quantity —
 * except a «Резка по контуру» line with several artworks (one sticker run,
 * one row per file): each row takes its file's own copies (A 60, B 40 of a
 * 100-piece line), and the wizard sends the rows as one line again.
 */
export function lfHydratedRowCopies(
  line: { quantity: number; contourCut?: unknown },
  fileCopies: number,
  rowCount: number,
): number {
  return line.contourCut != null && rowCount > 1 ? fileCopies : line.quantity;
}

/** More photos of one line than this open as one row of the wizard. */
const PHOTO_ROWS_MAX = 10;

/**
 * Paper lines of many files that are printed alike (photos of a walk-in
 * upload) open as ONE row: with a row per file 120 photos would not fit the
 * wizard. Every line of several files does when the order would not fit even so.
 * `canBeOne`: what else the files must have in common.
 */
export function photoPackLineIds<L extends { id: string; productType: string; files: readonly { color: string; paperType: string | null }[] }>(
  lines: readonly L[],
  maxRows: number,
  canBeOne: (line: L) => boolean = () => true,
): ReadonlySet<string> {
  const alike = lines.filter(
    (l) => l.productType === "paper_print" && l.files.length > 1 && l.files.every((f) => f.paperType === l.files[0]!.paperType && f.color === l.files[0]!.color) && canBeOne(l),
  );
  const long = alike.filter((l) => l.files.length > PHOTO_ROWS_MAX);
  const longIds = new Set(long.map((l) => l.id));
  const rows: number = lines.reduce((n, l) => n + (longIds.has(l.id) ? 1 : Math.max(1, l.files.length)), 0);
  return rows > maxRows ? new Set(alike.map((l) => l.id)) : longIds;
}
