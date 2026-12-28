/**
 * Mugs coloured outside and white only where they are printed (a white patch round the body, owner's «cana neagra»):
 * designs are made on white, but the mug is not a white one: no full-wrap template for white mugs, and the handle, the
 * inside and the rim are the mug's own colour. Its catalogue card gives the white of the patch as the body colour, so
 * the SKU, or a name that says «black» over colours nobody filled in, is what marks it. Pure.
 */
const PATCH_MUG_SKUS: ReadonlySet<string> = new Set(["CASDAS-320"]);

/** Colour of the mug round its patch (the catalogue's black). */
export const PATCH_MUG_HEX = "#1c1c1c";

/** The colours a mug card starts with (`MugOption`): still there, they say nothing about the mug. */
const UNTOUCHED = { bodyColorHex: "#f5f5f0", handleColorHex: "#a8a29e" } as const;

const BLACK = /neagr|чёрн|черн|\bblack\b/i;
/** Another colour, or black in one part only. */
const NOT_ALL_BLACK = /\balb[aăe]?\b|бел|white|interior|inside|внутр|margin|\brim\b|обод|кант|m[âa]ner|ручк|handle|magic|маг/i;

type Card = Record<string, unknown> | null | undefined;
const same = (v: unknown, hex: string): boolean => typeof v === "string" && v.toLowerCase() === hex;

/** The mug's own colour round its white print patch; null for every other mug. */
export function patchMugShell(card: Card): string | null {
  if (!card) return null;
  if (typeof card.sku === "string" && PATCH_MUG_SKUS.has(card.sku.trim().toUpperCase())) return PATCH_MUG_HEX;
  if (!same(card.bodyColorHex, UNTOUCHED.bodyColorHex) || !same(card.handleColorHex, UNTOUCHED.handleColorHex)) return null;
  const names: string = [card.nameRo, card.nameRu, card.nameEn, card.name].filter((n) => typeof n === "string").join(" | ");
  return BLACK.test(names) && !NOT_ALL_BLACK.test(names) ? PATCH_MUG_HEX : null;
}
