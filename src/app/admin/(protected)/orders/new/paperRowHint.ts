/**
 * Which hint a «Печать на бумаге» row shows — at most one:
 * - `type`: the specific suggestion («Похоже на «Флаеры»»), when there is one;
 * - `notPaper`: the dealer's general «Это не бумага? … «Другое изделие»»;
 * - null: no type picked yet, a set row, or (dealer) a line the studio has
 *   priced — switching its type would drop that price.
 * «Другое изделие» stays reachable through the type menu in every case.
 */
export function paperRowHint(input: {
  productType: string;
  dealerMode: boolean;
  untyped: boolean;
  inGiftSet: boolean;
  /** The row has a price of its own (dealer mode: always the studio's). */
  priced: boolean;
  hasSuggestion: boolean;
  suggestionDismissed: boolean;
}): "type" | "notPaper" | null {
  if (input.productType !== "paper_print" || input.untyped) return null;
  if (input.dealerMode && input.priced) return null;
  if (input.hasSuggestion && !input.suggestionDismissed) return "type";
  return input.dealerMode && !input.inGiftSet ? "notPaper" : null;
}
