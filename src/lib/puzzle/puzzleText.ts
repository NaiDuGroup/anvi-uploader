/** Puzzle sizes and picture warnings in words (order form, board, dialog). Pure. */

import type { FileMetaJson } from "@/lib/files/fileMetaFormat";
import { puzzlesDict, type PuzzlesDictionary } from "@/lib/i18n/puzzles";
import { sizeNumbersText, type SizeCm } from "@/lib/sublimation/flatSheet";
import { checkExactArtwork } from "./puzzleArtwork";

type Px = Pick<FileMetaJson, "pixelWidth" | "pixelHeight"> | null | undefined;

export const puzzleCmText = (size: SizeCm, locale: string): string =>
  `${sizeNumbersText(size, locale)} ${locale === "ru" ? "см" : "cm"}`;

/** «пазл 29 × 40,5 см, файл 29,6 × 41,1 см» in the UI language. */
export function puzzleSizesText(blank: SizeCm | null | undefined, file: SizeCm, locale: string): string {
  return puzzlesDict(locale).sizes(blank ? puzzleCmText(blank, locale) : null, puzzleCmText(file, locale));
}

/** What is wrong with a picture for this print file, in words; empty = fine or not known. */
export function puzzleArtworkTexts(meta: Px, printSize: SizeCm, p: PuzzlesDictionary, locale: string): string[] {
  const check = checkExactArtwork({ width: meta?.pixelWidth ?? 0, height: meta?.pixelHeight ?? 0 }, printSize);
  if (!check) return [];
  const out: string[] = [];
  if (check.turned) out.push(p.artwork.turned);
  if (check.fit === "cover") {
    const pct: string = (Math.max(1, Math.round(check.crop * 100))).toLocaleString(locale);
    out.push(p.artwork.cropped(puzzleCmText(printSize, locale), pct));
  }
  if (check.fit === "contain") out.push(p.artwork.ratioOff(puzzleCmText(printSize, locale)));
  if (check.lowRes) out.push(p.artwork.lowRes(check.dpi, puzzleCmText(check.printedCm, locale)));
  return out;
}
