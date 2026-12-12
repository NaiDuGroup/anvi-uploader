import { prefillCustomItem } from "@/lib/customItem";

/** What the name prefill needs to know about a wizard row. */
export interface CustomItemPrefillRow {
  id: string;
  /** The row's type is «Другое изделие». */
  custom: boolean;
  /** Name of the row's file / link; null without one. */
  fileName: string | null;
  customItem?: { name: string; comment: string } | null;
}

/**
 * «Другое изделие» rows whose empty name should now come from their file: the
 * type was just picked (any way: row menu, bulk, hint) or a file was just
 * attached. `seen` = file name per custom row at the previous call; a row whose
 * file did not change is left alone, so a name the user cleared stays empty.
 * A typed name is never replaced.
 */
export function customItemPrefills(
  rows: readonly CustomItemPrefillRow[],
  seen: ReadonlyMap<string, string | null>,
): { fill: Map<string, { name: string; comment: string }>; seen: Map<string, string | null> } {
  const fill = new Map<string, { name: string; comment: string }>();
  const next = new Map<string, string | null>();
  for (const r of rows) {
    if (!r.custom) continue;
    next.set(r.id, r.fileName);
    if (r.fileName == null || seen.get(r.id) === r.fileName || r.customItem?.name.trim()) continue;
    const item = prefillCustomItem(r.customItem, r.fileName);
    if (item.name) fill.set(r.id, item);
  }
  return { fill, seen: next };
}
