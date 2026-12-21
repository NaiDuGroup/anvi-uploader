import { countEn } from "@/lib/settlements/plural";
import type { PostcardPackBoardDictionary } from "./types";

export const postcardPackBoardEn: PostcardPackBoardDictionary = {
  summary: (d, sets, pieces, sheets) =>
    [
      `Batch: ${countEn(d, "design", "designs")}`,
      sets > 1 ? countEn(sets, "set", "sets") : null,
      `${pieces} pcs`,
      sheets != null ? countEn(sheets, "sheet", "sheets") : null,
    ]
      .filter(Boolean)
      .join(" · "),
  setsMixed: "Sets mixed on the sheets",
  setsSeparate: "Every set on its own sheets",
  sheetOf: (from, to, total) => (from === to ? `Sheet ${from} of ${total}` : `Sheets ${from}–${to} of ${total}`),
  mixedSheet: "several sets",
  prevSheet: "Previous sheet",
  nextSheet: "Next sheet",
  front: "Front",
  back: "Back",
  backTitle: "Every back is shown at the place of its own front",
  noSet: "No set",
  setLine: (d, pieces, sheets) => [countEn(d, "design", "designs"), `${pieces} pcs`, sheets ? `sheets ${sheets}` : null].filter(Boolean).join(" · "),
  copies: (n) => `× ${n}`,
  noBack: "no back",
  fileGone: "file is missing",
  showAll: (d) => `Show all: ${countEn(d, "design", "designs")}`,
  collapse: "Collapse",
  download: "Download layout",
  downloadTitle: "PDF for the Ricoh: every sheet of the batch in order, each card with its own back",
  building: "Building…",
  buildingPart: (part) => `Building file ${part}…`,
  resume: (sheet) => `Continue from sheet ${sheet}`,
  printOnce: (n) => (n === 1 ? "The file holds 1 sheet — print it once" : `The file already holds all ${countEn(n, "sheet", "sheets")} — print it once`),
  partsDone: (files, n) => `${countEn(files, "file", "files")} already hold all ${countEn(n, "sheet", "sheets")} — print each file once, in order`,
  failed: "The layout could not be built. Please try again",
  noFile: "The line has no files",
  duplexHint: "Double-sided printing: flip on the long edge of the sheet. Check one sheet first",
  guillotineOnly: "A batch is cut on the guillotine. Purcell, butt cut and the common layout do not work for it yet",
  notInGang: (n) => `Card batches (${n}) are not listed here: they have their own «Download layout» file`,
};
