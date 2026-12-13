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
    printSizeHint: "Artwork size on the item. The workshop builds the A3 sheets from it. Old orders do not change.",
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
      "A3 (29.7×42 cm), 300 DPI · artwork at the pillow's print size + 0.1 cm on every side, with a cut outline. The picture is not mirrored, same as the mug sheets. Print at 100% scale.",
    start: "Assemble & send",
    aspectWarnings: (n) =>
      `Check ${n} ${n === 1 ? "design" : "designs"}: the aspect ratio differs from the print size, white margins will remain`,
    problemsTitle: "Left out of the sheets:",
    problem: (p) => {
      switch (p.code) {
        case "no_price":
          return "the order has no price — set it first";
        case "no_size":
          return "no print size — set it on the stock card and save the order again";
        case "too_big":
          return `${p.widthCm}×${p.heightCm} cm does not fit A3 (largest ${p.maxWidthCm}×${p.maxHeightCm} cm)`;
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
};
