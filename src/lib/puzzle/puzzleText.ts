/** Puzzle sizes and picture warnings in words (order form, board, dialog). Pure. */

import type { FileMetaJson } from "@/lib/files/fileMetaFormat";
import { exactSheetDict, type PuzzlesDictionary } from "@/lib/i18n/puzzles";
import { artworkProblem } from "@/lib/files/lineArtwork";
import { exactFlatSheetCategoryCode, sizeNumbersText, takesAnyPicture, type ExactFlatSheetKind, type SizeCm } from "@/lib/sublimation/flatSheet";
import { checkExactArtwork, type ExactArtworkCheck, type ExactArtworkOptions } from "./puzzleArtwork";

type Px = Pick<FileMetaJson, "pixelWidth" | "pixelHeight"> | null | undefined;

export const puzzleCmText = (size: SizeCm, locale: string): string =>
  `${sizeNumbersText(size, locale)} ${locale === "ru" ? "см" : "cm"}`;

/** The blank in words: a Christmas ball's round insert is «Ø 5 см». */
function blankText(blank: SizeCm, locale: string, kind: ExactFlatSheetKind): string {
  if (kind === "xmas_ball" && blank.widthCm === blank.heightCm) {
    return `Ø ${blank.widthCm.toLocaleString(locale === "en" ? "en-GB" : locale, { maximumFractionDigits: 2 })} ${locale === "ru" ? "см" : "cm"}`;
  }
  return puzzleCmText(blank, locale);
}

/** «пазл 29 × 40,5 см, файл 29,6 × 41,1 см» / «вставка Ø 5 см, файл 5,4 × 5,4 см» in the UI language. */
export function puzzleSizesText(
  blank: SizeCm | null | undefined,
  file: SizeCm,
  locale: string,
  kind: ExactFlatSheetKind = "puzzle",
): string {
  return exactSheetDict(kind, locale).sizes(blank ? blankText(blank, locale, kind) : null, puzzleCmText(file, locale));
}

function croppedText(check: ExactArtworkCheck, printSize: SizeCm, p: PuzzlesDictionary, locale: string): string {
  const pct: string = Math.max(1, Math.round(check.crop * 100)).toLocaleString(locale);
  return p.artwork.cropped(puzzleCmText(printSize, locale), pct);
}

/**
 * What is wrong with a picture for this print file, in words; empty = fine or
 * not known. `opts`: as the sheets place it (a heart is never turned).
 */
export function puzzleArtworkTexts(
  meta: Px,
  printSize: SizeCm,
  p: PuzzlesDictionary,
  locale: string,
  opts: ExactArtworkOptions = {},
): string[] {
  const check = checkExactArtwork({ width: meta?.pixelWidth ?? 0, height: meta?.pixelHeight ?? 0 }, printSize, opts);
  if (!check) return [];
  const out: string[] = [];
  if (check.turned) out.push(p.artwork.turned);
  if (check.fit === "cover") out.push(croppedText(check, printSize, p, locale));
  if (check.fit === "contain") out.push(p.artwork.ratioOff(puzzleCmText(printSize, locale)));
  if (check.lowRes) out.push(p.artwork.lowRes(check.dpi, puzzleCmText(check.printedCm, locale)));
  return out;
}

/**
 * The notes of the order form. A product with an exact file (mouse pads) has its
 * size and resolution said under the file name already, so here only what that
 * rule leaves unsaid: the picture is turned, and a file it lets through whose
 * proportions are slightly off loses its edge on the sheet.
 */
export function orderFormArtworkTexts(
  meta: FileMetaJson | null | undefined,
  printSize: SizeCm,
  p: PuzzlesDictionary,
  locale: string,
  opts: ExactArtworkOptions = {},
): string[] {
  const texts = puzzleArtworkTexts(meta, printSize, p, locale, opts);
  if (takesAnyPicture(exactFlatSheetCategoryCode(opts.kind ?? "puzzle"))) return texts;
  const passes: boolean = artworkProblem(meta, printSize, {}) == null;
  const check = checkExactArtwork({ width: meta?.pixelWidth ?? 0, height: meta?.pixelHeight ?? 0 }, printSize, opts);
  const said = new Set<string>([p.artwork.turned]);
  if (passes && check?.fit === "cover") said.add(croppedText(check, printSize, p, locale));
  return texts.filter((x) => said.has(x));
}
