/**
 * Paper filter of the stock picker («Все · Клетка · Линейка · Датированные»):
 * shown only while notebooks are in view. Pure — the dialog and the tests share it.
 */
import type { NotebookPaperKind } from "@/lib/notebook/notebookPaperKind";

/** Chip order in the dialog. */
export const PICKER_PAPER_KINDS: readonly NotebookPaperKind[] = ["squared", "ruled", "dated"];

export interface PickerPaperChip {
  /** null = «Все». */
  kind: NotebookPaperKind | null;
  count: number;
}

/**
 * Chips for the notebooks in view: «Все» plus each paper kind that has items.
 * Empty when fewer than two kinds are present (nothing to filter).
 */
export function pickerPaperChips(items: readonly { paperKind?: NotebookPaperKind | null }[]): PickerPaperChip[] {
  const counts = new Map<NotebookPaperKind, number>();
  for (const item of items) {
    if (item.paperKind) counts.set(item.paperKind, (counts.get(item.paperKind) ?? 0) + 1);
  }
  const kinds: PickerPaperChip[] = PICKER_PAPER_KINDS.filter((k) => (counts.get(k) ?? 0) > 0).map((k) => ({
    kind: k,
    count: counts.get(k) ?? 0,
  }));
  if (kinds.length < 2) return [];
  return [{ kind: null, count: items.length }, ...kinds];
}

/** Items of the chosen paper kind (all for null). */
export function filterByPaperKind<T extends { paperKind?: NotebookPaperKind | null }>(
  items: readonly T[],
  kind: NotebookPaperKind | null,
): T[] {
  return kind == null ? [...items] : items.filter((i) => i.paperKind === kind);
}
