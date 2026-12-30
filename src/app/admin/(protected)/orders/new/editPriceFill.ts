/** What the wizard remembers between two changes of the lines. */
export interface EditPriceTrack {
  /** The line sum as it was. */
  subtotal: number;
  allLinesPriced: boolean;
  /**
   * The line sum a price that follows the lines equals. A sum of 0 because the
   * lines were removed is not a price: the last positive sum stays, so the price
   * goes on following once there are lines again (#12559 stayed at 150 while its
   * new line cost 284). A line that waits for its price («Без цены») does count
   * as 0: the price typed for it is not the line sum.
   */
  base: number;
}

/** The next {@link EditPriceTrack}, and whether anything {@link editPriceFill} looks at changed. */
export function trackEditPrice(
  prev: EditPriceTrack | null,
  now: { subtotal: number; allLinesPriced: boolean; unpricedWaits?: boolean },
): { track: EditPriceTrack; changed: boolean } {
  const waits: boolean = now.unpricedWaits === true && !now.allLinesPriced;
  return {
    track: {
      subtotal: now.subtotal,
      allLinesPriced: now.allLinesPriced,
      base: now.subtotal > 0 || waits ? now.subtotal : (prev?.base ?? now.subtotal),
    },
    changed:
      prev == null ||
      Math.abs(now.subtotal - prev.subtotal) >= 0.005 ||
      prev.allLinesPriced !== now.allLinesPriced,
  };
}

/**
 * Edit mode of the order wizard: when the order price field takes the sum of
 * the lines. Pure (unit-tested).
 *
 * - An empty price («Ждёт цены»: a dealer order waiting for the studio, or any
 *   order saved without a price) is filled once every line has a price.
 * - A price equal to the previous line sum follows the lines when they change,
 *   also when every line was removed in between ({@link trackEditPrice}).
 * - A price the staff typed apart from the lines is never replaced.
 * - Dealer order (or a staff goods order of any client, `orderPriceGuard.ts`),
 *   an edit leaves a line without a price (a second side with no dealer
 *   surcharge, a «Другое изделие»): a price that was the line sum goes empty —
 *   the studio sets it — and is never replaced by the sum of the other lines.
 *   A price typed in this session stays.
 */
export function editPriceFill(input: {
  /** Price field now (null = empty). */
  currentPrice: number | null;
  /** Line sum the price was last compared with, `EditPriceTrack.base` before this change (null = first run after loading). */
  prevSubtotal: number | null;
  subtotal: number;
  /** No line is left without a price («Цену назначит студия»). */
  allLinesPriced: boolean;
  /** Same, before this change (null = first run after loading). */
  prevAllLinesPriced?: boolean | null;
  /** «Без цены» rules (a dealer's or a staff goods order): an unpriced line waits for the studio. */
  unpricedWaits?: boolean;
  /** The staff typed the price themselves in this session. */
  priceTyped?: boolean;
}): "fill" | "clear" | "keep" {
  const { currentPrice, prevSubtotal, subtotal, allLinesPriced } = input;
  if (currentPrice == null) return subtotal > 0 && allLinesPriced ? "fill" : "keep";
  if (prevSubtotal == null) return "keep";
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const isLineSum: boolean = Math.abs(currentPrice - round2(prevSubtotal)) < 0.005;
  if (input.unpricedWaits && !allLinesPriced) {
    return isLineSum && input.prevAllLinesPriced === true && !input.priceTyped ? "clear" : "keep";
  }
  return isLineSum && subtotal > 0 && Math.abs(subtotal - prevSubtotal) >= 0.005 ? "fill" : "keep";
}
