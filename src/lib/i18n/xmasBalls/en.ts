import { FLAT_SHEET_SIZES } from "@/lib/sublimation/flatSheet";
import type { PuzzlesDictionary } from "@/lib/i18n/puzzles/types";

const prints = (n: number): string => `${n} ${n === 1 ? "print" : "prints"}`;
const cm = (s: { widthCm: number; heightCm: number }): string =>
  `${s.widthCm.toLocaleString("en-GB", { maximumFractionDigits: 2 })} × ${s.heightCm.toLocaleString("en-GB", { maximumFractionDigits: 2 })} cm`;

export const xmasBallsEn: PuzzlesDictionary = {
  stock: {
    title: "Christmas ball: insert and sheet",
    blankSize: "Insert size",
    bleed: "Bleed on each side",
    bleedUnit: "mm",
    fileSize: (size) => `Print file: ${size}`,
    fileSizeMissing: "Enter the insert size and the bleed: they give the file size.",
    sheet: "Sheet",
    sheetHint: "The workshop prints the file at full size, no outline or cut lines: the insert is round, the whole square is printed.",
    sheetTooSmall: (sheet) => `The file does not fit an ${sheet} sheet`,
    dealerPending: "No dealer price: a dealer's order will wait for your price.",
  },
  sizes: (blank, file) => (blank ? `insert ${blank}, file ${file}` : `file ${file}`),
  artwork: {
    ratioOff: (file) => `The picture is not square (file ${file}): white fields will stay at the edges`,
    cropped: (file, pct) => `The picture is not square (file ${file}): it fills the whole circle, ${pct} % is cut off at the edges`,
    lowRes: (dpi, size) => `Too few pixels: ${dpi} dpi at ${size} — it will look blurry (150 minimum, 300 best)`,
    turned: "The picture lies sideways — turned",
  },
  sheets: {
    cta: (n) => (n === 0 ? "Christmas balls: sheets" : `Christmas balls · ${prints(n)}`),
    nothing: "No Christmas balls «Sent to workshop»",
    title: "Christmas balls: build the sheets and send to print",
    fresh: (n, o) => `Ready to print: ${prints(n)} from ${o} ${o === 1 ? "order" : "orders"}`,
    skipped: (n) => `Already printing / done: ${prints(n)} — skipped`,
    sheetCount: (counts) => {
      const parts = (Object.keys(counts) as (keyof typeof counts)[])
        .filter((f) => (counts[f] ?? 0) > 0)
        .map((f) => `${counts[f]} ${FLAT_SHEET_SIZES[f].label} ${counts[f] === 1 ? "sheet" : "sheets"}`);
      return `Will build: 1 PDF · ${parts.join(" + ") || "0 sheets"}`;
    },
    geometryHint:
      "The ball's print file (insert Ø 50 mm + 2 mm bleed each side = 54 × 54 mm) at full size, 300 DPI, no outline or cut lines. Several squares to an A4 sheet. Not mirrored, like the mug sheets. Print at 100% scale. Press: 180 °C, 45–60 s.",
    aspectWarnings: (n) => `Check ${n} ${n === 1 ? "file" : "files"}: the picture is not square: edges cut off or white fields left`,
    problemsTitle: "Left out of the sheets:",
    qualityTitle: "Check the pictures:",
    problem: (p) => {
      switch (p.code) {
        case "no_price":
          return "order without a price — set the price first";
        case "held":
          return "waiting for a new file from the client";
        case "unsupported_file":
          return `file «${p.fileName}» is not a picture (PNG or JPG needed)`;
        case "no_file":
          return "no file";
        case "no_front":
          return "no file for the front";
        case "no_back":
          return "no file for the back";
        case "file_count":
          return `${p.files} files, ${p.quantity} balls — unclear how many of each`;
        case "no_size":
          return "the line has no file size — pick the ball in the order again";
        case "too_big":
          return `the ${cm(p.size)} file does not fit an ${FLAT_SHEET_SIZES[p.sheet].label} sheet — choose a larger sheet on the stock card`;
      }
    },
    historyListTitle: "Christmas ball sheets history",
    historyTab: "Christmas balls",
    historyHint: "Christmas ball sheets are built on the workshop board, «Sublimation» section. The finished files are here.",
  },
};
