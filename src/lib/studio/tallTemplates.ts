import type { StudioLocalized } from "./i18n";
import type { StudioTemplate } from "./templates";

/**
 * Templates that stand upright on the thermos (`tall`, 25 × 170 mm): short
 * texts read without turning it. Lines are at most ~21 mm wide, so names break
 * into lines and letters go one under another instead of shrinking
 * (`thermosText.ts`). Content sits together a little above the middle, where a
 * hand does not cover it.
 *
 * Sizes are shares of the width (25 mm): 0.2 ≈ 14 pt. Positions: shares of 25 and 170.
 * Colours as in `bandTemplates.ts`: drawn for a white body, `productInk.ts` does the others.
 */

const L = (ro: string, ru: string, en: string): StudioLocalized => ({ ro, ru, en });
const NAVY = "#14213d";
const RED = "#c62839";
const GOLD = "#b98a14";

const S_NAME = L("Maria", "Мария", "Maria");
const S_SHORT = L("Ana", "Анна", "Anna");

export const TALL_TEMPLATES: readonly StudioTemplate[] = [
  {
    id: "up-name",
    occasion: "birthday",
    name: L("Doar numele", "Только имя", "Just the name"),
    background: null,
    layouts: { tall: [{ k: "text", cx: 0.5, cy: 0.45, w: 0.86, size: 0.5, font: "Lobster", color: NAVY, bind: "name", text: S_SHORT, bold: false }] },
  },
  {
    id: "up-letters",
    occasion: "birthday",
    name: L("Literă sub literă", "Буква под буквой", "Letter by letter"),
    background: null,
    layouts: { tall: [{ k: "text", cx: 0.5, cy: 0.5, w: 0.8, size: 0.68, lh: 1.06, font: "Montserrat", color: NAVY, bind: "name", text: S_NAME, mark: "letters" }] },
  },
  {
    id: "up-monogram",
    occasion: "corporate",
    name: L("Monogramă", "Монограмма", "Monogram"),
    background: null,
    layouts: {
      tall: [
        { k: "shape", shape: "ellipse", sq: [0.5, 0.4, 0.86], fill: null, stroke: GOLD, strokeMm: 0.7 },
        { k: "shape", shape: "ellipse", sq: [0.5, 0.4, 0.76], fill: null, stroke: GOLD, strokeMm: 0.3 },
        { k: "text", cx: 0.5, cy: 0.4, w: 0.6, size: 0.54, lh: 1, font: "Playfair Display", color: NAVY, text: L("M", "М", "M"), mark: "initial" },
        { k: "text", cx: 0.5, cy: 0.51, w: 0.86, size: 0.24, font: "Playfair Display", color: NAVY, bind: "name", text: S_NAME, bold: false },
      ],
    },
  },
  {
    id: "up-photo",
    occasion: "love",
    name: L("Fotografie și nume", "Фото и имя", "Photo & name"),
    background: null,
    layouts: {
      tall: [
        { k: "photo", sq: [0.5, 0.37, 0.88], mask: "circle" },
        { k: "text", cx: 0.5, cy: 0.492, w: 0.86, size: 0.36, font: "Lobster", color: NAVY, bind: "name", text: S_NAME, bold: false },
        { k: "shape", shape: "heart", sq: [0.5, 0.57, 0.22], fill: RED },
      ],
    },
  },
  {
    id: "up-logo",
    occasion: "corporate",
    name: L("Logo și companie", "Логотип и компания", "Logo & company"),
    background: null,
    layouts: {
      tall: [
        { k: "photo", box: [0.06, 0.29, 0.88, 0.13], mask: "rect", logo: true, hug: true },
        { k: "shape", shape: "rect", box: [0.3, 0.443, 0.4, 0.0035], fill: GOLD },
        { k: "text", cx: 0.5, cy: 0.51, w: 0.86, size: 0.22, lh: 1.15, font: "Montserrat", color: NAVY, bind: "company", text: L("Compania\nta", "Ваша\nкомпания", "Your\ncompany") },
      ],
    },
  },
  {
    id: "up-date",
    occasion: "wedding",
    name: L("Nume și dată", "Имена и дата", "Names & date"),
    background: null,
    layouts: {
      tall: [
        { k: "text", cx: 0.5, cy: 0.4, w: 0.86, size: 0.4, lh: 1.1, font: "Lobster", color: NAVY, bind: "name", text: L("Ana\n&\nMihai", "Анна\n&\nМихаил", "Anna\n&\nMichael"), bold: false },
        { k: "shape", shape: "heart", sq: [0.5, 0.525, 0.24], fill: RED },
        { k: "text", cx: 0.5, cy: 0.6, w: 0.86, size: 0.22, lh: 1.2, font: "Montserrat", color: NAVY, text: L("14.02\n2027", "14.02\n2027", "14.02\n2027"), ph: true },
      ],
    },
  },
  {
    id: "up-birthday",
    occasion: "birthday",
    name: L("La mulți ani", "С днём рождения", "Happy birthday"),
    background: null,
    layouts: {
      tall: [
        { k: "shape", shape: "star", sq: [0.5, 0.275, 0.3], fill: GOLD },
        { k: "shape", shape: "star", sq: [0.2, 0.31, 0.16], fill: GOLD },
        { k: "shape", shape: "star", sq: [0.8, 0.31, 0.16], fill: GOLD },
        { k: "text", cx: 0.5, cy: 0.42, w: 0.86, size: 0.4, lh: 1.05, font: "Lobster", color: RED, text: L("La\nmulți\nani!", "С днём\nрождения!", "Happy\nbirthday!"), bold: false },
        { k: "shape", shape: "rect", box: [0.3, 0.528, 0.4, 0.0035], fill: GOLD },
        { k: "text", cx: 0.5, cy: 0.575, w: 0.86, size: 0.26, font: "Montserrat", color: NAVY, bind: "name", text: S_NAME },
      ],
    },
  },
];

/**
 * The nearest design the other way round: «Вдоль» ↔ «Поперёк» in one tap keeps
 * the customer's name, photo and logo. Designs without a natural twin have none.
 */
const TWINS: Readonly<Record<string, string>> = {
  "up-name": "band-name",
  "up-letters": "band-name",
  "up-monogram": "band-name",
  "up-photo": "band-photo-text",
  "up-logo": "band-logo-text",
  "up-date": "band-hearts",
  "up-birthday": "band-birthday",
  "band-name": "up-name",
  "band-photo-text": "up-photo",
  "band-logo": "up-logo",
  "band-logo-text": "up-logo",
  "band-company": "up-logo",
  "band-birthday": "up-birthday",
  "band-hearts": "up-date",
};

export function thermosTwinTemplateId(templateId: string | null | undefined): string | null {
  return (templateId && TWINS[templateId]) || null;
}
