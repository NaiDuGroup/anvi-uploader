/**
 * The Ricoh sheet PDFs (flyers, postcards, business cards, the A5 booklet)
 * share one page convention: a portrait sheet is laid landscape, turned 90°
 * clockwise (top of the sheet → right edge of the page), every page of the
 * file alike so duplex registration is unchanged. The printer prints these
 * files with the settings the workshop already uses for A5 flyers.
 */

/** `cm` operands that map portrait sheet space (pt, bottom-left origin) onto the landscape page. */
export function landscapeTurnMatrix(portraitWidthPt: number): [number, number, number, number, number, number] {
  return [0, -1, 1, 0, 0, portraitWidthPt];
}

/** Helvetica (WinAnsi) only: anything outside printable ASCII becomes «?». */
export function asciiSlug(text: string): string {
  return text.replace(/[^\x20-\x7e]/g, "?");
}
