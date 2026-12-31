import { parseAmountMdl } from "@/lib/money";

/**
 * Edit mode of the order wizard: does the order price follow the sum of the
 * lines? Pure (unit-tested); the wizard runs {@link editPriceStep} after every
 * change of the lines or of the price field.
 *
 * The answer is a state, not a comparison with the sum before the last change:
 * rows are deleted, added and priced in any order, and in between the sum is 0,
 * partial or waits for the studio (#12559 stayed at 150 while its new line cost
 * 284; the same with rows typed one by one among unpriced ones).
 *
 * - `sum`: the price was the line sum when the order was opened (or was filled
 *   from the lines since). It ends as the sum of the lines there are at the end
 *   — or empty while a line waits for the studio's price.
 * - `own`: the staff set it apart from the lines. Never replaced.
 * - `unset`: no price («Ждёт цены», or the staff erased it). Filled once every
 *   line has a price, and follows the lines from then on.
 */
export type EditPriceMode = "sum" | "own" | "unset";

/** What the wizard remembers between two runs of {@link editPriceStep}. */
export interface EditPriceState {
  mode: EditPriceMode;
  /** The price field was changed by hand since the order was opened. */
  edited: boolean;
  /** The price in the field was put there by a run (the order came without one). */
  filled: boolean;
  /** The price field and the lines as the last run left them. */
  price: number | null;
  subtotal: number;
  allLinesPriced: boolean;
  /** An unpriced line waits for the studio («Без цены» rules). */
  waiting: boolean;
}

export interface EditPriceInput {
  /** Price field now (null = empty). */
  price: number | null;
  /** Sum of the lines that have a price. */
  subtotal: number;
  /** No line is left without a price («Цену назначит студия»). */
  allLinesPriced: boolean;
  /** «Без цены» rules (a dealer's or a staff goods order, `orderPriceGuard.ts`): an unpriced line waits for the studio. */
  unpricedWaits?: boolean;
  /** The price in the field is the staff's typing (not loaded, not filled from the lines). */
  priceTyped?: boolean;
  /**
   * The staff have not changed a line since the order was opened: the sum only
   * moves because the rows settle (today's price tier of the client, the roll,
   * DTF runs of one layout). Such a run never changes a price the order has; it
   * only finds out whether that price is the line sum.
   */
  untouched?: boolean;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function sameMoney(a: number, b: number): boolean {
  return Math.abs(round2(a) - round2(b)) < 0.005;
}

/** The price field as the wizard keeps it: its text, and what the page itself last put there. */
export interface PriceField {
  priceStr: string;
  autoPriceStr?: string;
}

/** The price in the field is the staff's own typing. An empty field is not; nor is the line sum typed by hand. */
export function priceIsTyped({ priceStr, autoPriceStr }: PriceField): boolean {
  const price = parseAmountMdl(priceStr);
  if (price === null) return false;
  const auto = parseAmountMdl(autoPriceStr ?? "");
  return auto === null || !sameMoney(price, auto);
}

/**
 * New order: what a change of the lines leaves in the price field. `lineSum`:
 * the text the lines give («» while one of them waits for the studio's price).
 * A typed price stays, whatever the lines cost; an untouched or erased field
 * takes the line sum. (An edit has {@link editPriceStep}: there the order
 * already has a price nobody typed in this form.)
 */
export function newOrderPriceField<F extends PriceField>(field: F, lineSum: string): F {
  if (priceIsTyped(field)) return field;
  if (field.priceStr === lineSum && field.autoPriceStr === lineSum) return field;
  return { ...field, priceStr: lineSum, autoPriceStr: lineSum };
}

/**
 * The quiet line under the price: the sum of the lines when the price is
 * another one, else null. Never while a line has no price: its sum says
 * nothing about the order. Both are goods — without the dealer's urgency fee
 * and a storefront order's delivery / promo, which the server adds.
 */
export function lineSumApartFromPrice(params: {
  priceStr: string;
  subtotal: number;
  allLinesPriced: boolean;
}): number | null {
  const sum = round2(params.subtotal);
  if (!params.allLinesPriced || !(sum > 0)) return null;
  const price = parseAmountMdl(params.priceStr);
  return price !== null && sameMoney(price, sum) ? null : sum;
}

/** One run: the new state and what to do with the price field (`fill` = the sum of the lines). */
export function editPriceStep(
  prev: EditPriceState | null,
  input: EditPriceInput,
): { state: EditPriceState; action: "fill" | "clear" | "keep" } {
  const { price, subtotal, allLinesPriced } = input;
  const waiting: boolean = input.unpricedWaits === true && !allLinesPriced;
  const at = { price, subtotal, allLinesPriced, waiting };
  let edited: boolean = prev?.edited ?? false;
  let filled: boolean = prev?.filled ?? false;
  const done = (mode: EditPriceMode, action: "fill" | "clear" | "keep" = "keep") => ({
    state: {
      ...at,
      mode,
      edited,
      filled: action === "keep" ? filled : action === "fill",
      price: action === "fill" ? round2(subtotal) : action === "clear" ? null : price,
    },
    action,
  });

  let mode: EditPriceMode;
  if (prev == null) {
    mode = price == null ? "unset" : "own";
  } else if (!(price == null ? prev.price == null : prev.price != null && sameMoney(price, prev.price))) {
    // Changed by hand: compared with the lines as the staff saw them.
    edited = true;
    filled = false;
    mode = price == null ? "unset" : price > 0 && !prev.waiting && sameMoney(price, prev.subtotal) ? "sum" : "own";
  } else {
    mode = prev.mode;
  }

  // Opening an order never changes a price it has, however late its lines are priced.
  if (price != null && !filled && (prev == null || input.untouched)) {
    // Equal to the priced part by chance while a line waits: not the line sum. 0 lei typed is a price.
    const isSum: boolean = sameMoney(price, subtotal) && (edited ? !waiting && price > 0 : !waiting || price === 0);
    return done(isSum ? "sum" : "own");
  }

  const linesChanged: boolean =
    prev == null || !sameMoney(prev.subtotal, subtotal) || prev.allLinesPriced !== allLinesPriced || prev.waiting !== waiting;
  if (!linesChanged || mode === "own") return done(mode);

  if (mode === "unset") return subtotal > 0 && allLinesPriced ? done("sum", "fill") : done(mode);
  // The price follows the lines.
  if (waiting || (subtotal < 0.005 && !allLinesPriced)) {
    // Never the sum of the other lines alone. The staff's own typing stays, also when it was the line sum.
    if (price == null) return done(mode);
    return input.priceTyped ? done("own") : done(mode, "clear");
  }
  // No rows, or rows that cost nothing until they are filled in: the price is not erased, and follows again later.
  if (subtotal < 0.005) return done(mode);
  return price != null && sameMoney(price, subtotal) ? done(mode) : done(mode, "fill");
}
