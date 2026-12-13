import type { StudioLocalized } from "./i18n";
import type { StudioTemplate, TplLayer, TplShape } from "./templates";

/**
 * Templates that run ALONG the thermos (`band`, 170 × 25 mm, 6.8 : 1): drawn as
 * one line from the lid (left) to the foot (right), read with the thermos lying
 * down. The message sits in the middle, figures run along the strip beside it.
 *
 * Drawn for a white body, always without a background: on the red, gold and
 * black ones `inkForProduct` gives whatever would be lost the white or navy ink,
 * and puts the colours back when the customer returns to white.
 *
 * Logo spots take a 3 : 1 logo at 65 × 21 mm alone, 42 × 14 mm beside the name.
 *
 * Sizes are shares of the height (25 mm): 0.2 ≈ 14 pt, nothing under 0.17 (12 pt).
 */

const L = (ro: string, ru: string, en: string): StudioLocalized => ({ ro, ru, en });
const NAVY = "#14213d";
const RED = "#c62839";
const GOLD = "#b98a14";
const ICE = "#2f6fb5";

const S_NAME = L("Numele tău", "Ваше имя", "Your name");
const S_COMPANY = L("Compania ta", "Ваша компания", "Your company");

const at = (shape: TplShape["shape"], cx: number, cy: number, size: number, fill: string, rot = 0): TplShape => ({ k: "shape", shape, sq: [cx, cy, size], fill, ...(rot ? { rot } : {}) });

/** Little figures along the strip on both sides of the message, alternating high and low. */
function beside(shape: TplShape["shape"], fill: string, opts: { from: number; n: number; big: number; small: number }): TplLayer[] {
  const step: number = (opts.from - 0.03) / opts.n;
  return Array.from({ length: opts.n }, (_, i) => {
    const x: number = opts.from - step * i;
    const high: boolean = i % 2 === 0;
    const size: number = high ? opts.big : opts.small;
    return [at(shape, x, high ? 0.36 : 0.66, size, fill), at(shape, 1 - x, high ? 0.36 : 0.66, size, fill)];
  }).flat();
}

export const BAND_TEMPLATES: readonly StudioTemplate[] = [
  {
    id: "band-name",
    occasion: "birthday",
    name: L("Doar numele", "Только имя", "Just the name"),
    background: null,
    layouts: {
      band: [{ k: "text", cx: 0.5, cy: 0.5, w: 0.9, size: 0.68, font: "Lobster", color: NAVY, bind: "name", text: S_NAME, bold: false }],
    },
  },
  {
    id: "band-wish",
    occasion: "school",
    name: L("Mesajul tău", "Ваша надпись", "Your message"),
    background: null,
    layouts: {
      band: [{ k: "text", cx: 0.5, cy: 0.5, w: 0.94, size: 0.7, font: "Lobster", color: NAVY, text: L("Cea mai bună dirigintă!", "Лучшему учителю!", "Best teacher ever!"), bold: false }],
    },
  },
  {
    id: "band-photo-text",
    occasion: "love",
    name: L("Fotografie și mesaj", "Фото и пожелание", "Photo & message"),
    background: null,
    layouts: {
      band: [
        { k: "photo", sq: [0.27, 0.5, 0.88], mask: "circle" },
        { k: "text", cx: 0.67, cy: 0.32, w: 0.62, size: 0.46, font: "Lobster", color: RED, text: L("Cu drag,", "С любовью,", "With love,"), bold: false, align: "left" },
        { k: "text", cx: 0.67, cy: 0.73, w: 0.62, size: 0.3, font: "Montserrat", color: NAVY, bind: "name", text: S_NAME, align: "left" },
      ],
    },
  },
  {
    id: "band-logo",
    occasion: "corporate",
    name: L("Logo și linii", "Логотип и линии", "Logo & lines"),
    background: null,
    layouts: {
      band: [
        { k: "shape", shape: "rect", box: [0.03, 0.48, 0.21, 0.04], fill: GOLD },
        { k: "photo", box: [0.27, 0.07, 0.46, 0.86], mask: "rect", logo: true },
        { k: "shape", shape: "rect", box: [0.76, 0.48, 0.21, 0.04], fill: GOLD },
      ],
    },
  },
  {
    id: "band-logo-text",
    occasion: "corporate",
    name: L("Logo și companie", "Логотип и компания", "Logo & company"),
    background: null,
    layouts: {
      band: [
        { k: "photo", box: [0.09, 0.08, 0.25, 0.84], mask: "rect", logo: true, hug: true },
        { k: "text", cx: 0.67, cy: 0.34, w: 0.6, size: 0.42, font: "Montserrat", color: NAVY, bind: "company", text: S_COMPANY, align: "left" },
        { k: "text", cx: 0.67, cy: 0.75, w: 0.6, size: 0.27, font: "Open Sans", color: NAVY, bind: "site", text: L("site-ul-tau.md", "vash-sait.md", "your-site.md"), align: "left", bold: false },
      ],
    },
  },
  {
    id: "band-company",
    occasion: "business",
    name: L("Companie și contacte", "Компания и контакты", "Company & contacts"),
    background: null,
    layouts: {
      band: [
        { k: "text", cx: 0.5, cy: 0.32, w: 0.9, size: 0.44, font: "Montserrat", color: NAVY, bind: "company", text: S_COMPANY },
        { k: "shape", shape: "rect", box: [0.42, 0.575, 0.16, 0.025], fill: GOLD },
        { k: "text", cx: 0.5, cy: 0.79, w: 0.9, size: 0.26, font: "Open Sans", color: NAVY, bind: "phone", text: L("+373 60 000 000", "+373 60 000 000", "+373 60 000 000") },
      ],
    },
  },
  {
    id: "band-birthday",
    occasion: "birthday",
    name: L("La mulți ani", "С днём рождения", "Happy birthday"),
    background: null,
    layouts: {
      band: [
        ...beside("star", GOLD, { from: 0.17, n: 3, big: 0.36, small: 0.24 }),
        { k: "text", cx: 0.5, cy: 0.34, w: 0.62, size: 0.5, font: "Lobster", color: RED, text: L("La mulți ani!", "С днём рождения!", "Happy birthday!"), bold: false },
        { k: "text", cx: 0.5, cy: 0.79, w: 0.5, size: 0.28, font: "Montserrat", color: NAVY, bind: "name", text: S_NAME },
      ],
    },
  },
  {
    id: "band-winter",
    occasion: "xmas",
    name: L("Fulgi de zăpadă", "Снежинки", "Snowflakes"),
    background: null,
    layouts: {
      band: [
        ...beside("snowflake", ICE, { from: 0.18, n: 3, big: 0.46, small: 0.3 }),
        { k: "text", cx: 0.5, cy: 0.35, w: 0.62, size: 0.46, font: "Playfair Display", color: RED, text: L("Crăciun fericit!", "С Рождеством!", "Merry Christmas!"), italic: true },
        { k: "text", cx: 0.5, cy: 0.78, w: 0.5, size: 0.25, font: "Montserrat", color: NAVY, bind: "name", text: L("Familia Popescu", "Семья Поповых", "The Smith family") },
      ],
    },
  },
  {
    id: "band-hearts",
    occasion: "love",
    name: L("Inimi și nume", "Сердечки и имя", "Hearts & name"),
    background: null,
    layouts: {
      band: [
        ...beside("heart", RED, { from: 0.27, n: 5, big: 0.38, small: 0.24 }),
        { k: "text", cx: 0.5, cy: 0.5, w: 0.4, size: 0.68, font: "Caveat", color: NAVY, bind: "name", text: S_NAME },
      ],
    },
  },
];
