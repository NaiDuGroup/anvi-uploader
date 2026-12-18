import { StockUnit, unitAllowsFractions } from "./kinds";

/** Fractional units (m, ml, g) keep 3 decimals, matching `Decimal(14, 3)`. */
export const QUANTITY_DECIMALS = 3;
export const MAX_STOCK_QUANTITY = 99_999_999;

export type QuantityProblem = "not_a_number" | "not_positive" | "negative" | "must_be_whole" | "too_many_decimals" | "too_large";

/**
 * Why `value` is not a valid quantity for `unit`, or null when it is.
 * `allowZero` is for counted stock (inventory) where 0 is a real answer.
 */
export function quantityProblem(
  value: number,
  unit: StockUnit,
  opts: { allowZero?: boolean } = {},
): QuantityProblem | null {
  if (!Number.isFinite(value)) return "not_a_number";
  if (value < 0) return "negative";
  if (value === 0 && !opts.allowZero) return "not_positive";
  if (value > MAX_STOCK_QUANTITY) return "too_large";
  if (!unitAllowsFractions(unit)) {
    return Number.isInteger(value) ? null : "must_be_whole";
  }
  const scaled: number = value * 10 ** QUANTITY_DECIMALS;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6 ? null : "too_many_decimals";
}

export function isValidQuantity(value: number, unit: StockUnit, opts: { allowZero?: boolean } = {}): boolean {
  return quantityProblem(value, unit, opts) === null;
}

/** Longest text a quantity field keeps; anything longer is not a stock quantity anyway. */
const MAX_QUANTITY_TEXT = 20;
/** Optional minus, digits, one «.» or «,» separator (`"1,5"`, `"20.000"`, `".5"`). */
const QUANTITY_TEXT = /^(-?)(\d*)(?:[.,](\d*))?$/;
/** Digits grouped by spaces as Excel prints them with a Russian/Romanian locale: `"1 250"`, `"12 000,5"`. */
const GROUPED_QUANTITY_TEXT = /^-?\d{1,3}(?:\s\d{3})+(?:[.,]\d*)?$/;

export type QuantityRead =
  | { kind: "empty" }
  | { kind: "ok"; value: number }
  | { kind: "invalid"; problem: QuantityProblem };

/**
 * Strict reading of a typed or imported quantity. Never guesses: digits are
 * never dropped or merged, so the magnitude can't change silently.
 * - `"20"`, `" 20 "`, `"20,00"`, `"20.0"`, `"20,000"` → 20 (a «,» or «.» is
 *   always the decimal separator, as in m / ml / g; thousands separators are not expected);
 * - `"1 250"` (space-grouped digits from Excel) → 1250;
 * - `"1.5"` pcs → `must_be_whole`, `"-5"` → `negative`, `"abc"` / `"1.2.3"` → `not_a_number`.
 */
export function readQuantity(raw: string, unit: StockUnit, opts: { allowZero?: boolean } = {}): QuantityRead {
  let s: string = raw.trim();
  if (s === "") return { kind: "empty" };
  if (/\s/.test(s)) {
    if (!GROUPED_QUANTITY_TEXT.test(s)) return { kind: "invalid", problem: "not_a_number" };
    s = s.replace(/\s/g, "");
  }
  const m: RegExpExecArray | null = QUANTITY_TEXT.exec(s);
  const intPart: string = m?.[2] ?? "";
  const fracPart: string = m?.[3] ?? "";
  if (!m || (intPart === "" && fracPart === "")) return { kind: "invalid", problem: "not_a_number" };
  if (m[1] === "-") return { kind: "invalid", problem: "negative" };
  const value: number = Number(`${intPart || "0"}.${fracPart || "0"}`);
  const problem: QuantityProblem | null = quantityProblem(value, unit, opts);
  return problem ? { kind: "invalid", problem } : { kind: "ok", value };
}

/**
 * What a quantity field keeps of what was typed. Nothing is stripped (a
 * stripped «.» or «-» turned «1.5» into 15 and «-5» into 5): the text stays
 * as typed so {@link quantityInputProblem} can say what is wrong. A clean
 * number only gets «,» shown as «.».
 */
export function sanitizeQuantityInput(raw: string): string {
  const s: string = raw.slice(0, MAX_QUANTITY_TEXT);
  return QUANTITY_TEXT.test(s) ? s.replace(",", ".") : s;
}

/** Parse a typed quantity; null when empty or invalid for the unit. */
export function parseQuantityInput(
  raw: string,
  unit: StockUnit,
  opts: { allowZero?: boolean } = {},
): number | null {
  const r: QuantityRead = readQuantity(raw, unit, opts);
  return r.kind === "ok" ? r.value : null;
}

/** Why a filled-in quantity field is wrong; null when it is empty or valid. */
export function quantityInputProblem(
  raw: string,
  unit: StockUnit,
  opts: { allowZero?: boolean } = {},
): QuantityProblem | null {
  const r: QuantityRead = readQuantity(raw, unit, opts);
  return r.kind === "invalid" ? r.problem : null;
}

/** Display a quantity: integers as is, fractions with up to 3 decimals. */
export function formatQuantity(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}
