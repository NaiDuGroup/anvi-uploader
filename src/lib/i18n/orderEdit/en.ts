import type { OrderEditDictionary } from "./types";

const at = (when: string | null): string => (when ? ` (${when})` : "");

export const orderEditEn: OrderEditDictionary = {
  changedShort: "The order was changed while the form was open. Open it again.",
  changedTitle: "The order changed while you were editing it",
  changedBy: (by, when) => {
    switch (by.who) {
      case "self":
        return `You have already saved this order${at(when)}, for example in another tab.`;
      case "staff":
        return `${by.name} changed the order${at(when)}.`;
      case "dealer":
        return `The dealer ${by.name ?? ""} changed the order${at(when)}.`.replace("  ", " ");
      case "client":
        return `The client ${by.name ?? ""} changed the order${at(when)}.`.replace("  ", " ");
      case "studio":
        return `The studio changed the order${at(when)}.`;
      case "cabinet":
        return `The order was changed in your account${at(when)}, for example in another tab.`;
      default:
        return "The order was changed after you opened it.";
    }
  },
  notSaved: "Your changes are not saved yet.",
  reopen: "Open again",
  reopenHint: "If you open it again, you will see the order as it is now. What you changed in this form will be lost.",
  saveAnyway: "Save my version",
  saveAnywayHint:
    "The order will be as it is in this form. The changes made without you will be lost: new items are removed, replaced files go back to the previous ones.",
  back: "Back to the form",

  priceByHand: (sum) => `The price was typed by hand. The items add up to ${sum}.`,
  priceApart: (sum) => `The order price differs from the sum of the items: ${sum}.`,
  priceEmpty: (sum) => `No price is set. The items add up to ${sum}.`,
  useLineSum: (sum) => `Use ${sum}`,

  dealerPriceNow: (price) => `The price of the items in the order now: ${price}. It stays if you do not change them.`,
  dealerPriceKept: "The items have not changed, their price stays the same.",
  listPrice: (price, was) => (was ? `List price ${price}, was ${was}` : `List price ${price}`),
  photoPrint: "Photo on photo paper",
  notPhoto: "Not a photo",
  notOnList: "Not on the price list. Enter a price.",
};
