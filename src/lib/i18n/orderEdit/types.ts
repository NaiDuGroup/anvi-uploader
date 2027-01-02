import type { OrderChangedBy } from "@/lib/orderEditCodes";

/** Order form: the order changed while it was open, and a price that is not the line sum. */
export interface OrderEditDictionary {
  /** The refusal in one sentence, where there is no dialog. */
  changedShort: string;
  changedTitle: string;
  /** Who changed it and when (`at`: «14:20» or «30.12, 14:20», null = not known). */
  changedBy: (by: OrderChangedBy, at: string | null) => string;
  notSaved: string;
  reopen: string;
  /** What opening anew does to the changes in this form. */
  reopenHint: string;
  /** Staff only. */
  saveAnyway: string;
  saveAnywayHint: string;
  back: string;

  /** Under the price field: the price was typed in this form. */
  priceByHand: (lineSum: string) => string;
  /** The order was opened with a price that is not the line sum. */
  priceApart: (lineSum: string) => string;
  /** The price field was emptied. */
  priceEmpty: (lineSum: string) => string;
  useLineSum: (lineSum: string) => string;

  /** Dealer edit, under the sum of the rows: the order has another price. */
  dealerPriceNow: (price: string) => string;
  /** Dealer edit, confirm step: the positions are as they were. */
  dealerPriceKept: string;

  /** Under the price of a photo / document row at the price list; `was`: the price it had before this change. */
  listPrice: (price: string, was: string | null) => string;
  /** Paper row of a photo size: is it a photo? */
  photoPrint: string;
  notPhoto: string;
  /** A row without a price in an order at the price list. */
  notOnList: string;
}
