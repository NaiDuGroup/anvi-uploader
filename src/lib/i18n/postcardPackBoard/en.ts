import { isPostcardCalendar } from "@/lib/postcard/postcardPack";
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
  assembly: (b) => {
    const [min, max] = b.leaves;
    const leaves = min === max ? countEn(max, "leaf", "leaves") : `${min}–${countEn(max, "leaf", "leaves")}`;
    return [
      `${isPostcardCalendar(b) ? "Calendar" : "Pad"}: ${b.titles > 1 ? `${b.titles} different × ` : ""}${b.books} pcs × ${leaves}`,
      b.binding === "spiral" ? (b.edge === "top" ? "spiral on top" : "spiral on the left") : "no spiral",
    ].join(", ");
  },
  assemblySteps: (b, perSheet) =>
    [
      "Print the file once. Sheet 1 on top, face up; keep the sheets in order",
      b.titles > 1 ? "Every set is a stack of its own: cut and stack it separately" : null,
      perSheet > 1
        ? "Cut in stacks, keep the sheets in order. Then put the piles one on another by the numbers of the scheme: 1 on top, 2 under it and so on. Pile 1 is the one with the first page on top. If you cut in several goes, put pile 1 together first"
        : "Cut in stacks, one after another: the pages are already in order",
      b.binding === "spiral" ? `Separate the pieces. Spiral ${b.edge === "top" ? "on top" : "on the left"}` : "Separate the pieces. No spiral",
    ].filter((s): s is string => s != null),
  pile: (n) => `Pile ${n}`,
  setsMixed: "Sets mixed on the sheets",
  setsSeparate: "Every set on its own sheets",
  sheetOf: (from, to, total) => (from === to ? `Sheet ${from} of ${total}` : `Sheets ${from}–${to} of ${total}`),
  mixedSheet: "several sets",
  prevSheet: "Previous sheet",
  nextSheet: "Next sheet",
  front: "Front",
  back: "Back",
  backTitle: "Every back is shown at the place of its own front, turned as it will print",
  exactSizeChip: "Exact size 1:1",
  exactSizeTitle: "The picture is not shrunk, its edge colour goes on past the cut. Print at 100 % scale",
  headUpChip: "Back like a book",
  headUpTitle: "The top of the back is where the top of the front is",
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
  printOnce: (n) => `All copies are already in the layout: print every downloaded file once (${countEn(n, "sheet", "sheets")} in all)`,
  partsDone: (files, n) => `${countEn(files, "file", "files")} already hold all ${countEn(n, "sheet", "sheets")} — print each file once, in order`,
  failed: "The layout could not be built. Please try again",
  noFile: "The line has no files",
  duplexHint: "Double-sided printing: flip on the long edge of the sheet. Check one sheet first",
  guillotineOnly: "A batch is cut on the guillotine. Purcell, butt cut and the common layout do not work for it yet",
  notInGang: (n) => `Card batches (${n}) are not listed here: they have their own «Download layout» file`,
};
