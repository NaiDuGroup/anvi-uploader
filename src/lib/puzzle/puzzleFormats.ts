import type { PuzzleShape } from "./puzzleShape";

/**
 * The formats of the photo puzzle as the customer picks them (anvi.md product
 * page, the Studio, the walk-in /puzzle): a card per format with its name,
 * size, pieces and price. Pure.
 */

/** «Inimă 24 × 20 cm, 52 piese» → the name «Inimă», then «24 × 20 cm» and «52 piese»; a label without a name is all size. */
export function puzzleFormatLabel(label: string): { name: string; size: string; pieces: string } {
  const m = /^([^\d]*?)\s*(\d.*)$/.exec(label.trim());
  const name: string = (m?.[1] ?? label).trim();
  const rest: string = m?.[2] ?? "";
  // «40,5» has no space after its comma: the comma before the pieces does.
  const cut: number = rest.search(/,\s+/);
  return cut < 0 ? { name, size: rest, pieces: "" } : { name, size: rest.slice(0, cut), pieces: rest.slice(cut).replace(/^,\s+/, "") };
}

/** One card of the format picker. */
export interface PuzzleFormatChoice {
  key: string;
  label: string;
  /** The blank (cm), for the drawn outline at its real proportions and size. */
  blankCm?: { widthCm: number; heightCm: number } | null;
  shape?: PuzzleShape | null;
  /** Formatted price, or null when it is not shown. */
  price: string | null;
  disabled?: boolean;
  /** Accessible name of a disabled card («… — not in stock»). */
  disabledLabel?: string;
}
