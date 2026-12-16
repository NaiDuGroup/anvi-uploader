/**
 * Notebook printed on both covers («Печать с двух сторон»): the line keeps one
 * file per cover, each naming its side in `File.paperType` — `notebook:front`
 * and `notebook:back` (like `sublimation:<side>` of a two-sided pillow). A
 * line is two-sided exactly when it has a back file. Both files carry the line
 * quantity as copies, so the pieces of a notebook line are the copies of its
 * front file(s) only.
 */

/** Covers of a two-sided notebook line, in print order. */
export const NOTEBOOK_SIDES = ["front", "back"] as const;
export type NotebookSide = (typeof NOTEBOOK_SIDES)[number];

const NOTEBOOK_SIDE_FILE_PREFIX = "notebook:";

/**
 * Tag of a one-sided notebook file that used to name its side (the second side
 * was switched off in an edit): the plain notebook layout tag.
 */
export const NOTEBOOK_LAYOUT_PAPER_TYPE = "notebook_layout";

export function notebookSideFilePaperType(side: string): string {
  return `${NOTEBOOK_SIDE_FILE_PREFIX}${side}`;
}

export function notebookSideFromPaperType(paperType: string | null | undefined): NotebookSide | null {
  return NOTEBOOK_SIDES.find((s) => paperType === notebookSideFilePaperType(s)) ?? null;
}

export function isNotebookBackFile(f: { paperType?: string | null }): boolean {
  return notebookSideFromPaperType(f.paperType) === "back";
}

/** The line prints the back cover too. */
export function notebookLineTwoSided(files: readonly { paperType?: string | null }[]): boolean {
  return files.some(isNotebookBackFile);
}

/** Files that count the pieces of a notebook line: every file but the back cover. */
export function notebookPieceFiles<T extends { paperType?: string | null }>(files: readonly T[]): T[] {
  return files.filter((f) => !isNotebookBackFile(f));
}
