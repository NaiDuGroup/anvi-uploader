import { isBoardSectionKey, type BoardSectionKey } from "./types";

/**
 * Reads the board's saved section filter. `current` is the comma list stored
 * under the current key; `legacy` the one saved before UV-DTF got its own
 * section (since 2026-12-17 UV-DTF is inside «UV» again).
 */
export function parseSavedBoardSections(current: string | null, legacy: string | null): BoardSectionKey[] {
  if (current !== null) return withMovedSections(current.split(",").filter(isBoardSectionKey));
  if (!legacy) return [];
  return withMovedSections(legacy.split(",").filter(isBoardSectionKey));
}

/**
 * Sections that became subcategories on 2026-12-17: notebooks, pens and
 * UV-DTF are under «UV», mugs under «Сублимация»; a saved filter follows them.
 */
const MOVED_SECTIONS: Partial<Record<BoardSectionKey, BoardSectionKey>> = {
  notebook: "uv_print",
  pen: "uv_print",
  uv_dtf: "uv_print",
  mug: "sublimation_print",
};

function withMovedSections(keys: BoardSectionKey[]): BoardSectionKey[] {
  const out: BoardSectionKey[] = [];
  for (const k of keys) {
    const to: BoardSectionKey = MOVED_SECTIONS[k] ?? k;
    if (!out.includes(to)) out.push(to);
  }
  return out;
}
