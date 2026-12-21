import { FLAT_SHEET_SIZES } from "@/lib/sublimation/flatSheet";
import type { PuzzlesDictionary } from "@/lib/i18n/puzzles/types";

const prints = (n: number): string => `${n} ${n === 1 ? "print" : "prints"}`;
const cm = (s: { widthCm: number; heightCm: number }): string =>
  `${s.widthCm.toLocaleString("en-GB", { maximumFractionDigits: 2 })} × ${s.heightCm.toLocaleString("en-GB", { maximumFractionDigits: 2 })} cm`;

export const mousePadsEn: PuzzlesDictionary = {
  stock: {
    title: "Mouse pad: size and sheet",
    blankSize: "Pad size",
    bleed: "Bleed on each side",
    bleedUnit: "mm",
    fileSize: (size) => `Print file: ${size}`,
    fileSizeMissing: "Enter the pad size and the bleed: they give the file size.",
    sheet: "Sheet",
    sheetHint: "The workshop prints the file at full size, no outline or cut lines. A 24 × 20 cm pad: one on A4, two on A3.",
    sheetTooSmall: (sheet) => `The file does not fit an ${sheet} sheet`,
    dealerPending: "No dealer price: a dealer's order will wait for your price.",
  },
  sizes: (blank, file) => (blank ? `pad ${blank}, file ${file}` : `file ${file}`),
  artwork: {
    ratioOff: (file) => `Other proportions than the ${file} file: white fields will stay at the edges`,
    cropped: (file, pct) => `Slightly other proportions than the ${file} file: ${pct} % is cut off at the edges`,
    lowRes: (dpi, size) => `Too few pixels: ${dpi} dpi at ${size} — it will look blurry (150 minimum, 300 best)`,
    turned: "The picture lies sideways — turned",
  },
  sheets: {
    cta: (n) => (n === 0 ? "Mouse pads: sheets" : `Mouse pads · ${prints(n)}`),
    nothing: "No mouse pads «Sent to workshop»",
    title: "Mouse pads: build the sheets and send to print",
    fresh: (n, o) => `Ready to print: ${prints(n)} from ${o} ${o === 1 ? "order" : "orders"}`,
    skipped: (n) => `Already printing / done: ${prints(n)} — skipped`,
    sheetCount: (counts) => {
      const parts = (Object.keys(counts) as (keyof typeof counts)[])
        .filter((f) => (counts[f] ?? 0) > 0)
        .map((f) => `${counts[f]} ${FLAT_SHEET_SIZES[f].label} ${counts[f] === 1 ? "sheet" : "sheets"}`);
      return `Will build: 1 PDF · ${parts.join(" + ") || "0 sheets"}`;
    },
    geometryHint:
      "The pad's print file at full size (24 × 20 cm), 300 DPI, no outline or cut lines, turned on the sheet when it fits that way. The sheet is set on the stock card. Not mirrored, like the mug sheets. Print at 100% scale.",
    aspectWarnings: (n) => `Check ${n} ${n === 1 ? "file" : "files"}: other proportions: edges cut off or white fields left`,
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
          return `${p.files} files, ${p.quantity} mouse pads — unclear how many of each`;
        case "no_size":
          return "the line has no file size — pick the mouse pad in the order again";
        case "too_big":
          return `the ${cm(p.size)} file does not fit an ${FLAT_SHEET_SIZES[p.sheet].label} sheet — choose a larger sheet on the stock card`;
      }
    },
    historyListTitle: "Mouse pad sheets history",
    historyTab: "Mouse pads",
    historyHint: "Mouse pad sheets are built on the workshop board, «Sublimation» section. The finished files are here.",
  },
};
