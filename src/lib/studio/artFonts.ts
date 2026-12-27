import type { FontOption } from "@/lib/editor/editorPalette";

/**
 * Display fonts of the drawn mug templates (`mugArtTemplates.ts`), Studio only: the other editors, their pickers and
 * the admin's Google Fonts loader do not know them. Self-hosted like the rest (`src/fonts`, registered in
 * `editorNextFonts.ts`), each file one weight, so a template asks for them with `bold: false`.
 *
 * Changed files carry a name of their own inside (OFL): Shrikhand and Titan One got the Romanian ș / ț they lack.
 */
export const STUDIO_ART_FONTS: readonly FontOption[] = [
  { id: "rubik", label: "Rubik", family: "Rubik", cssVar: "var(--font-mug-rubik)", googleParam: "Rubik:wght@400;700", fallback: "sans-serif" },
  { id: "rubikBlack", label: "Rubik Black", family: "Rubik Black", cssVar: "var(--font-mug-rubik-black)", googleParam: "Rubik:wght@900", fallback: "sans-serif" },
  { id: "unbounded", label: "Unbounded", family: "Unbounded", cssVar: "var(--font-mug-unbounded)", googleParam: "Unbounded:wght@800", fallback: "sans-serif" },
  { id: "bebasNeue", label: "Bebas Neue", family: "Bebas Neue", cssVar: "var(--font-mug-bebas-neue)", googleParam: "Bebas+Neue", fallback: "sans-serif" },
  { id: "graduate", label: "Graduate", family: "Graduate", cssVar: "var(--font-mug-graduate)", googleParam: "Graduate", fallback: "serif" },
  { id: "dmSerif", label: "DM Serif Display", family: "DM Serif Display", cssVar: "var(--font-mug-dm-serif)", googleParam: "DM+Serif+Display:ital@0;1", fallback: "serif" },
  { id: "bodoniModa", label: "Bodoni Moda", family: "Bodoni Moda", cssVar: "var(--font-mug-bodoni)", googleParam: "Bodoni+Moda:wght@800", fallback: "serif" },
  { id: "shrikhand", label: "Shrikhand", family: "Shrikhand", cssVar: "var(--font-mug-shrikhand)", googleParam: "Shrikhand", fallback: "cursive" },
  { id: "titanOne", label: "Titan One", family: "Titan One", cssVar: "var(--font-mug-titan-one)", googleParam: "Titan+One", fallback: "cursive" },
  { id: "pinyonScript", label: "Pinyon Script", family: "Pinyon Script", cssVar: "var(--font-mug-pinyon)", googleParam: "Pinyon+Script", fallback: "cursive" },
];

/** Cyrillic-only files that stand in for a Latin-only font above; never offered in a picker. */
export const STUDIO_PARTNER_FONTS: readonly { family: string; cssVar: string }[] = [
  { family: "Serif Cyrillic", cssVar: "var(--font-mug-serif-cyr)" },
  { family: "Oswald Cyrillic", cssVar: "var(--font-mug-oswald-cyr)" },
  { family: "Kelly Slab Cyrillic", cssVar: "var(--font-mug-kelly-cyr)" },
  { family: "Great Vibes Cyrillic", cssVar: "var(--font-mug-vibes-cyr)" },
];

/** A font without Cyrillic → the one of the same mood its Russian letters are drawn with (second in the canvas font stack). */
const PARTNER: Readonly<Record<string, string>> = {
  Shrikhand: "Lobster",
  "Titan One": "Rubik Black",
  Graduate: "Kelly Slab Cyrillic",
  "Bebas Neue": "Oswald Cyrillic",
  "Pinyon Script": "Great Vibes Cyrillic",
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
