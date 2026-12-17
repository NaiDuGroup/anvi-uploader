import { isBoardSectionKey, type BoardSectionKey } from "./types";

/**
 * Reads the board's saved section filter. `current` is the comma list stored
 * under the current key; `legacy` the one saved before UV-DTF got its own
 * section, where «uv_print» meant UV print and UV-DTF stickers together —
 * so it keeps showing both.
 */
export function parseSavedBoardSections(current: string | null, legacy: string | null): BoardSectionKey[] {
  if (current !== null) return withNotebooksInUv(current.split(",").filter(isBoardSectionKey));
  if (!legacy) return [];
  const keys = legacy.split(",").filter(isBoardSectionKey);
  if (keys.includes("uv_print") && !keys.includes("uv_dtf")) keys.push("uv_dtf");
  return withNotebooksInUv(keys);
}

/**
 * Sections that became subcategories on 2026-12-17: notebooks and pens are
 * under «UV-печать», mugs under «Сублимация»; a saved filter follows them.
 */
const MOVED_SECTIONS: Partial<Record<BoardSectionKey, BoardSectionKey>> = {
  notebook: "uv_print",
  pen: "uv_print",
  mug: "sublimation_print",
};

function withNotebooksInUv(keys: BoardSectionKey[]): BoardSectionKey[] {
  const out: BoardSectionKey[] = [];
  for (const k of keys) {
    const to: BoardSectionKey = MOVED_SECTIONS[k] ?? k;
    if (!out.includes(to)) out.push(to);
  }
  return out;
}
