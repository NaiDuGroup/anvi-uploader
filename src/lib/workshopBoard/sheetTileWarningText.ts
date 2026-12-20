/**
 * A sheet warning (`SheetTileWarning`) in the operator's words: what will
 * happen to the print, named before the download. Pure.
 */

import type { PillowsDictionary } from "@/lib/i18n/pillows/types";
import { sizeNumbersText } from "@/lib/sublimation/flatSheet";
import type { SheetTileWarning } from "./runSheetSectionBatch";

/** How far a letterboxed file is off, and where its white fields go. */
export function letterboxFields(
  aspectRatio: number,
  printSize: { widthCm: number; heightCm: number },
): { pct: number; fields: "ends" | "edges" } {
  const target = printSize.widthCm / printSize.heightCm;
  const off = Math.max(aspectRatio, target) / Math.min(aspectRatio, target) - 1;
  // Narrower than the wrap: fields at its ends (the seam); wider: above and below.
  return { pct: Math.max(1, Math.round(off * 100)), fields: aspectRatio < target ? "ends" : "edges" };
}

export function sheetTileWarningText(w: SheetTileWarning, run: PillowsDictionary["run"], locale: string): string {
  const size: string | null = w.printSize ? `${sizeNumbersText(w.printSize, locale)} ${locale === "ru" ? "см" : "cm"}` : null;
  if (w.kind === "turned") return run.warningTurned(size, w.direction ?? "ccw");
  const { pct, fields } =
    w.printSize && w.aspectRatio ? letterboxFields(w.aspectRatio, w.printSize) : { pct: 0, fields: "edges" as const };
  return run.warningLetterbox(size, pct, fields);
}
