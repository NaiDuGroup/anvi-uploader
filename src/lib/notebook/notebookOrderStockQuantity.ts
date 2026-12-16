import { notebookPieceFiles } from "@/lib/notebook/notebookSides";

/**
 * Total notebook pieces for stock: sum of file copies; if sum is 0, treat as 1.
 * The back cover of a two-sided line (`notebook:back`) is the same notebooks, so it is not counted.
 */
export function notebookOrderStockQuantityFromFiles(
  files: readonly { copies: number; paperType?: string | null }[],
): number {
  const sum = notebookPieceFiles(files).reduce((acc, f) => acc + Math.max(0, f.copies ?? 0), 0);
  return sum > 0 ? sum : 1;
}
