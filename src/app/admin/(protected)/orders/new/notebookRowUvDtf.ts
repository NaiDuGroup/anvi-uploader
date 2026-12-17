import { isUvDtfNotebookSnapshot } from "@/lib/notebook/notebookProductSnapshot";

/**
 * Is a wizard notebook row printed as UV-DTF? An edited line that still has
 * the same notebook picked follows its saved snapshot (`uvDtf`), as the
 * workshop board does; a new row or another notebook follows the stock card
 * («UV-DTF» in its print norms). QA 2026-12-17.
 */
export function notebookRowUvDtf(
  row: { notebookProductSnapshot?: Record<string, unknown> | null },
  variantId: string | null,
  catalog: readonly { id: string; printNorms: { transfer?: boolean } }[],
): boolean {
  const snap = row.notebookProductSnapshot;
  if (snap && variantId !== null && snap.id === variantId) return isUvDtfNotebookSnapshot(snap);
  return catalog.find((i) => i.id === variantId)?.printNorms.transfer === true;
}
