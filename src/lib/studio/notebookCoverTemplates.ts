import type { StudioLocalized } from "./i18n";
import type { StudioTemplate, TplPhoto, TplShape, TplText } from "./templates";

/**
 * Notebook covers as the studio really prints them (37 staff files, 2026-12):
 * a design on the cover colour, never a background — the notebook stays black,
 * red, green or blue, and ~20 % of it is ink. Centred, 1.5 cm or more from the
 * edges. Offered first on notebooks (`notebookTemplateTier`).
 *
 * Shares of the cover (≈ 140 × 214 mm); text sizes are shares of its width
 * (0.1 ≈ 14 mm letters). Inks are the colours designed for a dark cover: they
 * are marked automatic (`productInk.ts`), so on a light cover they turn dark
 * and follow the colour when the customer picks another one. The elegant ones
 * are gold; it turns white or navy where gold would not read.
 *
 * The big names are Cormorant Garamond italic: the script fonts of the editor
 * (Great Vibes, Alex Brush…) have no Cyrillic.
 */

const L = (ro: string, ru: string, en: string): StudioLocalized => ({ ro, ru, en });

/** Prefix of these template ids (kept forever: drafts and carts keep the id). */
export const NOTEBOOK_COVER_PREFIX = "nb-";

const WHITE = "#ffffff";
const CREAM = "#f6eee3";
const GOLD = "#e2c27a";

const SERIF = "Cormorant Garamond" as const;

const S_NAME = L("Numele tău", "Ваше имя", "Your name");
const S_TITLE = L("MEDIC STOMATOLOG", "ВРАЧ-СТОМАТОЛОГ", "DENTIST");
const S_COMPANY = L("Compania ta", "Ваша компания", "Your company");
const S_PHONE = L("+373 60 000 000", "+373 60 000 000", "+373 60 000 000");

const text = (t: Omit<TplText, "k" | "cx"> & { cx?: number }): TplText => ({ k: "text", cx: 0.5, bold: false, ...t });
/** A thin centred rule, `w` a share of the width (≈ 0.6 mm thick). */
const rule = (cy: number, w: number, fill: string): TplShape => ({ k: "shape", shape: "line", box: [0.5 - w / 2, cy, w, 0.003], fill });
const photo = (box: TplPhoto["box"], extra: Partial<TplPhoto> = {}): TplPhoto => ({ k: "photo", box, mask: "rect", ...extra });

export const NOTEBOOK_COVER_TEMPLATES: readonly StudioTemplate[] = [
  {
    id: "nb-signature",
    occasion: "business",
    name: L("Semnătură jos", "Подпись внизу", "Signature at the bottom"),
    background: null,
    layouts: {
      // A name of ~10 cm, its middle at ~88 % of the height.
      portrait: [text({ cy: 0.87, w: 0.76, size: 0.12, font: SERIF, italic: true, color: WHITE, bind: "name", text: S_NAME })],
    },
  },
  {
    id: "nb-logo",
    occasion: "corporate",
    industries: ["it", "construction", "realty", "medical", "auto"],
    name: L("Logo în centru", "Логотип по центру", "Logo in the centre"),
    background: null,
    layouts: {
      // Up to ~11 × 8 cm, shown whole; the company and phone under it.
      portrait: [
        photo([0.11, 0.24, 0.78, 0.37], { logo: true }),
        text({ cy: 0.68, w: 0.78, size: 0.075, font: "Montserrat", bold: true, color: WHITE, bind: "company", text: S_COMPANY, ls: 0.04 }),
        text({ cy: 0.75, w: 0.6, size: 0.05, font: "Montserrat", color: WHITE, bind: "phone", text: S_PHONE }),
      ],
    },
  },
  {
    id: "nb-profession",
    occasion: "business",
    industries: ["medical", "education", "beauty"],
    name: L("Profesie și nume", "Профессия и имя", "Profession and name"),
    background: null,
    layouts: {
      portrait: [
        text({ cy: 0.38, w: 0.78, size: 0.045, font: SERIF, bold: true, color: GOLD, bind: "title", text: S_TITLE, ls: 0.22 }),
        text({ cy: 0.47, w: 0.78, size: 0.13, font: SERIF, italic: true, color: GOLD, bind: "name", text: S_NAME }),
        rule(0.555, 0.36, GOLD),
        { k: "shape", shape: "star", sq: [0.5, 0.6, 0.045], fill: GOLD },
        text({ cy: 0.86, w: 0.72, size: 0.045, font: SERIF, italic: true, color: CREAM, text: L("Cu respect și recunoștință", "С уважением и благодарностью", "With respect and gratitude") }),
      ],
    },
  },
  {
    id: "nb-monogram",
    occasion: "business",
    name: L("Monogramă", "Монограмма", "Monogram"),
    background: null,
    layouts: {
      // ~9 × 5 cm a little above the middle: the initials follow the name.
      portrait: [
        text({ cy: 0.38, w: 0.6, size: 0.22, font: SERIF, color: GOLD, text: L("NT", "ВИ", "YN"), mark: "initial", ls: 0.08 }),
        rule(0.485, 0.5, GOLD),
        text({ cy: 0.54, w: 0.74, size: 0.075, font: "Playfair Display", bold: true, color: GOLD, bind: "name", text: S_NAME }),
      ],
    },
  },
  {
    id: "nb-picture-quote",
    occasion: "school",
    industries: ["education"],
    name: L("Imagine și citat", "Картинка и цитата", "Picture and quote"),
    background: null,
    layouts: {
      // Name on top, a picture of ~10 × 9.5 cm in the middle, a quote under it.
      portrait: [
        text({ cy: 0.135, w: 0.78, size: 0.1, font: SERIF, italic: true, color: WHITE, bind: "name", text: S_NAME }),
        photo([0.143, 0.215, 0.714, 0.445]),
        text({
          cy: 0.79,
          w: 0.78,
          size: 0.055,
          font: SERIF,
          italic: true,
          color: WHITE,
          lh: 1.15,
          text: L("Fiecare zi e o pagină nouă.\nScrie-o frumos.", "Каждый день — новая страница.\nНапиши её красиво.", "Every day is a new page.\nWrite it beautifully."),
        }),
      ],
    },
  },
  {
    id: "nb-photo-title",
    occasion: "love",
    name: L("Fotografie și titlu", "Фото и надпись", "Photo and title"),
    background: null,
    layouts: {
      // A title, a photo of ~10 × 9 cm, the name under it; the cover shows all round.
      portrait: [
        text({ cy: 0.14, w: 0.78, size: 0.08, font: "Playfair Display", bold: true, color: WHITE, text: L("Cea mai bună", "Самой лучшей", "To the best") }),
        photo([0.143, 0.215, 0.714, 0.42]),
        text({ cy: 0.73, w: 0.76, size: 0.09, font: SERIF, italic: true, color: WHITE, bind: "name", text: S_NAME }),
      ],
    },
  },
];
