import type { PillowsDictionary } from "./types";

export const pillowsEn: PillowsDictionary = {
  stock: {
    title: "Parts and second side",
    hint: "If the product is put together from two goods (cover + insert), pick the second one: an order takes both from stock.",
    component: "Take together with it",
    componentNone: "Nothing",
    componentSearch: "Name or SKU",
    perPiece: "Per piece",
    secondSide: "Second side, retail",
    secondSideHint: "Surcharge for print on the second side, lei per piece. Empty — the second side is not offered.",
    secondSideDealer: "Second side, dealer",
    canAssemble: (total, own, name, part) => `Can assemble: ${total} pcs (this item ${own}, “${name}” ${part})`,
    cost: (own, part, total) => `Cost: ${own} + ${part} = ${total} lei`,
    costUnknown: "no price",
    dealerPending: "No dealer price: a dealer's order will wait for your price.",
    dealerSecondSidePending: "No dealer surcharge for the second side: such a dealer's order will wait for your price.",
    printSize: "Print size",
    printSizeHint: "Artwork size in the site editor. An own file prints whole, up to 29×36 cm, whatever is set here.",
    errors: {
      component_self: "An item cannot be a part of itself",
      component_not_found: "The second item was not found — reload the page",
      component_nested: "Not possible: one of these items is already used in another set of parts",
      component_not_allowed:
        "This item cannot be a part: it is sold with print itself, is a consumable or is not counted in pieces",
      component_owner_not_supported: "Parts work only for sublimation items (except mugs)",
      used_as_component: (skus) => `Cannot delete: the item is a part of ${skus}`,
      component_link_conflict: (skus) => `Remove the parts of ${skus} first: they do not work with this print method`,
    },
  },
  sheets: {
    cta: (n) => (n === 0 ? "Pillows: A3 sheets" : `Pillows A3 · ${n} ${n === 1 ? "print" : "prints"}`),
    nothing: "No pillows in “Sent to Workshop”",
    title: "Pillows: assemble A3 sheets & send to printer",
    fresh: (n, o) => `Ready to print: ${n} ${n === 1 ? "print" : "prints"} from ${o} ${o === 1 ? "order" : "orders"}`,
    skipped: (n) => `Already printing / ready: ${n} ${n === 1 ? "print" : "prints"} — skipped`,
    sheetCount: (n) => `Will assemble: 1 PDF · ${n} A3 ${n === 1 ? "sheet" : "sheets"}`,
    geometryHint:
      "A3 (29.7×42 cm), 300 DPI · the whole artwork, up to 29×36 cm, no outline. A wide picture lies sideways on the sheet. The picture is not mirrored, same as the mug sheets. Print at 100% scale.",
    start: "Assemble & send",
    aspectWarnings: (n) =>
      `Check ${n} ${n === 1 ? "design" : "designs"}: the aspect ratio differs from the print size, white margins will remain`,
    problemsTitle: "Left out of the sheets:",
    qualityTitle: "Check the pictures:",
    problem: (p) => {
      switch (p.code) {
        case "no_price":
          return "the order has no price — set it first";
        case "held":
          return "waiting for a new file from the client";
        case "unsupported_file":
          return `the file “${p.fileName}” is not a picture (PNG or JPG is needed)`;
        case "no_file":
          return "no file";
        case "no_front":
          return "no file for the front";
        case "no_back":
          return "no file for the back";
        case "file_count":
          return `${p.files} files for ${p.quantity} pillows — unclear how many of each to print`;
      }
    },
    historyTab: "Pillows",
    historyHint: "Pillow A3 sheets are assembled on the workshop board, in “Sublimation”. Finished files are here.",
  },
  artwork: {
    lowRes: (dpi, size) => `Too few pixels: ${dpi} dpi at ${size} — the print will be blurry (at least 150, better 300)`,
    size: (size) => `Print size: ${size}`,
    max: "artwork up to 29×36 cm",
    maxNote: "Artwork — 29×36 cm at most (A3 sheet). A larger file is scaled down in proportion and printed in the centre of the pillow.",
    shrunk: (file, print) => `Your file ${file} will be printed ${print}`,
    missingSide: {
      front: "No file for the front. The order can be saved, but the workshop cannot build the sheets without it.",
      back: "No file for the back. The order can be saved, but the workshop cannot build the sheets without it.",
    },
  },
  run: {
    checking: "Checking that the lines are still waiting…",
    uploading: (c, n) => `Saving to history… ${c}/${n}. The file is already downloaded`,
    downloaded: (s, f) =>
      f === 1
        ? `PDF with ${s} ${s === 1 ? "sheet" : "sheets"} downloaded`
        : `${f} PDF files downloaded, ${s} ${s === 1 ? "sheet" : "sheets"} in total`,
    historySaved: (f) => (f === 1 ? "Saved to history" : `Files saved to history: ${f}`),
    historyTooBig: (n) => `Not saved to history (over 80 MB): ${n}. Keep the downloaded file`,
    historyFailed: (n) => `Not saved to history (upload failed): ${n}. Keep the downloaded file`,
    leftOutTitle: "Not in the PDF, still waiting:",
    leftOut: {
      changed: "already printing, done or changed while the window was open",
      download: "the file did not download",
      unreadable: "the file is damaged or not a picture",
      compose: "the sheet could not be put together",
    },
    pdfFailed: "The PDF could not be built. Statuses did not change, try again",
    statusesFailed: (n) =>
      `The status of ${n} ${n === 1 ? "order" : "orders"} did not change: mark “Start printing” by hand, or they will print again`,
    downloadAgain: "If a file did not download, press:",
    warningsTitle: "Check the layouts before printing",
    warningsIntro: "The PDF is not downloaded yet and no status has changed. These layouts will not come out the way the file looks:",
    warningTurned: (size, direction) =>
      `the file stands across the print area${size ? ` ${size}` : ""} — it will be turned 90° ${
        direction === "ccw" ? "counter-clockwise" : "clockwise"
      }. If the top of the picture was on the ${direction === "ccw" ? "left" : "right"}, it will print upside down — check the sheet`,
    warningLetterbox: (size, pct, fields) =>
      `the proportions differ from the print area${size ? ` ${size}` : ""} by ${pct} % — the layout is shrunk whole, white fields stay ${
        fields === "ends" ? "at the ends by the seam" : "at the top and bottom"
      }`,
    downloadAnyway: "Download anyway",
    cancelled: "Cancelled: the PDF was not downloaded and no status changed. Fix the files and assemble again",
    mugProblem: (p) => {
      switch (p.code) {
        case "no_price":
          return "the order has no price — set the price first";
        case "held":
          return "waiting for a new file from the client";
        case "unsupported_file":
          return `file “${p.fileName}” is not a picture (PNG or JPG needed)`;
        case "no_file":
          return "no file";
        case "no_front":
          return "no file for the front";
        case "no_back":
          return "no file for the back";
        case "file_count":
          return `${p.files} files, ${p.quantity} mugs — unclear how many of each to print`;
        case "no_size":
          return "the line has no print size — pick the mug in the order again";
        case "two_sided":
          return "two-sided print: a mug wrap has no second side — assemble the sheet by hand";
      }
    },
    reloadFailed: "Could not check the statuses on the board. Nothing was printed, try again",
  },
};
