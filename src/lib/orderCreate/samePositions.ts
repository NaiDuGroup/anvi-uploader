import { sheetLineRunUnchanged } from "@/lib/businessCard/keepStoredSheetLinePricing";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import type { BusinessCardLineData } from "@/lib/businessCard/types";
import { CUSTOM_ITEM_PRODUCT_TYPE, parseCustomItemLineData } from "@/lib/customItem";
import { parseOrderLineSetData } from "@/lib/giftSet/giftSet";
import { parseLargeFormatLineData } from "@/lib/largeFormat/parseLargeFormatLineData";
import { notebookLineTwoSided, notebookSideFromPaperType } from "@/lib/notebook/notebookSides";
import { lineSpecKey, type LineSpecSource } from "@/lib/orderLines/lineSpecKey";
import { parseStockItemLineData, STOCK_ITEM_PRODUCT_TYPE } from "@/lib/stockItem/stockItem";
import { isSheetProductType } from "@/lib/sheetProduct/sheetProductConfig";

/**
 * Does a dealer's edit leave the order's positions as they were — the same
 * items, sizes, quantities, number of files and copies? Then the price the
 * studio gave the order stays (`dealerOrderModify.ts`). A replaced artwork,
 * another text on a mug, the notes and the urgency are no change; neither are
 * catalog prices that moved since.
 *
 * Lines are compared as a set, not by id: a replaced artwork comes back as a
 * new line, and one stored line of several files as a line per file.
 * Anything not recognised counts as changed: the order is then priced anew.
 * Pure (unit-tested).
 */
export interface PositionLine extends LineSpecSource {
  files: readonly (LineSpecSource["files"][number] & { copies: number })[];
  businessCardLineData?: unknown;
  setData?: unknown;
}

const list = (values: readonly (string | number)[]): string => [...values].map(String).sort().join(",");

/** «Набор»: which set, how many, and what of it the line is. */
function setKey(raw: unknown): string {
  const d = parseOrderLineSetData(raw);
  return d ? [d.templateId, d.role, d.quantity, d.zoneId ?? "", d.readyVariantId ?? ""].join("/") : "";
}

/** One entry per thing sold: a line, or each file of a line that may come back split by file. */
function positionKeys(line: PositionLine): string[] {
  const set = setKey(line.setData);
  const { spec, qty } = lineSpecKey(line);
  const whole = (files: string): string[] => [JSON.stringify([spec, qty, files, set])];
  switch (line.productType) {
    case "notebook":
      if (notebookLineTwoSided(line.files)) {
        return whole(list(line.files.map((f) => `${notebookSideFromPaperType(f.paperType) ?? ""}:${f.copies}`)));
      }
    // falls through
    case "mug":
    case "pen":
    case "paper_print":
      return line.files.map((f) => JSON.stringify([lineSpecKey({ ...line, files: [f] }).spec, f.copies, set]));
    case "large_format_print": {
      // One file: its pieces are the line's quantity, whatever its copies say.
      const copies = line.files.length === 1 ? [qty ?? line.files[0]!.copies] : line.files.map((f) => f.copies);
      return parseLargeFormatLineData(line.largeFormatLineData)?.contourCut != null
        ? whole(list(copies))
        : copies.map((n) => JSON.stringify([spec, n, set]));
    }
    case CUSTOM_ITEM_PRODUCT_TYPE:
      // The studio priced it by its name and comment (the size is written there);
      // the artwork often comes only later.
      return whole(parseCustomItemLineData(line.customItemData)?.comment ?? "");
    case STOCK_ITEM_PRODUCT_TYPE:
      return whole(parseStockItemLineData(line.stockItemData)?.comment ?? "");
    default:
      // The pieces are on the line; copies of its files only repeat them.
      return whole(String(line.files.length));
  }
}

function sameSheetLine(next: PositionLine, prev: PositionLine): boolean {
  if (next.productType !== prev.productType || next.files.length !== prev.files.length) return false;
  if (setKey(next.setData) !== setKey(prev.setData)) return false;
  const a: BusinessCardLineData | null = parseBusinessCardLineData(next.businessCardLineData);
  const b: BusinessCardLineData | null = parseBusinessCardLineData(prev.businessCardLineData);
  if (!a || !b) return false;
  // A pack: how many of each design. Otherwise the run is on the line.
  const pack = a.stickerSheet?.pooled === true || a.postcard?.pack != null;
  if (pack && list(next.files.map((f) => f.copies)) !== list(prev.files.map((f) => f.copies))) return false;
  // The tier is no position: a dealer's edit always sends «dealer».
  return sheetLineRunUnchanged(a, { ...b, customerType: a.customerType });
}

export function samePositions(next: readonly PositionLine[], prev: readonly PositionLine[]): boolean {
  const isSheet = (l: PositionLine): boolean => isSheetProductType(l.productType);
  const keys = (lines: readonly PositionLine[]): string =>
    JSON.stringify(lines.filter((l) => !isSheet(l)).flatMap(positionKeys).sort());
  if (keys(next) !== keys(prev)) return false;
  const left = prev.filter(isSheet);
  const sheets = next.filter(isSheet);
  if (sheets.length !== left.length) return false;
  return sheets.every((l) => {
    const i = left.findIndex((p) => sameSheetLine(l, p));
    if (i < 0) return false;
    left.splice(i, 1);
    return true;
  });
}
