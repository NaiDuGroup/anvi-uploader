import type { StudioLocalized } from "./i18n";
import type { StudioTemplate, TplPhoto, TplShape, TplText } from "./templates";

/**
 * Templates of the cushion (`square`, 27 × 27 or 29 × 29 cm). The print lies in
 * the middle of the cover with bare cloth round it, so a design either fills
 * the whole square or stands on the cloth without a background. Sublimation
 * has no white ink: nothing here depends on white being printed (on linen it
 * stays beige), and letters on the bare cloth are dark.
 *
 * Sizes are shares of the side: 0.1 ≈ 27 mm letters.
 */

const L = (ro: string, ru: string, en: string): StudioLocalized => ({ ro, ru, en });
const NAVY = "#14213d";
const INK = "#2b3a2c";
const RED = "#b3202a";
const GOLD = "#e0b64a";
const CREAM = "#fbf3e4";
const ROSE = "#c2406b";
const WHITE = "#ffffff";

const S_NAME = L("Numele tău", "Ваше имя", "Your name");
const S_COUPLE = L("Ana & Max", "Анна и Макс", "Ana & Max");
const S_DATE = L("14.06.2026", "14.06.2026", "14.06.2026");
const S_COMPANY = L("Compania ta", "Ваша компания", "Your company");

const at = (shape: TplShape["shape"], cx: number, cy: number, size: number, fill: string, rot = 0, opacity?: number): TplShape => ({
  k: "shape",
  shape,
  sq: [cx, cy, size],
  fill,
  ...(rot ? { rot } : {}),
  ...(opacity != null ? { opacity } : {}),
});
const photo = (box: TplPhoto["box"], mask: TplPhoto["mask"] = "rect", frame?: TplPhoto["frame"]): TplPhoto => ({ k: "photo", box, mask, ...(frame ? { frame } : {}) });
const text = (t: Omit<TplText, "k" | "cx"> & { cx?: number }): TplText => ({ k: "text", cx: 0.5, ...t });

export const SQUARE_TEMPLATES: readonly StudioTemplate[] = [
  {
    id: "sq-photo",
    occasion: "love",
    name: L("Fotografia pe toată suprafața", "Фото на весь размер", "Photo, full size"),
    background: null,
    layouts: { square: [photo([0, 0, 1, 1])] },
  },
  {
    id: "sq-photo-names",
    occasion: "wedding",
    name: L("Fotografie, nume și dată", "Фото, имена и дата", "Photo, names & date"),
    background: CREAM,
    layouts: {
      square: [
        photo([0.08, 0.07, 0.84, 0.64], "rounded"),
        text({ cy: 0.805, w: 0.88, size: 0.12, font: "Lobster", color: NAVY, text: S_COUPLE, ph: true, bold: false }),
        text({ cy: 0.915, w: 0.7, size: 0.045, font: "Montserrat", color: "#9a5f34", text: S_DATE, ph: true, ls: 0.16 }),
      ],
    },
  },
  {
    id: "sq-collage-4",
    occasion: "birthday",
    name: L("Colaj din 4 fotografii", "Коллаж из 4 фото", "Collage of 4 photos"),
    background: WHITE,
    layouts: {
      square: [
        photo([0.03, 0.03, 0.545, 0.545], "rounded"),
        photo([0.605, 0.03, 0.365, 0.545], "rounded"),
        photo([0.03, 0.605, 0.365, 0.365], "rounded"),
        photo([0.425, 0.605, 0.545, 0.365], "rounded"),
      ],
    },
  },
  {
    id: "sq-collage-text",
    occasion: "love",
    name: L("3 fotografii și un mesaj", "3 фото и надпись", "3 photos & a message"),
    background: "#f1e6dc",
    layouts: {
      square: [
        photo([0.05, 0.05, 0.9, 0.46], "rounded"),
        photo([0.05, 0.54, 0.435, 0.27], "rounded"),
        photo([0.515, 0.54, 0.435, 0.27], "rounded"),
        text({ cy: 0.895, w: 0.9, size: 0.085, font: "Lobster", color: "#7a3b2e", text: L("Cele mai frumoase clipe", "Самые тёплые моменты", "Our best moments"), bold: false }),
      ],
    },
  },
  {
    id: "sq-heart",
    occasion: "love",
    name: L("Fotografie în inimă", "Фото в сердце", "Photo in a heart"),
    background: null,
    layouts: {
      square: [
        { k: "photo", sq: [0.5, 0.41, 0.74], mask: "heart" },
        at("heart", 0.13, 0.2, 0.09, ROSE, -18),
        at("heart", 0.88, 0.17, 0.07, ROSE, 16),
        at("heart", 0.9, 0.62, 0.05, "#e58aa5", 20),
        at("heart", 0.1, 0.64, 0.055, "#e58aa5", -14),
        text({ cy: 0.885, w: 0.9, size: 0.125, font: "Lobster", color: ROSE, text: S_COUPLE, ph: true, bold: false }),
      ],
    },
  },
  {
    id: "sq-round",
    occasion: "birthday",
    name: L("Fotografie rotundă și nume", "Круглое фото и имя", "Round photo & name"),
    background: "#dfe9ee",
    layouts: {
      square: [
        { k: "photo", sq: [0.5, 0.42, 0.68], mask: "circle", frame: { color: GOLD, mm: 3 } },
        text({ cy: 0.875, w: 0.9, size: 0.13, font: "Playfair Display", color: NAVY, bind: "name", text: S_NAME, italic: true }),
      ],
    },
  },
  {
    id: "sq-text",
    occasion: "love",
    name: L("Doar text", "Только текст", "Text only"),
    background: null,
    layouts: {
      square: [
        text({
          cy: 0.45,
          w: 0.94,
          size: 0.15,
          font: "Playfair Display",
          color: NAVY,
          text: L("Acasă e\nunde sunt\nai mei", "Дом там,\nгде мои\nлюбимые", "Home is\nwhere my\npeople are"),
          bold: false,
          lh: 1.12,
        }),
        at("heart", 0.5, 0.86, 0.1, RED),
      ],
    },
  },
  {
    id: "sq-monogram",
    occasion: "wedding",
    name: L("Inițiale și an", "Инициалы и год", "Initials & year"),
    background: null,
    layouts: {
      square: [
        { k: "shape", shape: "ellipse", sq: [0.5, 0.5, 0.92], fill: null, stroke: INK, strokeMm: 1.2 },
        { k: "shape", shape: "ellipse", sq: [0.5, 0.5, 0.87], fill: null, stroke: INK, strokeMm: 0.5 },
        text({ cy: 0.45, w: 0.78, size: 0.23, font: "Playfair Display", color: INK, text: L("A & M", "А & М", "A & M"), ph: true, bold: false }),
        { k: "shape", shape: "rect", box: [0.4, 0.625, 0.2, 0.005], fill: "#8a5a34" },
        text({ cy: 0.7, w: 0.5, size: 0.065, font: "Montserrat", color: "#8a5a34", text: L("2026", "2026", "2026"), ph: true, ls: 0.24 }),
      ],
    },
  },
  {
    id: "sq-ny-tree",
    occasion: "xmas",
    name: L("Anul Nou cu brad", "Новый год с ёлкой", "New Year tree"),
    background: "#173f30",
    layouts: {
      square: [
        at("snowflake", 0.15, 0.16, 0.13, WHITE, 0, 0.75),
        at("snowflake", 0.86, 0.3, 0.1, WHITE, 0, 0.6),
        at("snowflake", 0.12, 0.52, 0.07, WHITE, 0, 0.5),
        at("star", 0.82, 0.12, 0.06, GOLD),
        at("star", 0.9, 0.58, 0.045, GOLD),
        at("tree", 0.5, 0.36, 0.56, "#5da070"),
        at("star", 0.5, 0.085, 0.08, GOLD),
        text({ cy: 0.745, w: 0.9, size: 0.17, font: "Playfair Display", color: GOLD, text: L("2027", "2027", "2027"), ls: 0.06 }),
        text({ cy: 0.89, w: 0.92, size: 0.075, font: "Lobster", color: "#f6ecd2", text: L("An Nou fericit!", "С Новым годом!", "Happy New Year!"), bold: false }),
      ],
    },
  },
  {
    id: "sq-ny-photo",
    occasion: "xmas",
    name: L("Fotografie de Anul Nou", "Новогоднее фото", "New Year photo"),
    background: "#9f1f2b",
    layouts: {
      square: [
        at("snowflake", 0.12, 0.14, 0.15, WHITE, 0, 0.7),
        at("snowflake", 0.89, 0.2, 0.11, WHITE, 0, 0.6),
        at("snowflake", 0.1, 0.66, 0.09, WHITE, 0, 0.5),
        at("snowflake", 0.91, 0.7, 0.13, WHITE, 0, 0.65),
        { k: "photo", sq: [0.5, 0.4, 0.64], mask: "circle", frame: { color: GOLD, mm: 3 } },
        text({ cy: 0.83, w: 0.8, size: 0.11, font: "Lobster", color: "#fff3d6", text: L("La mulți ani!", "С праздником!", "Happy holidays!"), bold: false }),
        text({ cy: 0.935, w: 0.7, size: 0.045, font: "Montserrat", color: GOLD, bind: "name", text: L("Familia Popescu", "Семья Поповых", "The Smith family"), ls: 0.08 }),
      ],
    },
  },
  {
    id: "sq-bday",
    occasion: "birthday",
    name: L("Zi de naștere", "День рождения", "Birthday"),
    background: "#fff1d0",
    layouts: {
      square: [
        { k: "shape", shape: "balloon", box: [0.07, 0.06, 0.16, 0.3], fill: "#e5484d" },
        { k: "shape", shape: "balloon", box: [0.2, 0.15, 0.13, 0.25], fill: "#2f6fed" },
        { k: "shape", shape: "balloon", box: [0.66, 0.13, 0.13, 0.25], fill: "#1f8a4c" },
        { k: "shape", shape: "balloon", box: [0.77, 0.05, 0.16, 0.3], fill: "#e0932a" },
        text({ cy: 0.27, w: 0.4, size: 0.3, font: "Playfair Display", color: ROSE, text: L("30", "30", "30"), ph: true }),
        text({ cy: 0.56, w: 0.92, size: 0.1, font: "Lobster", color: NAVY, text: L("La mulți ani,", "С днём рождения,", "Happy birthday,"), bold: false }),
        text({ cy: 0.75, w: 0.92, size: 0.17, font: "Lobster", color: ROSE, bind: "name", text: S_NAME, bold: false }),
        at("star", 0.14, 0.9, 0.06, "#e0932a"),
        at("star", 0.5, 0.92, 0.05, "#2f6fed"),
        at("star", 0.86, 0.9, 0.06, "#1f8a4c"),
      ],
    },
  },
  {
    id: "sq-kids",
    occasion: "birthday",
    name: L("Numele copilului", "Имя ребёнка", "Child's name"),
    background: "#2b3f7a",
    layouts: {
      square: [
        at("star", 0.16, 0.18, 0.15, "#ffd25e", -12),
        at("star", 0.82, 0.15, 0.11, "#ff9fb8", 14),
        at("star", 0.9, 0.44, 0.06, "#9fe0ff"),
        at("star", 0.08, 0.5, 0.07, "#ff9fb8", 20),
        at("star", 0.2, 0.83, 0.1, "#9fe0ff", -8),
        at("star", 0.52, 0.13, 0.06, "#9fe0ff", 10),
        at("star", 0.82, 0.84, 0.14, "#ffd25e", 12),
        text({ cy: 0.47, w: 0.86, size: 0.2, font: "Comfortaa", color: "#ffe9a8", bind: "name", text: L("Maria", "Мария", "Maria") }),
        text({ cy: 0.67, w: 0.8, size: 0.065, font: "Comfortaa", color: "#cfe0ff", text: L("vise frumoase!", "сладких снов!", "sweet dreams!") }),
      ],
    },
  },
  {
    id: "sq-best",
    occasion: "love",
    name: L("Pentru cineva drag", "Для близкого человека", "For someone dear"),
    background: "#f6d9dc",
    layouts: {
      square: [
        at("heart", 0.5, 0.2, 0.2, ROSE),
        text({ cy: 0.47, w: 0.9, size: 0.1, font: "Playfair Display", color: "#6b2239", text: L("Celei mai bune", "Самой лучшей", "To the best"), bold: false }),
        text({ cy: 0.65, w: 0.92, size: 0.17, font: "Lobster", color: ROSE, text: L("mame", "маме", "mum ever"), ph: true, bold: false }),
        text({ cy: 0.86, w: 0.8, size: 0.05, font: "Montserrat", color: "#6b2239", bind: "name", text: L("cu drag, Ana", "с любовью, Анна", "with love, Ana") }),
      ],
    },
  },
  {
    id: "sq-logo",
    occasion: "corporate",
    name: L("Logo și companie", "Логотип и компания", "Logo & company"),
    background: null,
    layouts: {
      square: [
        { k: "photo", sq: [0.5, 0.4, 0.6], mask: "rect", logo: true },
        text({ cy: 0.84, w: 0.92, size: 0.085, font: "Montserrat", color: NAVY, bind: "company", text: S_COMPANY, bindColor: "brandColor1" }),
      ],
    },
  },
];
