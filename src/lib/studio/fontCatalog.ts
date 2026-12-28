import { FONT_OPTIONS, type FontFallback } from "@/lib/editor/editorPalette";
import type { ShopLang } from "@/lib/storefront/i18n";

/**
 * Fonts of the Studio: the shared editor fonts (`FONT_OPTIONS`, also used by
 * the old editors and the admin) plus the ones registered in
 * `studioNextFonts.ts`, sorted by mood for the font picker.
 */

export const STUDIO_FONT_MOODS = ["strict", "elegant", "festive", "hand", "kids", "poster"] as const;
export type StudioFontMood = (typeof STUDIO_FONT_MOODS)[number];

export interface StudioFont {
  readonly id: string;
  readonly label: string;
  /** Name kept in the document (`fontFamily`). */
  readonly family: string;
  readonly cssVar: string;
  readonly fallback: FontFallback;
  readonly mood: StudioFontMood;
  /** No Cyrillic letters in the font. */
  readonly latinOnly?: boolean;
}

const MOOD_OF_SHARED: Readonly<Record<string, StudioFontMood>> = {
  roboto: "strict",
  openSans: "strict",
  montserrat: "strict",
  josefinSans: "strict",
  jost: "strict",
  playfair: "elegant",
  merriweather: "elegant",
  cormorant: "elegant",
  marcellus: "elegant",
  lobster: "festive",
  pacifico: "festive",
  dancingScript: "festive",
  greatVibes: "festive",
  alexBrush: "festive",
  parisienne: "festive",
  caveat: "hand",
  comfortaa: "kids",
  quicksand: "kids",
  oswald: "poster",
};

export const STUDIO_ONLY_FONTS: readonly StudioFont[] = [
  { id: "raleway", label: "Raleway", family: "Raleway", cssVar: "var(--font-studio-raleway)", fallback: "sans-serif", mood: "strict" },
  { id: "rubik", label: "Rubik", family: "Rubik", cssVar: "var(--font-studio-rubik)", fallback: "sans-serif", mood: "strict" },
  { id: "exo2", label: "Exo 2", family: "Exo 2", cssVar: "var(--font-studio-exo2)", fallback: "sans-serif", mood: "strict" },
  { id: "firaSansCondensed", label: "Fira Sans Condensed", family: "Fira Sans Condensed", cssVar: "var(--font-studio-fira-sans-condensed)", fallback: "sans-serif", mood: "strict" },
  { id: "tenorSans", label: "Tenor Sans", family: "Tenor Sans", cssVar: "var(--font-studio-tenor-sans)", fallback: "sans-serif", mood: "strict" },
  { id: "lora", label: "Lora", family: "Lora", cssVar: "var(--font-studio-lora)", fallback: "serif", mood: "elegant" },
  { id: "spectral", label: "Spectral", family: "Spectral", cssVar: "var(--font-studio-spectral)", fallback: "serif", mood: "elegant" },
  { id: "oldStandard", label: "Old Standard", family: "Old Standard", cssVar: "var(--font-studio-old-standard)", fallback: "serif", mood: "elegant" },
  { id: "forum", label: "Forum", family: "Forum", cssVar: "var(--font-studio-forum)", fallback: "serif", mood: "elegant" },
  { id: "kurale", label: "Kurale", family: "Kurale", cssVar: "var(--font-studio-kurale)", fallback: "serif", mood: "elegant" },
  { id: "gabriela", label: "Gabriela", family: "Gabriela", cssVar: "var(--font-studio-gabriela)", fallback: "serif", mood: "elegant" },
  { id: "yesevaOne", label: "Yeseva One", family: "Yeseva One", cssVar: "var(--font-studio-yeseva-one)", fallback: "serif", mood: "elegant" },
  { id: "poiretOne", label: "Poiret One", family: "Poiret One", cssVar: "var(--font-studio-poiret-one)", fallback: "sans-serif", mood: "elegant" },
  { id: "dmSerifDisplay", label: "DM Serif Display", family: "DM Serif Display", cssVar: "var(--font-studio-dm-serif-display)", fallback: "serif", mood: "elegant", latinOnly: true },
  { id: "bodoniModa", label: "Bodoni Moda", family: "Bodoni Moda", cssVar: "var(--font-studio-bodoni-moda)", fallback: "serif", mood: "elegant", latinOnly: true },
  { id: "comforter", label: "Comforter", family: "Comforter", cssVar: "var(--font-studio-comforter)", fallback: "cursive", mood: "festive" },
  { id: "comforterBrush", label: "Comforter Brush", family: "Comforter Brush", cssVar: "var(--font-studio-comforter-brush)", fallback: "cursive", mood: "festive" },
  { id: "pattaya", label: "Pattaya", family: "Pattaya", cssVar: "var(--font-studio-pattaya)", fallback: "cursive", mood: "festive" },
  { id: "allura", label: "Allura", family: "Allura", cssVar: "var(--font-studio-allura)", fallback: "cursive", mood: "festive", latinOnly: true },
  { id: "pinyonScript", label: "Pinyon Script", family: "Pinyon Script", cssVar: "var(--font-studio-pinyon-script)", fallback: "cursive", mood: "festive", latinOnly: true },
  { id: "shrikhand", label: "Shrikhand", family: "Shrikhand", cssVar: "var(--font-studio-shrikhand)", fallback: "cursive", mood: "festive", latinOnly: true },
  { id: "badScript", label: "Bad Script", family: "Bad Script", cssVar: "var(--font-studio-bad-script)", fallback: "cursive", mood: "hand" },
  { id: "amaticSc", label: "Amatic SC", family: "Amatic SC", cssVar: "var(--font-studio-amatic-sc)", fallback: "cursive", mood: "hand" },
  { id: "shantellSans", label: "Shantell Sans", family: "Shantell Sans", cssVar: "var(--font-studio-shantell-sans)", fallback: "cursive", mood: "hand" },
  { id: "nunito", label: "Nunito", family: "Nunito", cssVar: "var(--font-studio-nunito)", fallback: "sans-serif", mood: "kids" },
  { id: "balsamiqSans", label: "Balsamiq Sans", family: "Balsamiq Sans", cssVar: "var(--font-studio-balsamiq-sans)", fallback: "cursive", mood: "kids" },
  { id: "playpenSans", label: "Playpen Sans", family: "Playpen Sans", cssVar: "var(--font-studio-playpen-sans)", fallback: "cursive", mood: "kids" },
  { id: "rubikBubbles", label: "Rubik Bubbles", family: "Rubik Bubbles", cssVar: "var(--font-studio-rubik-bubbles)", fallback: "sans-serif", mood: "kids" },
  { id: "titanOne", label: "Titan One", family: "Titan One", cssVar: "var(--font-studio-titan-one)", fallback: "sans-serif", mood: "kids", latinOnly: true },
  { id: "unbounded", label: "Unbounded", family: "Unbounded", cssVar: "var(--font-studio-unbounded)", fallback: "sans-serif", mood: "poster" },
  { id: "bebasNeue", label: "Bebas Neue", family: "Bebas Neue", cssVar: "var(--font-studio-bebas-neue)", fallback: "sans-serif", mood: "poster", latinOnly: true },
  { id: "rubikMonoOne", label: "Rubik Mono One", family: "Rubik Mono One", cssVar: "var(--font-studio-rubik-mono-one)", fallback: "sans-serif", mood: "poster" },
  { id: "delaGothicOne", label: "Dela Gothic One", family: "Dela Gothic One", cssVar: "var(--font-studio-dela-gothic-one)", fallback: "sans-serif", mood: "poster" },
  { id: "tektur", label: "Tektur", family: "Tektur", cssVar: "var(--font-studio-tektur)", fallback: "sans-serif", mood: "poster" },
  { id: "seymourOne", label: "Seymour One", family: "Seymour One", cssVar: "var(--font-studio-seymour-one)", fallback: "sans-serif", mood: "poster" },
  { id: "rubikWetPaint", label: "Rubik Wet Paint", family: "Rubik Wet Paint", cssVar: "var(--font-studio-rubik-wet-paint)", fallback: "sans-serif", mood: "poster" },
  { id: "rubikBlack", label: "Rubik Black", family: "Rubik Black", cssVar: "var(--font-studio-rubik-black)", fallback: "sans-serif", mood: "poster" },
  { id: "graduate", label: "Graduate", family: "Graduate", cssVar: "var(--font-studio-graduate)", fallback: "serif", mood: "poster", latinOnly: true },
];

export const STUDIO_FONTS: readonly StudioFont[] = [
  ...FONT_OPTIONS.map((f) => ({
    id: f.id,
    label: f.label,
    family: f.family,
    cssVar: f.cssVar,
    fallback: f.fallback,
    mood: MOOD_OF_SHARED[f.id] ?? "strict",
    ...(f.latinOnly ? { latinOnly: true } : {}),
  })),
  ...STUDIO_ONLY_FONTS,
];

/** Not offered any more, still drawn in the layouts that use it: Parisienne has no ș / ț. */
const RETIRED_FONTS: ReadonlySet<string> = new Set(["parisienne"]);

const MOOD_NAMES: Record<ShopLang, Record<StudioFontMood, string>> = {
  ro: { strict: "Simple", elegant: "Elegante", festive: "Festive", hand: "De mână", kids: "Pentru copii", poster: "De afiș" },
  ru: { strict: "Строгие", elegant: "Элегантные", festive: "Праздничные", hand: "Рукописные", kids: "Детские", poster: "Плакатные" },
  en: { strict: "Clean", elegant: "Elegant", festive: "Festive", hand: "Handwritten", kids: "For kids", poster: "Poster" },
};

export function fontMoodName(mood: StudioFontMood, lang: ShopLang): string {
  return MOOD_NAMES[lang][mood];
}

export function studioFontByFamily(family: string): StudioFont | null {
  return STUDIO_FONTS.find((f) => f.family === family) ?? null;
}

/** CSS `font-family` of a font on a Studio page. */
export function studioFontCss(font: StudioFont): string {
  return `${font.cssVar}, ${font.fallback}`;
}

export function hasCyrillic(text: string): boolean {
  return /[\u0400-\u04ff]/.test(text);
}

/** Lower case, no accents: «De mână» is found by «mana». */
const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/**
 * Fonts the picker lists: of one mood (null = all) and matching the search
 * (name of the font or of its mood, in any language of the shop). With a
 * Cyrillic text the fonts without Cyrillic go last.
 */
export function pickStudioFonts(opts: { mood: StudioFontMood | null; query: string; text: string }): StudioFont[] {
  const words: string[] = plain(opts.query).split(/\s+/).filter(Boolean);
  const found = STUDIO_FONTS.filter((f) => {
    if (RETIRED_FONTS.has(f.id)) return false;
    if (opts.mood && f.mood !== opts.mood) return false;
    if (words.length === 0) return true;
    const hay: string = plain([f.label, ...(["ro", "ru", "en"] as const).map((l) => MOOD_NAMES[l][f.mood])].join(" "));
    return words.every((w) => hay.includes(w));
  });
  if (!hasCyrillic(opts.text)) return found;
  return [...found.filter((f) => !f.latinOnly), ...found.filter((f) => f.latinOnly)];
}

/** Ready pairs «heading + line under it»; every font has Cyrillic and ș / ț. */
export interface StudioFontPair {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  /** The heading in bold; not for fonts of one weight (the browser only smears them). */
  readonly bold?: boolean;
  /** A very wide heading font: smaller on the button. */
  readonly wide?: boolean;
}

export const STUDIO_FONT_PAIRS: readonly StudioFontPair[] = [
  { id: "classic", title: "Playfair Display", body: "Montserrat", bold: true },
  { id: "wedding", title: "Comforter", body: "Forum" },
  { id: "festive", title: "Lobster", body: "Open Sans" },
  { id: "soft", title: "Yeseva One", body: "Lora" },
  { id: "hand", title: "Caveat", body: "Nunito", bold: true },
  { id: "kids", title: "Rubik Bubbles", body: "Balsamiq Sans", wide: true },
  { id: "business", title: "Raleway", body: "Roboto", bold: true },
  { id: "poster", title: "Unbounded", body: "Rubik", bold: true, wide: true },
];
