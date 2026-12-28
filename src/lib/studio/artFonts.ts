/**
 * Russian letters for the Latin-only display fonts of the drawn mug templates (`mugArtTemplates.ts`). The fonts
 * themselves are in the catalogue (`fontCatalog.ts`) and registered in `studioNextFonts.ts`.
 *
 * Changed files carry a name of their own inside (OFL): Shrikhand and Titan One got the Romanian ș / ț they lack.
 */

/** Cyrillic-only files that stand in for a Latin-only font above; never offered in a picker. */
export const STUDIO_PARTNER_FONTS: readonly { family: string; cssVar: string }[] = [
  { family: "Serif Cyrillic", cssVar: "var(--font-studio-serif-cyr)" },
  { family: "Oswald Cyrillic", cssVar: "var(--font-studio-oswald-cyr)" },
  { family: "Kelly Slab Cyrillic", cssVar: "var(--font-studio-kelly-cyr)" },
  { family: "Great Vibes Cyrillic", cssVar: "var(--font-studio-vibes-cyr)" },
];

/** A font without Cyrillic → the one of the same mood its Russian letters are drawn with (second in the canvas font stack). */
const PARTNER: Readonly<Record<string, string>> = {
  Shrikhand: "Lobster",
  "Titan One": "Rubik Black",
  Graduate: "Kelly Slab Cyrillic",
  "Bebas Neue": "Oswald Cyrillic",
  "Pinyon Script": "Great Vibes Cyrillic",
  "Great Vibes": "Great Vibes Cyrillic",
  "DM Serif Display": "Serif Cyrillic",
  "Bodoni Moda": "Serif Cyrillic",
};

export function cyrillicPartner(family: string): string | null {
  return PARTNER[family] ?? null;
}

/** The fonts a text is really drawn with: its own, and the Cyrillic partner when it has Russian letters. */
export function familiesFor(family: string, text: string): string[] {
  const p: string | null = cyrillicPartner(family);
  return p && /[\u0400-\u04ff]/.test(text) ? [family, p] : [family];
}
