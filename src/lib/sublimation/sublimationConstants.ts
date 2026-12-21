/** `StockCategory.printMethods` entry that makes a category printable with sublimation. */
export const SUBLIMATION_PRINT_METHOD = "sublimation";

/** `OrderLine.productType` of sublimation lines. */
export const SUBLIMATION_PRODUCT_TYPE = "sublimation_print";

/** Category of the mug blanks; the «Кружка» product writes off Epson consumables by its norm. */
export const MUGS_CATEGORY_CODE = "mugs";

/** Category of the pillow covers: square artwork on A3 sheets (`src/lib/pillow`). */
export const PILLOWS_CATEGORY_CODE = "pillows";

/** Category of the puzzle blanks: print file = blank + bleed, laid at its size on A3 / A3+ sheets (`flatSheet.ts`). */
export const PUZZLES_CATEGORY_CODE = "puzzles";

/**
 * Category of the photo Christmas balls (INPRINT, plastic 8 cm, round insert Ø 50 mm):
 * print file = insert + 2 mm bleed, laid at its size on A4 sheets, like puzzles (`flatSheet.ts`).
 * Not the `christmas` category: that one is UV (Stamina).
 */
export const XMAS_BALLS_CATEGORY_CODE = "xmas_balls";

/**
 * Category of the mouse pads (23,5 × 19,5 cm): print file = pad + 2,5 mm bleed = 24 × 20 cm,
 * laid at its size on A4 / A3 sheets, like puzzles (`flatSheet.ts`).
 */
export const MOUSE_PADS_CATEGORY_CODE = "mouse_pads";

export const SUBLIMATION_MAX_PIECES = 5000;

/**
 * Artwork files of a one-sided sublimation line carry this `File.paperType`
 * (no print zones: the whole transfer goes on the blank).
 */
export const SUBLIMATION_FILE_PAPER_TYPE = "sublimation";

/** Printed sides of a two-sided line («печать на второй стороне»), in print order. */
export const SUBLIMATION_SIDES = ["front", "back"] as const;
export type SublimationSide = (typeof SUBLIMATION_SIDES)[number];

/** Two-sided lines: each file names its side, `sublimation:front` / `sublimation:back` (like `dtf:<zone>`). */
const SUBLIMATION_SIDE_FILE_PREFIX = `${SUBLIMATION_FILE_PAPER_TYPE}:`;

export function sublimationSideFilePaperType(side: string): string {
  return `${SUBLIMATION_SIDE_FILE_PREFIX}${side}`;
}

export function sublimationSideFromPaperType(paperType: string | null | undefined): SublimationSide | null {
  return SUBLIMATION_SIDES.find((s) => paperType === sublimationSideFilePaperType(s)) ?? null;
}

export function isSublimationFilePaperType(paperType: string | null | undefined): boolean {
  return paperType === SUBLIMATION_FILE_PAPER_TYPE || sublimationSideFromPaperType(paperType) != null;
}

/** Who supplies the item for a sublimation line: a stock blank or the client's own item. */
export const SUBLIMATION_ITEM_SOURCES = ["stock", "client"] as const;
export type SublimationItemSource = (typeof SUBLIMATION_ITEM_SOURCES)[number];

export const SUBLIMATION_MAX_DESCRIPTION = 200;
export const SUBLIMATION_MAX_NOTES = 500;
/** Largest print side on a client's item (cm). */
export const SUBLIMATION_MAX_SIZE_CM = 200;
