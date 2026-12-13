/**
 * The quantity staff write into a file name («A4, 200g mat, 37 buc.jpg»), read
 * strictly: the order wizard asks a required question from it, so a wrong hit
 * costs more than a missed one. Only a number next to a word for «pieces»
 * counts — never a bare «x20» (in real names a size), «копия», «(2)», a year,
 * a paper weight or a phone number. `parseQuantity` (type-hint prefill) stays
 * the looser reader. Pure and client-safe.
 */
import { normalizeHintText } from "./orderTypeHint";

const MAX_QUANTITY = 20000;

/**
 * «buc», «bucata», «bucăți» and whatever else follows a number in real names:
 * typos (buccc, buctttti, bucataa, bucmm, buccati, a Cyrillic «с») and letters
 * added to make the name unique (bucnm) — but not other words on «buc-»
 * (București, buchet, bucătărie, buclă). Also «шт», «pcs», «экз».
 */
const UNIT =
  "(?:bu[ckс](?!ur|ov|atar|h|l|e|s)[a-zс]*|шт+(?:ук[аи]?|к)?|sht|pcs|экз(?:емпляр[а-я]*)?|exemplar(?:e|ul)?)(?![a-zа-я])";

/** «4 шт на листе А4», «4 buc pe foaie»: how many on a sheet, not how many to print. */
const PER_SHEET = "(?! ?(?:на|pe)(?: o| un)? ?(?:лист|foaie|coala))";

const NAMED = new RegExp(`(\\d+)[ \\-–—.,]{0,3}(?:de )?${UNIT}${PER_SHEET}`, "g");

/** «cate 5 bucati de fiecare», «2 buc fiecare», «по 10 шт», «каждого»: per design, not the total. */
const EACH = /(?<![a-zа-я])(?:cite|cate|fie ?care|fiecar[a-z]*|each|кажд[а-я]*|(?:по|po) \d+ ?(?:шт|экз|buc))/;
/** «puzzle A4 120 buc»: the pieces of one puzzle. */
const PUZZLE = /puzzle|пазл/;
/** «taiate fiecare aparte» — each one cut on its own: says nothing about the quantity. */
const EACH_APART = /fie ?car[a-z]* (?:aparte|separat)/g;

/** A link shows its last path part only: ids and query strings are never a quantity. */
function nameOf(raw: string): string {
  if (!/^https?:\/\//i.test(raw)) return raw;
  const last = raw.split(/[?#]/)[0]!.split("/").pop() ?? "";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** Every distinct quantity named in the text. */
function quantitiesIn(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.matchAll(NAMED)) {
    const before = text.slice(0, m.index);
    const digits = m[1]!;
    // «10x15 buc» is a size; «x20 buc» with nothing before the x is a quantity.
    if (/\d\s?(?:cm|см|mm|мм)?\s?[x×х*]\s?$/.test(before)) continue;
    // «1.000», «2,5», and «A4 buc» (the paper, not four pieces).
    if (/\d[.,]$/.test(before) || (digits.length === 1 && /(?:^|[^a-zа-я])a$/.test(before))) continue;
    // «1 500 buc»: 1500 or 500 — not clear.
    if (digits.length === 3 && /(?:^|[^\d.,a-zа-я])\d $/.test(before)) continue;
    const n = Number(digits);
    // «300 - 400 шт»: a range («9x5 - 100 buc» is a size and a quantity).
    const from = /(?:^|[^\dx×х*.,a-zа-я])([1-9]\d*) ?[-–] ?$/.exec(before);
    if (from && Number(from[1]) < n) continue;
    if (digits.length <= 5 && n >= 1 && n <= MAX_QUANTITY) out.add(n);
  }
  return out;
}

/**
 * The quantity the file name(s) of ONE line clearly state, else null. Front and
 * back both saying 108 are 108; two different numbers are not clear → null.
 */
export function namedQuantity(fileNames: readonly (string | null | undefined)[]): number | null {
  const found = new Set<number>();
  for (const raw of fileNames) {
    if (!raw) continue;
    const text = normalizeHintText(nameOf(raw.normalize("NFC"))).replace(EACH_APART, " ");
    if (EACH.test(text) || PUZZLE.test(text)) return null;
    for (const n of quantitiesIn(text)) found.add(n);
  }
  return found.size === 1 ? [...found][0]! : null;
}

/**
 * The named quantity of a line ordered as ONE piece, or null when there is
 * nothing to point at. DTF counts garments by size and a «Набор» has its own
 * number of sets, so neither is compared with the name.
 */
export function quantityOnlyInName(line: {
  productType: string;
  quantity: number | null;
  fileNames: readonly (string | null | undefined)[];
  inGiftSet?: boolean;
}): number | null {
  if (line.quantity !== 1 || line.inGiftSet || line.productType === "dtf_apparel") return null;
  const named = namedQuantity(line.fileNames);
  return named != null && named > 1 ? named : null;
}

export type NamedPaperFormat = "A3" | "A4" | "A5" | "A6";

/** The one paper format (A3–A6) the file names state; «A3+» / «SRA3», or two different formats → null. */
export function namedPaperFormat(fileNames: readonly (string | null | undefined)[]): NamedPaperFormat | null {
  const found = new Set<string>();
  for (const raw of fileNames) {
    if (!raw) continue;
    const text = normalizeHintText(nameOf(raw.normalize("NFC")).replace(/[aа][3-6] ?\+/gi, " "));
    for (const m of text.matchAll(/(?<![a-zа-я0-9])a([0-6])(?![a-zа-я0-9])/g)) found.add(`A${m[1]}`);
  }
  const only = found.size === 1 ? [...found][0]! : null;
  return only && only >= "A3" ? (only as NamedPaperFormat) : null;
}
