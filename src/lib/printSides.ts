import { notebookSideFromPaperType, type NotebookSide } from "@/lib/notebook/notebookSides";
import { sublimationSideFromPaperType } from "@/lib/sublimation/sublimationConstants";

/**
 * Side a file prints on, from its `File.paperType`: a two-sided pillow
 * (`sublimation:<side>`) or a two-sided notebook (`notebook:<side>`). Null for
 * every other file. Board cards and order views label them «Лицо» / «Оборот».
 */
export function printSideFromPaperType(paperType: string | null | undefined): NotebookSide | null {
  return sublimationSideFromPaperType(paperType) ?? notebookSideFromPaperType(paperType);
}
