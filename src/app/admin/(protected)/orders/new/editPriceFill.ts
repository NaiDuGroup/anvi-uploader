/**
 * Edit mode of the order wizard: when the order price field takes the sum of
 * the lines. Pure (unit-tested).
 *
 * - An empty price («Ждёт цены»: a dealer order waiting for the studio, or any
 *   order saved without a price) is filled once every line has a price.
 * - A price equal to the previous line sum follows the lines when they change.
 * - A price the staff typed apart from the lines is never replaced.
 */
export function editPriceFill(input: {
  /** Price field now (null = empty). */
  currentPrice: number | null;
  /** Line sum before this change (null = first run after loading). */
  prevSubtotal: number | null;
  subtotal: number;
  /** No line is left without a price («Цену назначит студия»). */
  allLinesPriced: boolean;
}): boolean {
  const { currentPrice, prevSubtotal, subtotal, allLinesPriced } = input;
  if (!(subtotal > 0)) return false;
  if (currentPrice == null) return allLinesPriced;
  if (prevSubtotal == null) return false;
  const round2 = (n: number) => Math.round(n * 100) / 100;
  return Math.abs(currentPrice - round2(prevSubtotal)) < 0.005 && Math.abs(subtotal - prevSubtotal) >= 0.005;
}
