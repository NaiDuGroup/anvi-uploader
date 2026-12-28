import type { ShopLang } from "@/lib/storefront/i18n";
import {
  STUDIO_DOC_VERSION,
  layerBounds,
  PHOTO_BAND_SHAPE,
  PHOTO_EDGE_SHAPE,
  STUDIO_SAMPLE_SHAPE,
  mmToPt,
  ptToMm,
  studioId,
  type SmartTextKey,
  type StudioDoc,
  type StudioImageLayer,
  type StudioKind,
  type StudioLayer,
  type StudioQrLayer,
  type StudioShapeLayer,
  type StudioTextFx,
  type StudioTextLayer,
  isFlatFileKind,
  isWrapArt,
} from "./document";
import { recolorForProduct } from "./adapt";
import { INK_DARK, isNearWhite, readableInk } from "./contrast";
import { inkForSublimation } from "./mugInk";
import type { StudioLocalized } from "./i18n";
import { applyStudioFields, printedFields, type StudioColorFieldKey, type StudioFields } from "./smartFields";
import { pillowToFormat, puzzleIntoSafe } from "./pillowFormat";
import type { PuzzleShape } from "@/lib/puzzle/puzzleShape";
import { isSheetKind, notebookStrapZoneMm, pillowFormatOf, pillowSpecs, surfaceBase, thermosSpecs, type StudioSurfaceSpec } from "./surfaces";
import { CARD_TEMPLATES } from "./cardTemplates";
import { CARD_SAMPLES as FLOW_SAMPLES, cardHasData, expandStack, logoOrFallback, type TplStack } from "./cardTemplates/stack";
import { FLYER_TEMPLATES } from "./flyerTemplates";
import { BAND_TEMPLATES } from "./bandTemplates";
import { SQUARE_TEMPLATES } from "./squareTemplates";
import { TALL_TEMPLATES } from "./tallTemplates";
import { followName, startSizes } from "./thermosText";
import { startInkSurface } from "./productInk";
import { flowName, flowText, hasField, type TplFlow } from "./flow";
import { isTallFlyer } from "./flyer";
import { MUG_ART_TEMPLATES } from "./mugArtTemplates";
import { NOTEBOOK_COVER_PREFIX, NOTEBOOK_COVER_TEMPLATES } from "./notebookCoverTemplates";

/**
 * Studio templates by occasion and industry, drawn with shapes and text (no
 * stock photos): empty photo / logo spots and QR codes are placeholders the
 * customer fills. Coordinates are shares of the print area, so one layout
 * fits every size of a product family:
 *
 * - `landscape` — mug wrap (~210 × 96 mm): content stays between the handle
 *   strips (x 0.09…0.91) and inside the safe zone;
 * - `portrait` — notebook cover (~140 × 214 mm);
 * - `strip` — pen barrel (~40 × 15 mm): one or two lines, maybe a logo;
 * - `card` — business card file (94 × 54 mm with 2 mm bleed, `cardTemplates/`):
 *   shares of the whole file, content inside the 6 mm safe band.
 *
 * Text size is a share of the area's shorter side. Texts bound to «Datele
 * mele» (`bind`) show a localized sample until the customer's value fills it.
 */

/**
 * - `flyer` — flyer file A6 / A5 / A4 (portrait, √2, with 2 mm bleed, `flyerTemplates/`): the
 *   same shares on every ISO size; `flyerDl` — the tall DL file (99 × 210), else `flyer` stretched.
 */
/**
 * - `band` — along the thermos (170 × 25 mm, `bandTemplates.ts`): shares of the area, sizes of its height;
 *   `tall` — upright on it (25 × 170 mm, `tallTemplates.ts`), sizes of its width.
 * - `square` — the cushion (270 or 290 mm a side, `squareTemplates.ts`); the puzzle and the mouse pad take them too,
 *   drawn on the square of its short side and shared out over its print file (`pillowToFormat`).
 */
/**
 * - `heart` — the heart puzzle (print file 246 × 206 mm, the heart cut out of it, `squareTemplates.ts`): shares of the
 *   whole file, sizes of its height; texts and faces inside the safe heart, nothing for the cut to take.
 */
export type StudioOrientation = "landscape" | "portrait" | "strip" | "card" | "flyer" | "flyerDl" | "band" | "tall" | "square" | "heart";
export const KIND_ORIENTATION: Record<StudioKind, StudioOrientation> = { mug: "landscape", notebook: "portrait", pen: "strip", card: "card", flyer: "flyer", apparel: "portrait", thermos: "band", pillow: "square", puzzle: "square", mousepad: "square" };

/** Flyer gallery: what the flyer is for (Moldova). */
export const FLYER_PURPOSES = [
  "promo",
  "food",
  "beauty",
  "auto",
  "construction",
  "realty",
  "education",
  "events",
  "xmas",
  "opening",
  "medical",
  "fitness",
] as const;
export type FlyerPurpose = (typeof FLYER_PURPOSES)[number];
export const FLYER_PURPOSE_LABELS: Record<FlyerPurpose, StudioLocalized> = {
  promo: { ro: "Reduceri / promo", ru: "Скидки / акции", en: "Sale / promo" },
  food: { ro: "Restaurant / livrare", ru: "Ресторан / доставка", en: "Restaurant / delivery" },
  beauty: { ro: "Salon de frumusețe", ru: "Салон красоты", en: "Beauty salon" },
  auto: { ro: "Service auto", ru: "Автосервис", en: "Car service" },
  construction: { ro: "Construcții / reparații", ru: "Строительство / ремонт", en: "Building / renovation" },
  realty: { ro: "Imobiliare", ru: "Недвижимость", en: "Real estate" },
  education: { ro: "Cursuri / educație", ru: "Курсы / обучение", en: "Courses / education" },
  events: { ro: "Evenimente / petreceri", ru: "События / вечеринки", en: "Events / parties" },
  xmas: { ro: "Crăciun / Anul Nou", ru: "Рождество / Новый год", en: "Christmas / New Year" },
  opening: { ro: "Deschidere magazin", ru: "Открытие магазина", en: "Shop opening" },
  medical: { ro: "Medical / stomatologie", ru: "Медицина / стоматология", en: "Medical / dental" },
  fitness: { ro: "Fitness / sport", ru: "Фитнес / спорт", en: "Fitness / sport" },
};

export const STUDIO_OCCASIONS = ["xmas", "corporate", "birthday", "love", "wedding", "business", "school", "family", "fun"] as const;
export type StudioOccasion = (typeof STUDIO_OCCASIONS)[number];
export const STUDIO_INDUSTRIES = ["cafe", "beauty", "it", "construction", "medical", "auto", "education", "realty"] as const;
/** Business-card gallery: the Moldovan trades the card templates cover. */
export const CARD_INDUSTRIES = [
  "beauty",
  "auto",
  "construction",
  "legal",
  "medical",
  "realty",
  "cafe",
  "agro",
  "it",
  "retail",
  "transport",
  "education",
  "events",
] as const;
export type StudioIndustry = (typeof STUDIO_INDUSTRIES)[number] | (typeof CARD_INDUSTRIES)[number];
/** Business-card styles (gallery chips). */
export const CARD_STYLES = ["minimal", "corporate", "bold", "elegant", "photo"] as const;
export type CardStyle = (typeof CARD_STYLES)[number];
export const CARD_STYLE_LABELS: Record<CardStyle, StudioLocalized> = {
  minimal: { ro: "Minimal", ru: "Минимализм", en: "Minimal" },
  corporate: { ro: "Corporativ", ru: "Корпоративный", en: "Corporate" },
  bold: { ro: "Culoare", ru: "Яркий", en: "Bold" },
  elegant: { ro: "Elegant", ru: "Элегантный", en: "Elegant" },
  photo: { ro: "Cu fotografie", ru: "С фото", en: "Photo" },
};

export const STUDIO_OCCASION_LABELS: Record<StudioOccasion, StudioLocalized> = {
  xmas: { ro: "Crăciun și Anul Nou", ru: "Рождество и Новый год", en: "Christmas & New Year" },
  corporate: { ro: "Corporativ", ru: "Корпоратив", en: "Corporate" },
  birthday: { ro: "Zi de naștere", ru: "День рождения", en: "Birthday" },
  love: { ro: "Dragoste", ru: "Любовь", en: "Love" },
  wedding: { ro: "Nuntă", ru: "Свадьба", en: "Wedding" },
  business: { ro: "Afaceri", ru: "Бизнес", en: "Business" },
  school: { ro: "Școală", ru: "Школа", en: "School" },
  family: { ro: "Familie", ru: "Семья", en: "Family" },
  fun: { ro: "Cu umor", ru: "С юмором", en: "Funny" },
};
export const STUDIO_INDUSTRY_LABELS: Record<StudioIndustry, StudioLocalized> = {
  cafe: { ro: "Cafenea / restaurant", ru: "Кафе / ресторан", en: "Café / restaurant" },
  beauty: { ro: "Salon de frumusețe", ru: "Салон красоты", en: "Beauty salon" },
  it: { ro: "IT", ru: "IT", en: "IT" },
  construction: { ro: "Construcții", ru: "Строительство", en: "Construction" },
  medical: { ro: "Medicină", ru: "Медицина", en: "Medical" },
  auto: { ro: "Auto", ru: "Авто", en: "Auto" },
  education: { ro: "Educație", ru: "Образование", en: "Education" },
  realty: { ro: "Imobiliare", ru: "Недвижимость", en: "Real estate" },
  legal: { ro: "Juridic / contabil", ru: "Юрист / бухгалтер", en: "Legal / accounting" },
  agro: { ro: "Agricultură / vin", ru: "Агро / вино", en: "Farming / wine" },
  retail: { ro: "Magazin", ru: "Магазин", en: "Shop" },
  transport: { ro: "Taxi / transport", ru: "Такси / транспорт", en: "Taxi / transport" },
  events: { ro: "Foto / evenimente / flori", ru: "Фото / события / цветы", en: "Photo / events / florist" },
};

/** Fonts with Cyrillic and Romanian ș/ț (the subsets registered in `editorNextFonts`). */
export const STUDIO_TEMPLATE_FONTS = [
  "Roboto",
  "Open Sans",
  "Montserrat",
  "Oswald",
  "Comfortaa",
  "Playfair Display",
  "Merriweather",
  "Cormorant Garamond",
  "Lobster",
  "Caveat",
] as const;
/** Fonts of the drawn mug templates (`artFonts.ts`): Latin with ș / ț, Cyrillic of their own or a partner's. */
export type StudioArtFont = "Rubik" | "Rubik Black" | "Unbounded" | "Bebas Neue" | "Graduate" | "DM Serif Display" | "Bodoni Moda" | "Shrikhand" | "Titan One" | "Pinyon Script" | "Great Vibes" | "Forum" | "Fira Sans Condensed";
export type StudioTemplateFont = (typeof STUDIO_TEMPLATE_FONTS)[number];
type Font = StudioTemplateFont | StudioArtFont;

// ─── Template data ────────────────────────────────────────────────────────

/** [centre x, centre y, side] — side as a share of the shorter side of the area. */
export type Sq = readonly [number, number, number];

export type TplText = {
  k: "text";
  /** Centre x / y and box width as shares of the area. */
  cx: number;
  cy: number;
  w: number;
  /** Font size, share of the shorter side. */
  size: number;
  /** A smaller size for a language whose words are longer than the place between the pictures. */
  sizeIn?: Partial<Record<ShopLang, number>>;
  font: Font;
  color: string;
  text: StudioLocalized;
  bind?: SmartTextKey;
  /** Personal sample text (not bound) the customer should replace. */
  ph?: boolean;
  align?: "left" | "center" | "right";
  bold?: boolean;
  italic?: boolean;
  arc?: number;
  /** Explicit box height (share of the area height), for arc text. */
  h?: number;
  ls?: number;
  stroke?: { color: string; mm: number };
  shadow?: boolean;
  lh?: number;
  /** Brand colour the text takes (business cards: logo colours). */
  bindColor?: StudioColorFieldKey;
  /** Free-text slot the business-card short edit rewrites (`slot:<id>` layer name). */
  slot?: string;
  /** The place it has, shares of the area's width and height: it breaks into lines and takes the largest size that fits (`StudioTextLayer.room`). */
  room?: readonly [number, number];
  /** The sentence needs it: an untouched sample here stops a walk-in order. */
  needed?: boolean;
  /** The beginning of a sentence the next text ends (one that ends in a comma is known by it). */
  half?: boolean;
  /** Upright thermos texts that follow the name: its letters one under another, or its first letters (`thermosText.ts`). */
  mark?: "letters" | "initial";
  /** Business cards: the initials of the company / name (a monogram in place of a missing logo). */
  initials?: boolean;
  /** Dropped once the customer typed details but left this field empty (its badge, line, icon go with it). */
  showIf?: SmartTextKey;
  /** Same words on the other side of the mug: the key of the pair (`twins.ts`). */
  twin?: string;
  /** Widest it may be (share of the area's width): longer words take a smaller size (`StudioTextLayer.fitMm`). */
  fit?: number;
  caps?: boolean;
  /** Left out of the short form (`StudioTextLayer.extra`). */
  extra?: boolean;
  /** Sizes in mm are for the 96 mm high mug wrap and follow another height. */
  fx?: StudioTextFx;
};
export type TplShape = {
  k: "shape";
  shape: StudioShapeLayer["shape"];
  /** `shape: "art"`: which drawing (`art/`). */
  art?: string;
  locked?: boolean;
  /** Box [x, y, w, h] in shares of the area, or a square. */
  box?: readonly [number, number, number, number];
  /** Keeps its proportions on a print area of another shape (drawn mug templates, 2100 × 960). */
  keep?: boolean;
  sq?: Sq;
  fill: string | null;
  stroke?: string;
  strokeMm?: number;
  /** Dashed outline, dash length in mm. */
  dashMm?: number;
  opacity?: number;
  rot?: number;
  bindColor?: StudioColorFieldKey;
  /** A picture hint shown in the gallery and the editor, never printed (e.g. the «photo here» glyph). */
  sample?: boolean;
  /** The card under a photo (polaroid): it goes with its photo (`removePhotoSpot`). */
  photoEdge?: boolean;
  /** The see-through band under a caption: nothing without a photo behind it. */
  photoBand?: boolean;
  /** Dropped once the customer typed details but left this field empty. */
  showIf?: SmartTextKey;
};
export type TplPhoto = {
  k: "photo";
  box?: readonly [number, number, number, number];
  /** Keeps its proportions on a print area of another shape (drawn mug templates, 2100 × 960). */
  keep?: boolean;
  sq?: Sq;
  mask: StudioImageLayer["mask"];
  frame?: { color: string; mm: number };
  rot?: number;
  logo?: boolean;
  /** Thermos: the logo moves up to the text on its right (along) or under it (upright): `StudioImageLayer.slot`. */
  hug?: boolean;
  /** Same photo on the other side of the mug: the key of the pair. */
  twin?: string;
  /** Drawing shown in the empty spot in the gallery only. */
  sampleArt?: string;
  /** Business cards: drawn instead of an empty logo spot once the customer typed details without a logo. */
  fallback?: TplLayer[];
  /** Dropped once the customer typed details but left this field empty. */
  showIf?: SmartTextKey;
};
/** `vcard`: a contact card filled from «Datele mele» (business-card back). */
export type TplQr = { k: "qr"; sq: Sq; color: string; background: string | null; vcard?: boolean; showIf?: SmartTextKey };
export type TplLayer = TplText | TplShape | TplPhoto | TplQr | TplStack | TplFlow;

export interface StudioTemplate {
  id: string;
  occasion: StudioOccasion;
  industries?: StudioIndustry[];
  name: StudioLocalized;
  background: string | null;
  layouts: Partial<Record<StudioOrientation, TplLayer[]>>;
  /** Pen layout for a thin print area (below {@link PEN_THIN_MM} high), where stacked lines would be too small. */
  stripThin?: TplLayer[];
  /** Business cards: a back («Verso») design, offered by «Adaugă verso», not in the front gallery. */
  side?: "front" | "back";
  /** Business-card front: the back that goes with it (id), offered first by «Adaugă verso». */
  back?: string;
  /** Business-card / flyer style (gallery chips). */
  style?: CardStyle;
  /** Flyer: what it is for (gallery chips). */
  purposes?: FlyerPurpose[];
  /** The layout at this very print size (mm), when shares of the area do not carry it over (`photoLayouts.ts`). */
  layoutFor?: (kind: StudioKind, widthMm: number, heightMm: number) => TplLayer[] | null;
  /** Nothing under the design but the product's body: its inks are chosen for that colour. */
  onBody?: boolean;
  /** Its text stands on a see-through band over a photo: the template's own ink stays. */
  keepInk?: boolean;
  /** Drawn from edge to edge for a white body: not offered on a coloured one. */
  whiteOnly?: boolean;
}

/** A pen print area lower than this (mm) takes the template's `stripThin` layout. */
export const PEN_THIN_MM = 12;

const L = (ro: string, ru: string, en: string): StudioLocalized => ({ ro, ru, en });

const NAVY = "#14213d";
const GOLD = "#c9a227";
const CREAM = "#f6eee3";
const TERRA = "#b5532f";
const BROWN = "#3b2a20";
const WHITE = "#ffffff";

const S_NAME = L("Numele tău", "Ваше имя", "Your name");
const S_COMPANY = L("Compania ta", "Ваша компания", "Your company");
const S_TITLE = L("Funcția", "Должность", "Job title");
const S_PHONE = L("+373 60 000 000", "+373 60 000 000", "+373 60 000 000");
const S_EMAIL = L("email@companie.md", "email@kompania.md", "email@company.md");
const S_SITE = L("site-ul-tau.md", "vash-sait.md", "your-site.md");
const S_ADDRESS = L("Str. Exemplu 1, Chișinău", "ул. Примерная 1, Кишинёв", "1 Example St, Chișinău");

const snow = (cx: number, cy: number, s: number, fill = WHITE, opacity = 0.9): TplShape => ({ k: "shape", shape: "snowflake", sq: [cx, cy, s], fill, opacity });
const star = (cx: number, cy: number, s: number, fill = GOLD): TplShape => ({ k: "shape", shape: "star", sq: [cx, cy, s], fill });
const heart = (cx: number, cy: number, s: number, fill: string, rot = 0): TplShape => ({ k: "shape", shape: "heart", sq: [cx, cy, s], fill, rot });

const BASE_TEMPLATES: readonly StudioTemplate[] = [
  // ── Crăciun / Anul Nou ──
  {
    id: "xmas-snow",
    occasion: "xmas",
    name: L("Crăciun cu zăpadă", "Рождество со снегом", "Snowy Christmas"),
    background: NAVY,
    layouts: {
      landscape: [
        snow(0.16, 0.25, 0.16),
        snow(0.84, 0.3, 0.2),
        snow(0.22, 0.78, 0.1, WHITE, 0.6),
        snow(0.79, 0.8, 0.12, WHITE, 0.6),
        { k: "text", cx: 0.5, cy: 0.4, w: 0.6, size: 0.17, sizeIn: { ru: 0.15, en: 0.155 }, font: "Playfair Display", color: GOLD, text: L("Crăciun fericit!", "Счастливого\nРождества!", "Merry Christmas!"), italic: true },
        { k: "text", cx: 0.5, cy: 0.68, w: 0.5, size: 0.09, font: "Montserrat", color: WHITE, bind: "name", text: L("Familia Popescu", "Семья Поповых", "The Smith family"), ls: 0.08 },
      ],
      portrait: [
        snow(0.2, 0.15, 0.2),
        snow(0.8, 0.22, 0.26),
        snow(0.3, 0.86, 0.14, WHITE, 0.6),
        snow(0.78, 0.82, 0.16, WHITE, 0.6),
        { k: "text", cx: 0.5, cy: 0.45, w: 0.86, size: 0.14, font: "Playfair Display", color: GOLD, text: L("Crăciun\nfericit!", "Счастливого\nРождества!", "Merry\nChristmas!"), italic: true },
        { k: "text", cx: 0.5, cy: 0.64, w: 0.8, size: 0.07, font: "Montserrat", color: WHITE, bind: "name", text: L("Familia Popescu", "Семья Поповых", "The Smith family") },
      ],
    },
  },
  {
    id: "ny-gold",
    occasion: "xmas",
    name: L("Anul Nou auriu", "Золотой Новый год", "Golden New Year"),
    background: "#0f1a30",
    layouts: {
      landscape: [
        star(0.2, 0.3, 0.12),
        star(0.8, 0.28, 0.1),
        star(0.27, 0.72, 0.07),
        star(0.74, 0.75, 0.08),
        { k: "text", cx: 0.5, cy: 0.38, w: 0.56, size: 0.14, font: "Montserrat", color: GOLD, text: L("LA MULȚI ANI", "С НОВЫМ ГОДОМ", "HAPPY NEW YEAR"), ls: 0.12, arc: 40, h: 0.34 },
        { k: "text", cx: 0.5, cy: 0.66, w: 0.3, size: 0.2, font: "Playfair Display", color: WHITE, text: L("2027", "2027", "2027") },
      ],
      portrait: [
        star(0.18, 0.12, 0.14),
        star(0.84, 0.18, 0.1),
        star(0.2, 0.86, 0.1),
        star(0.8, 0.84, 0.14),
        { k: "text", cx: 0.5, cy: 0.38, w: 0.88, size: 0.1, font: "Montserrat", color: GOLD, text: L("LA MULȚI ANI", "С НОВЫМ ГОДОМ", "HAPPY NEW YEAR"), ls: 0.1 },
        { k: "text", cx: 0.5, cy: 0.55, w: 0.7, size: 0.3, font: "Playfair Display", color: WHITE, text: L("2027", "2027", "2027") },
      ],
      strip: [{ k: "text", cx: 0.5, cy: 0.5, w: 0.92, size: 0.3, font: "Montserrat", color: GOLD, text: L("La mulți ani 2027", "С Новым 2027!", "Happy 2027") }],
    },
  },
  {
    id: "xmas-tree-photo",
    occasion: "xmas",
    name: L("Brad și fotografie", "Ёлка и фото", "Tree & photo"),
    background: CREAM,
    layouts: {
      landscape: [
        { k: "photo", sq: [0.3, 0.5, 0.72], mask: "circle", frame: { color: GOLD, mm: 1.5 } },
        { k: "shape", shape: "tree", sq: [0.82, 0.5, 0.4], fill: "#1f6b3a" },
        { k: "text", cx: 0.59, cy: 0.38, w: 0.3, size: 0.12, sizeIn: { ru: 0.095 }, font: "Lobster", color: "#b3202a", text: L("Sărbători\nfericite!", "Счастливых\nпраздников!", "Happy\nholidays!") },
        { k: "text", cx: 0.59, cy: 0.72, w: 0.3, size: 0.07, font: "Montserrat", color: BROWN, bind: "name", text: S_NAME },
      ],
      portrait: [
        { k: "photo", sq: [0.5, 0.36, 0.7], mask: "circle", frame: { color: GOLD, mm: 2 } },
        { k: "shape", shape: "tree", sq: [0.16, 0.86, 0.18], fill: "#1f6b3a" },
        { k: "shape", shape: "tree", sq: [0.84, 0.86, 0.18], fill: "#1f6b3a" },
        { k: "text", cx: 0.5, cy: 0.7, w: 0.86, size: 0.11, font: "Lobster", color: "#b3202a", text: L("Sărbători fericite!", "С праздником!", "Happy holidays!") },
        { k: "text", cx: 0.5, cy: 0.8, w: 0.6, size: 0.06, font: "Montserrat", color: BROWN, bind: "name", text: S_NAME },
      ],
    },
  },
  {
    id: "xmas-red-classic",
    occasion: "xmas",
    name: L("Crăciun clasic roșu", "Классическое красное Рождество", "Classic red Christmas"),
    background: "#b3202a",
    layouts: {
      landscape: [
        snow(0.17, 0.5, 0.3),
        snow(0.83, 0.5, 0.3),
        { k: "text", cx: 0.5, cy: 0.42, w: 0.52, size: 0.19, font: "Lobster", color: WHITE, text: L("Crăciun fericit", "С Рождеством", "Merry Christmas") },
        { k: "text", cx: 0.5, cy: 0.7, w: 0.5, size: 0.08, font: "Montserrat", color: "#ffe9a8", bind: "name", text: S_NAME },
      ],
      portrait: [
        snow(0.5, 0.2, 0.36),
        { k: "text", cx: 0.5, cy: 0.52, w: 0.88, size: 0.15, font: "Lobster", color: WHITE, text: L("Crăciun\nfericit", "С Рождеством", "Merry\nChristmas") },
        { k: "text", cx: 0.5, cy: 0.74, w: 0.7, size: 0.07, font: "Montserrat", color: "#ffe9a8", bind: "name", text: S_NAME },
      ],
    },
  },
  {
    id: "ny-corporate",
    occasion: "xmas",
    industries: ["it", "realty"],
    name: L("Felicitare corporativă de Anul Nou", "Корпоративное поздравление с Новым годом", "Corporate New Year greeting"),
    background: WHITE,
    layouts: {
      landscape: [
        { k: "shape", shape: "rect", box: [0, 0.82, 1, 0.18], fill: NAVY, bindColor: "brandColor1" },
        { k: "photo", sq: [0.22, 0.42, 0.42], mask: "rect", logo: true },
        { k: "text", cx: 0.6, cy: 0.32, w: 0.5, size: 0.11, font: "Montserrat", color: NAVY, text: L("Un an nou cu succes!", "Успешного\nнового года!", "To a successful\nnew year!") },
        { k: "text", cx: 0.6, cy: 0.56, w: 0.5, size: 0.08, font: "Montserrat", color: GOLD, bind: "company", text: S_COMPANY },
      ],
      portrait: [
        { k: "shape", shape: "rect", box: [0, 0.88, 1, 0.12], fill: NAVY, bindColor: "brandColor1" },
        { k: "photo", sq: [0.5, 0.26, 0.4], mask: "rect", logo: true },
        { k: "text", cx: 0.5, cy: 0.52, w: 0.86, size: 0.09, font: "Montserrat", color: NAVY, text: L("Un an nou\ncu succes!", "Успешного\nнового года!", "To a successful\nnew year!") },
        { k: "text", cx: 0.5, cy: 0.7, w: 0.8, size: 0.06, font: "Montserrat", color: GOLD, bind: "company", text: S_COMPANY },
      ],
      strip: [
        { k: "photo", sq: [0.17, 0.5, 0.64], mask: "rect", logo: true },
        { k: "text", cx: 0.62, cy: 0.5, w: 0.66, size: 0.26, font: "Montserrat", color: NAVY, bind: "company", text: S_COMPANY },
      ],
    },
  },
  // ── Corporativ ──
  {
    id: "corp-logo-band",
    occasion: "corporate",
    industries: ["it", "realty", "auto"],
    name: L("Logo și bandă de brand", "Логотип и фирменная полоса", "Logo & brand band"),
    background: WHITE,
    layouts: {
      landscape: [
        { k: "shape", shape: "rect", box: [0, 0, 1, 0.22], fill: NAVY, bindColor: "brandColor1" },
        { k: "shape", shape: "rect", box: [0, 0.22, 1, 0.03], fill: GOLD, bindColor: "brandColor2" },
        { k: "photo", sq: [0.5, 0.5, 0.36], mask: "rect", logo: true },
        { k: "text", cx: 0.5, cy: 0.77, w: 0.6, size: 0.1, font: "Montserrat", color: NAVY, bind: "company", text: S_COMPANY },
        { k: "text", cx: 0.5, cy: 0.89, w: 0.5, size: 0.06, font: "Open Sans", color: "#5b6880", bind: "site", text: S_SITE },
      ],
      portrait: [
        { k: "shape", shape: "rect", box: [0, 0, 1, 0.16], fill: NAVY, bindColor: "brandColor1" },
        { k: "shape", shape: "rect", box: [0, 0.16, 1, 0.02], fill: GOLD, bindColor: "brandColor2" },
        { k: "photo", sq: [0.5, 0.42, 0.5], mask: "rect", logo: true },
        { k: "text", cx: 0.5, cy: 0.7, w: 0.86, size: 0.09, font: "Montserrat", color: NAVY, bind: "company", text: S_COMPANY },
        { k: "text", cx: 0.5, cy: 0.79, w: 0.8, size: 0.05, font: "Open Sans", color: "#5b6880", bind: "site", text: S_SITE },
      ],
      strip: [
        { k: "photo", sq: [0.17, 0.5, 0.64], mask: "rect", logo: true },
        { k: "text", cx: 0.62, cy: 0.5, w: 0.66, size: 0.28, font: "Montserrat", color: NAVY, bind: "company", text: S_COMPANY },
      ],
    },
  },
  {
    id: "corp-minimal",
    occasion: "corporate",
    industries: ["realty", "it"],
    name: L("Minimalist", "Минимализм", "Minimal"),
    background: WHITE,
    layouts: {
      landscape: [
        { k: "text", cx: 0.5, cy: 0.38, w: 0.66, size: 0.16, font: "Playfair Display", color: NAVY, bind: "company", text: S_COMPANY },
        { k: "shape", shape: "rect", box: [0.4, 0.56, 0.2, 0.015], fill: GOLD, bindColor: "brandColor1" },
        { k: "text", cx: 0.5, cy: 0.7, w: 0.6, size: 0.07, font: "Montserrat", color: "#5b6880", bind: "site", text: S_SITE, ls: 0.1 },
      ],
      portrait: [
        { k: "text", cx: 0.5, cy: 0.42, w: 0.88, size: 0.12, font: "Playfair Display", color: NAVY, bind: "company", text: S_COMPANY },
        { k: "shape", shape: "rect", box: [0.38, 0.5, 0.24, 0.006], fill: GOLD, bindColor: "brandColor1" },
        { k: "text", cx: 0.5, cy: 0.56, w: 0.8, size: 0.05, font: "Montserrat", color: "#5b6880", bind: "site", text: S_SITE, ls: 0.1 },
      ],
      strip: [{ k: "text", cx: 0.5, cy: 0.5, w: 0.92, size: 0.32, font: "Playfair Display", color: NAVY, bind: "company", text: S_COMPANY }],
    },
  },
  {
    id: "corp-contact-qr",
    occasion: "corporate",
    industries: ["realty", "it", "auto"],
    name: L("Contact cu cod QR", "Контакты с QR-кодом", "Contact with QR"),
    background: WHITE,
    layouts: {
      landscape: [
        { k: "shape", shape: "rect", box: [0.1, 0.12, 0.012, 0.76], fill: GOLD, bindColor: "brandColor1" },
        { k: "text", cx: 0.36, cy: 0.24, w: 0.44, size: 0.12, font: "Montserrat", color: NAVY, bind: "name", text: S_NAME, align: "left" },
        { k: "text", cx: 0.36, cy: 0.39, w: 0.44, size: 0.07, font: "Open Sans", color: "#5b6880", bind: "title", text: S_TITLE, align: "left" },
        { k: "text", cx: 0.36, cy: 0.58, w: 0.44, size: 0.065, font: "Open Sans", color: NAVY, bind: "phone", text: S_PHONE, align: "left" },
        { k: "text", cx: 0.36, cy: 0.7, w: 0.44, size: 0.065, font: "Open Sans", color: NAVY, bind: "email", text: S_EMAIL, align: "left" },
        { k: "text", cx: 0.36, cy: 0.82, w: 0.44, size: 0.065, font: "Open Sans", color: NAVY, bind: "company", text: S_COMPANY, align: "left" },
        { k: "qr", sq: [0.76, 0.5, 0.56], color: NAVY, background: WHITE },
      ],
      portrait: [
        { k: "text", cx: 0.5, cy: 0.14, w: 0.88, size: 0.09, font: "Montserrat", color: NAVY, bind: "name", text: S_NAME },
        { k: "text", cx: 0.5, cy: 0.21, w: 0.8, size: 0.05, font: "Open Sans", color: "#5b6880", bind: "title", text: S_TITLE },
        { k: "qr", sq: [0.5, 0.48, 0.5], color: NAVY, background: WHITE },
        { k: "text", cx: 0.5, cy: 0.74, w: 0.86, size: 0.05, font: "Open Sans", color: NAVY, bind: "phone", text: S_PHONE },
        { k: "text", cx: 0.5, cy: 0.8, w: 0.86, size: 0.05, font: "Open Sans", color: NAVY, bind: "email", text: S_EMAIL },
        { k: "text", cx: 0.5, cy: 0.88, w: 0.86, size: 0.06, font: "Montserrat", color: GOLD, bind: "company", text: S_COMPANY },
      ],
    },
  },
  {
    id: "corp-thanks",
    occasion: "corporate",
    name: L("Mulțumim pentru colaborare", "Спасибо за сотрудничество", "Thank you for working with us"),
    background: NAVY,
    layouts: {
      landscape: [
        { k: "text", cx: 0.5, cy: 0.32, w: 0.66, size: 0.13, font: "Playfair Display", color: GOLD, text: L("Mulțumim", "Спасибо", "Thank you"), italic: true },
        { k: "text", cx: 0.5, cy: 0.52, w: 0.66, size: 0.07, font: "Montserrat", color: WHITE, text: L("pentru colaborare", "за сотрудничество", "for working with us") },
        { k: "text", cx: 0.5, cy: 0.76, w: 0.5, size: 0.08, font: "Montserrat", color: GOLD, bind: "company", text: S_COMPANY, ls: 0.06 },
      ],
      portrait: [
        { k: "text", cx: 0.5, cy: 0.38, w: 0.88, size: 0.13, font: "Playfair Display", color: GOLD, text: L("Mulțumim", "Спасибо", "Thank you"), italic: true },
        { k: "text", cx: 0.5, cy: 0.5, w: 0.88, size: 0.06, font: "Montserrat", color: WHITE, text: L("pentru colaborare", "за сотрудничество", "for working with us") },
        { k: "text", cx: 0.5, cy: 0.76, w: 0.8, size: 0.07, font: "Montserrat", color: GOLD, bind: "company", text: S_COMPANY },
      ],
    },
  },
  // ── Zi de naștere ──
  {
    id: "bday-balloons",
    occasion: "birthday",
    name: L("Baloane", "Воздушные шары", "Balloons"),
    background: "#fff7e8",
    layouts: {
      landscape: [
        { k: "shape", shape: "balloon", box: [0.12, 0.14, 0.09, 0.5], fill: "#e5484d" },
        { k: "shape", shape: "balloon", box: [0.2, 0.3, 0.08, 0.48], fill: "#2f6fed" },
        { k: "shape", shape: "balloon", box: [0.72, 0.12, 0.09, 0.5], fill: GOLD },
        { k: "shape", shape: "balloon", box: [0.8, 0.3, 0.08, 0.48], fill: "#1f8a4c" },
        { k: "text", cx: 0.5, cy: 0.38, w: 0.42, size: 0.15, sizeIn: { ru: 0.12, en: 0.14 }, font: "Lobster", color: "#b0204f", text: L("La mulți ani,", "С днём рождения,", "Happy birthday,") },
        { k: "text", cx: 0.5, cy: 0.66, w: 0.42, size: 0.15, font: "Lobster", color: NAVY, bind: "name", text: S_NAME },
      ],
      portrait: [
        { k: "shape", shape: "balloon", box: [0.12, 0.06, 0.18, 0.24], fill: "#e5484d" },
        { k: "shape", shape: "balloon", box: [0.36, 0.1, 0.16, 0.22], fill: "#2f6fed" },
        { k: "shape", shape: "balloon", box: [0.52, 0.05, 0.18, 0.24], fill: GOLD },
        { k: "shape", shape: "balloon", box: [0.72, 0.1, 0.16, 0.22], fill: "#1f8a4c" },
        { k: "text", cx: 0.5, cy: 0.52, w: 0.9, size: 0.12, font: "Lobster", color: "#b0204f", text: L("La mulți ani,", "С днём рождения,", "Happy birthday,") },
        { k: "text", cx: 0.5, cy: 0.66, w: 0.88, size: 0.13, font: "Lobster", color: NAVY, bind: "name", text: S_NAME },
      ],
    },
  },
  {
    id: "bday-photo",
    occasion: "birthday",
    name: L("Fotografie și vârstă", "Фото и возраст", "Photo & age"),
    background: WHITE,
    layouts: {
      landscape: [
        { k: "photo", box: [0.1, 0.1, 0.38, 0.8], mask: "rounded" },
        { k: "text", cx: 0.69, cy: 0.3, w: 0.36, size: 0.36, font: "Playfair Display", color: GOLD, text: L("30", "30", "30"), ph: true },
        { k: "text", cx: 0.69, cy: 0.62, w: 0.36, size: 0.11, font: "Lobster", color: "#b0204f", text: L("La mulți ani!", "С днём рождения!", "Happy birthday!") },
        { k: "text", cx: 0.69, cy: 0.8, w: 0.36, size: 0.07, font: "Montserrat", color: NAVY, bind: "name", text: S_NAME },
      ],
      portrait: [
        { k: "photo", box: [0.1, 0.08, 0.8, 0.5], mask: "rounded" },
        { k: "text", cx: 0.5, cy: 0.68, w: 0.6, size: 0.24, font: "Playfair Display", color: GOLD, text: L("30", "30", "30"), ph: true },
        { k: "text", cx: 0.5, cy: 0.81, w: 0.88, size: 0.09, font: "Lobster", color: "#b0204f", text: L("La mulți ani!", "С днём рождения!", "Happy birthday!") },
        { k: "text", cx: 0.5, cy: 0.89, w: 0.8, size: 0.05, font: "Montserrat", color: NAVY, bind: "name", text: S_NAME },
      ],
    },
  },
  {
    id: "bday-kids-stars",
    occasion: "birthday",
    name: L("Stele pentru cei mici", "Звёзды для малышей", "Stars for kids"),
    background: "#ffe27a",
    layouts: {
      landscape: [
        star(0.16, 0.3, 0.2, "#e5484d"),
        star(0.84, 0.32, 0.22, "#2f6fed"),
        star(0.24, 0.76, 0.12, "#1f8a4c"),
        star(0.78, 0.78, 0.14, "#b0204f"),
        { k: "text", cx: 0.5, cy: 0.36, w: 0.5, size: 0.2, font: "Comfortaa", color: NAVY, bind: "name", text: L("Maria", "Мария", "Mary"), arc: 50, h: 0.42 },
        { k: "text", cx: 0.5, cy: 0.74, w: 0.44, size: 0.09, font: "Comfortaa", color: "#b0204f", text: L("are 5 anișori!", "5 годиков!", "is 5 today!"), ph: true },
      ],
      portrait: [
        star(0.2, 0.14, 0.22, "#e5484d"),
        star(0.8, 0.16, 0.24, "#2f6fed"),
        star(0.22, 0.86, 0.16, "#1f8a4c"),
        star(0.8, 0.84, 0.18, "#b0204f"),
        { k: "text", cx: 0.5, cy: 0.44, w: 0.88, size: 0.16, font: "Comfortaa", color: NAVY, bind: "name", text: L("Maria", "Мария", "Mary") },
        { k: "text", cx: 0.5, cy: 0.58, w: 0.86, size: 0.08, font: "Comfortaa", color: "#b0204f", text: L("are 5 anișori!", "5 годиков!", "is 5 today!"), ph: true },
      ],
    },
  },
  // ── Dragoste / nuntă ──
  {
    id: "love-hearts",
    occasion: "love",
    name: L("Inimioare", "Сердечки", "Little hearts"),
    background: "#fde4ec",
    layouts: {
      landscape: [
        { k: "photo", sq: [0.3, 0.5, 0.78], mask: "heart" },
        heart(0.6, 0.22, 0.12, "#e5484d", -12),
        heart(0.86, 0.76, 0.1, "#b0204f", 15),
        { k: "text", cx: 0.69, cy: 0.46, w: 0.38, size: 0.17, font: "Lobster", color: "#b0204f", text: L("Te iubesc", "Люблю тебя", "I love you") },
        { k: "text", cx: 0.69, cy: 0.68, w: 0.34, size: 0.08, font: "Caveat", color: NAVY, text: L("Ana & Ion", "Аня и Ваня", "Anna & John"), ph: true },
      ],
      portrait: [
        { k: "photo", sq: [0.5, 0.36, 0.76], mask: "heart" },
        heart(0.16, 0.08, 0.12, "#e5484d", -12),
        heart(0.86, 0.66, 0.1, "#b0204f", 15),
        { k: "text", cx: 0.5, cy: 0.72, w: 0.88, size: 0.13, font: "Lobster", color: "#b0204f", text: L("Te iubesc", "Люблю тебя", "I love you") },
        { k: "text", cx: 0.5, cy: 0.83, w: 0.7, size: 0.07, font: "Caveat", color: NAVY, text: L("Ana & Ion", "Аня и Ваня", "Anna & John"), ph: true },
      ],
    },
  },
  {
    id: "love-two-photos",
    occasion: "love",
    name: L("Noi doi", "Мы вдвоём", "The two of us"),
    background: WHITE,
    layouts: {
      landscape: [
        { k: "photo", sq: [0.24, 0.45, 0.62], mask: "circle", frame: { color: "#e5484d", mm: 1 } },
        { k: "photo", sq: [0.76, 0.45, 0.62], mask: "circle", frame: { color: "#e5484d", mm: 1 } },
        heart(0.5, 0.36, 0.2, "#e5484d"),
        { k: "text", cx: 0.5, cy: 0.62, w: 0.22, size: 0.1, font: "Caveat", color: NAVY, text: L("Noi doi", "Мы", "Us two") },
        { k: "text", cx: 0.5, cy: 0.88, w: 0.4, size: 0.07, font: "Montserrat", color: "#5b6880", text: L("14.02.2027", "14.02.2027", "14.02.2027"), ph: true },
      ],
      portrait: [
        { k: "photo", sq: [0.32, 0.3, 0.52], mask: "circle", frame: { color: "#e5484d", mm: 1.2 } },
        { k: "photo", sq: [0.68, 0.56, 0.52], mask: "circle", frame: { color: "#e5484d", mm: 1.2 } },
        heart(0.76, 0.24, 0.16, "#e5484d"),
        { k: "text", cx: 0.5, cy: 0.8, w: 0.8, size: 0.12, font: "Caveat", color: NAVY, text: L("Noi doi", "Мы вдвоём", "The two of us") },
        { k: "text", cx: 0.5, cy: 0.89, w: 0.6, size: 0.05, font: "Montserrat", color: "#5b6880", text: L("14.02.2027", "14.02.2027", "14.02.2027"), ph: true },
      ],
    },
  },
  {
    id: "wedding-gold",
    occasion: "wedding",
    name: L("Nuntă aurie", "Золотая свадьба", "Golden wedding"),
    background: CREAM,
    layouts: {
      landscape: [
        { k: "shape", shape: "rect", box: [0.3, 0.2, 0.4, 0.008], fill: GOLD },
        { k: "shape", shape: "rect", box: [0.3, 0.8, 0.4, 0.008], fill: GOLD },
        { k: "text", cx: 0.5, cy: 0.45, w: 0.66, size: 0.2, font: "Cormorant Garamond", color: BROWN, text: L("Ana & Ion", "Анна и Иван", "Anna & John"), italic: true, ph: true },
        { k: "text", cx: 0.5, cy: 0.67, w: 0.5, size: 0.07, font: "Montserrat", color: "#8a6d1a", text: L("12 · 09 · 2027", "12 · 09 · 2027", "12 · 09 · 2027"), ls: 0.15, ph: true },
      ],
      portrait: [
        { k: "shape", shape: "ellipse", sq: [0.5, 0.42, 0.7], fill: null, stroke: GOLD, strokeMm: 1 },
        { k: "text", cx: 0.5, cy: 0.4, w: 0.66, size: 0.12, font: "Cormorant Garamond", color: BROWN, text: L("Ana\n&\nIon", "Анна\nи\nИван", "Anna\n&\nJohn"), italic: true, ph: true, lh: 1 },
        { k: "text", cx: 0.5, cy: 0.78, w: 0.8, size: 0.06, font: "Montserrat", color: "#8a6d1a", text: L("12 · 09 · 2027", "12 · 09 · 2027", "12 · 09 · 2027"), ls: 0.15, ph: true },
      ],
    },
  },
  // ── Cafenea / afaceri ──
  {
    id: "cafe-morning",
    occasion: "business",
    industries: ["cafe"],
    name: L("Bună dimineața", "Доброе утро", "Good morning"),
    background: CREAM,
    layouts: {
      landscape: [
        { k: "shape", shape: "rect", box: [0, 0.84, 1, 0.16], fill: TERRA, bindColor: "brandColor1" },
        { k: "photo", sq: [0.2, 0.42, 0.5], mask: "circle", logo: true },
        { k: "text", cx: 0.58, cy: 0.26, w: 0.56, size: 0.13, font: "Playfair Display", color: BROWN, text: L("Bună dimineața,", "Доброе утро,", "Good morning,"), italic: true },
        { k: "text", cx: 0.58, cy: 0.48, w: 0.5, size: 0.15, font: "Playfair Display", color: TERRA, bind: "name", text: L("Ana!", "Аня!", "Anna!") },
        { k: "text", cx: 0.58, cy: 0.7, w: 0.56, size: 0.05, font: "Montserrat", color: BROWN, bind: "address", text: S_ADDRESS, ls: 0.1 },
      ],
      portrait: [
        { k: "shape", shape: "rect", box: [0, 0.9, 1, 0.1], fill: TERRA, bindColor: "brandColor1" },
        { k: "photo", sq: [0.5, 0.22, 0.4], mask: "circle", logo: true },
        { k: "text", cx: 0.5, cy: 0.46, w: 0.88, size: 0.1, font: "Playfair Display", color: BROWN, text: L("Bună dimineața,", "Доброе утро,", "Good morning,"), italic: true },
        { k: "text", cx: 0.5, cy: 0.57, w: 0.8, size: 0.12, font: "Playfair Display", color: TERRA, bind: "name", text: L("Ana!", "Аня!", "Anna!") },
        { k: "text", cx: 0.5, cy: 0.74, w: 0.88, size: 0.045, font: "Montserrat", color: BROWN, bind: "address", text: S_ADDRESS },
      ],
      strip: [
        { k: "photo", sq: [0.17, 0.5, 0.64], mask: "circle", logo: true },
        { k: "text", cx: 0.62, cy: 0.5, w: 0.66, size: 0.28, font: "Playfair Display", color: BROWN, bind: "company", text: L("Cafeneaua ta", "Ваше кафе", "Your café") },
      ],
    },
  },
  {
    id: "cafe-beans-qr",
    occasion: "business",
    industries: ["cafe"],
    name: L("Boabe de cafea și QR", "Кофейные зёрна и QR", "Coffee beans & QR"),
    background: BROWN,
    layouts: {
      landscape: [
        { k: "shape", shape: "ellipse", box: [0.12, 0.16, 0.035, 0.12], fill: "#6b3f2a", rot: 25 },
        { k: "shape", shape: "ellipse", box: [0.2, 0.66, 0.035, 0.12], fill: "#6b3f2a", rot: -30 },
        { k: "shape", shape: "ellipse", box: [0.6, 0.12, 0.035, 0.12], fill: "#6b3f2a", rot: 60 },
        { k: "text", cx: 0.4, cy: 0.32, w: 0.5, size: 0.13, font: "Playfair Display", color: CREAM, bind: "company", text: L("Dor de Cafea", "Кофейня", "Coffee House") },
        { k: "text", cx: 0.4, cy: 0.54, w: 0.5, size: 0.07, font: "Montserrat", color: GOLD, text: L("Cafeaua ta preferată", "Ваш любимый кофе", "Your favourite coffee") },
        { k: "text", cx: 0.4, cy: 0.74, w: 0.5, size: 0.06, font: "Montserrat", color: CREAM, bind: "site", text: S_SITE },
        { k: "qr", sq: [0.78, 0.5, 0.5], color: BROWN, background: CREAM },
      ],
      portrait: [
        { k: "shape", shape: "ellipse", box: [0.1, 0.06, 0.06, 0.06], fill: "#6b3f2a", rot: 25 },
        { k: "shape", shape: "ellipse", box: [0.82, 0.1, 0.06, 0.06], fill: "#6b3f2a", rot: -30 },
        { k: "text", cx: 0.5, cy: 0.2, w: 0.88, size: 0.11, font: "Playfair Display", color: CREAM, bind: "company", text: L("Dor de Cafea", "Кофейня", "Coffee House") },
        { k: "text", cx: 0.5, cy: 0.29, w: 0.88, size: 0.055, font: "Montserrat", color: GOLD, text: L("Cafeaua ta preferată", "Ваш любимый кофе", "Your favourite coffee") },
        { k: "qr", sq: [0.5, 0.56, 0.5], color: BROWN, background: CREAM },
        { k: "text", cx: 0.5, cy: 0.84, w: 0.86, size: 0.05, font: "Montserrat", color: CREAM, bind: "site", text: S_SITE },
      ],
    },
  },
  {
    id: "business-card",
    occasion: "business",
    industries: ["realty", "auto", "construction"],
    name: L("Ca o carte de vizită", "Как визитка", "Business card style"),
    background: WHITE,
    layouts: {
      landscape: [
        { k: "photo", sq: [0.2, 0.5, 0.42], mask: "rect", logo: true },
        { k: "shape", shape: "rect", box: [0.34, 0.16, 0.006, 0.68], fill: NAVY, bindColor: "brandColor1" },
        { k: "text", cx: 0.6, cy: 0.22, w: 0.46, size: 0.11, font: "Montserrat", color: NAVY, bind: "name", text: S_NAME, align: "left" },
        { k: "text", cx: 0.6, cy: 0.36, w: 0.46, size: 0.065, font: "Open Sans", color: "#5b6880", bind: "title", text: S_TITLE, align: "left" },
        { k: "text", cx: 0.6, cy: 0.54, w: 0.46, size: 0.065, font: "Open Sans", color: NAVY, bind: "phone", text: S_PHONE, align: "left" },
        { k: "text", cx: 0.6, cy: 0.66, w: 0.46, size: 0.065, font: "Open Sans", color: NAVY, bind: "email", text: S_EMAIL, align: "left" },
        { k: "text", cx: 0.6, cy: 0.78, w: 0.46, size: 0.065, font: "Open Sans", color: NAVY, bind: "site", text: S_SITE, align: "left" },
      ],
      portrait: [
        { k: "photo", sq: [0.5, 0.22, 0.36], mask: "rect", logo: true },
        { k: "text", cx: 0.5, cy: 0.46, w: 0.88, size: 0.09, font: "Montserrat", color: NAVY, bind: "name", text: S_NAME },
        { k: "text", cx: 0.5, cy: 0.53, w: 0.8, size: 0.05, font: "Open Sans", color: "#5b6880", bind: "title", text: S_TITLE },
        { k: "shape", shape: "rect", box: [0.4, 0.59, 0.2, 0.005], fill: NAVY, bindColor: "brandColor1" },
        { k: "text", cx: 0.5, cy: 0.67, w: 0.86, size: 0.05, font: "Open Sans", color: NAVY, bind: "phone", text: S_PHONE },
        { k: "text", cx: 0.5, cy: 0.73, w: 0.86, size: 0.05, font: "Open Sans", color: NAVY, bind: "email", text: S_EMAIL },
        { k: "text", cx: 0.5, cy: 0.79, w: 0.86, size: 0.05, font: "Open Sans", color: NAVY, bind: "site", text: S_SITE },
      ],
      strip: [
        { k: "text", cx: 0.5, cy: 0.32, w: 0.92, size: 0.26, font: "Montserrat", color: NAVY, bind: "name", text: S_NAME },
        { k: "text", cx: 0.5, cy: 0.7, w: 0.92, size: 0.22, font: "Open Sans", color: NAVY, bind: "phone", text: S_PHONE },
      ],
    },
    // One line, side by side: a real pen prints ~6 mm high, two stacked lines would be below 7 pt.
    stripThin: [
      { k: "text", cx: 0.25, cy: 0.5, w: 0.44, size: 0.22, font: "Montserrat", color: NAVY, bind: "name", text: S_NAME },
      { k: "text", cx: 0.72, cy: 0.5, w: 0.5, size: 0.2, font: "Open Sans", color: NAVY, bind: "phone", text: S_PHONE },
    ],
  },
  // ── Domenii ──
  {
    id: "beauty-salon",
    occasion: "business",
    industries: ["beauty"],
    name: L("Salon de frumusețe", "Салон красоты", "Beauty salon"),
    background: "#f7e6e1",
    layouts: {
      landscape: [
        { k: "shape", shape: "ellipse", sq: [0.5, 0.48, 0.84], fill: null, stroke: GOLD, strokeMm: 0.8 },
        { k: "text", cx: 0.5, cy: 0.4, w: 0.5, size: 0.14, font: "Cormorant Garamond", color: "#6d2e46", bind: "company", text: L("Salon Bella", "Салон Белла", "Bella Salon"), italic: true },
        { k: "text", cx: 0.5, cy: 0.58, w: 0.34, size: 0.06, font: "Montserrat", color: "#8a6d1a", bind: "phone", text: S_PHONE, ls: 0.08 },
      ],
      portrait: [
        { k: "shape", shape: "ellipse", sq: [0.5, 0.42, 0.8], fill: null, stroke: GOLD, strokeMm: 1 },
        { k: "text", cx: 0.5, cy: 0.4, w: 0.7, size: 0.12, font: "Cormorant Garamond", color: "#6d2e46", bind: "company", text: L("Salon Bella", "Салон Белла", "Bella Salon"), italic: true },
        { k: "text", cx: 0.5, cy: 0.5, w: 0.7, size: 0.05, font: "Montserrat", color: "#8a6d1a", bind: "phone", text: S_PHONE },
        { k: "text", cx: 0.5, cy: 0.8, w: 0.86, size: 0.05, font: "Montserrat", color: "#6d2e46", bind: "site", text: S_SITE, ls: 0.1 },
      ],
      strip: [{ k: "text", cx: 0.5, cy: 0.5, w: 0.92, size: 0.34, font: "Cormorant Garamond", color: "#6d2e46", bind: "company", text: L("Salon Bella", "Салон Белла", "Bella Salon"), italic: true }],
    },
  },
  {
    id: "it-code",
    occasion: "business",
    industries: ["it"],
    name: L("Pentru programatori", "Для программистов", "For developers"),
    background: "#0d1117",
    layouts: {
      landscape: [
        { k: "text", cx: 0.5, cy: 0.36, w: 0.7, size: 0.13, font: "Roboto", color: "#3fb950", text: L("<Hello, world />", "<Привет, мир />", "<Hello, world />") },
        { k: "text", cx: 0.5, cy: 0.6, w: 0.6, size: 0.08, font: "Roboto", color: "#e6edf3", bind: "company", text: S_COMPANY },
        { k: "shape", shape: "rect", box: [0.44, 0.74, 0.12, 0.02], fill: "#3fb950", bindColor: "brandColor1" },
      ],
      portrait: [
        { k: "text", cx: 0.5, cy: 0.4, w: 0.9, size: 0.09, font: "Roboto", color: "#3fb950", text: L("<Hello,\nworld />", "<Привет,\nмир />", "<Hello,\nworld />") },
        { k: "text", cx: 0.5, cy: 0.6, w: 0.86, size: 0.06, font: "Roboto", color: "#e6edf3", bind: "company", text: S_COMPANY },
      ],
      strip: [{ k: "text", cx: 0.5, cy: 0.5, w: 0.92, size: 0.3, font: "Roboto", color: "#3fb950", bind: "company", text: S_COMPANY }],
    },
  },
  {
    id: "construction-stripes",
    occasion: "business",
    industries: ["construction", "auto"],
    name: L("Construcții și auto", "Стройка и авто", "Construction & auto"),
    background: "#ffc629",
    layouts: {
      landscape: [
        { k: "shape", shape: "rect", box: [0, 0.82, 1, 0.18], fill: "#1d1d1f" },
        { k: "text", cx: 0.5, cy: 0.34, w: 0.7, size: 0.16, font: "Oswald", color: "#1d1d1f", bind: "company", text: L("CONSTRUCT PRO", "СТРОЙ ПРО", "BUILD PRO") },
        { k: "text", cx: 0.5, cy: 0.58, w: 0.6, size: 0.08, font: "Oswald", color: "#1d1d1f", bind: "phone", text: S_PHONE, ls: 0.08 },
      ],
      portrait: [
        { k: "shape", shape: "rect", box: [0, 0.88, 1, 0.12], fill: "#1d1d1f" },
        { k: "text", cx: 0.5, cy: 0.42, w: 0.9, size: 0.13, font: "Oswald", color: "#1d1d1f", bind: "company", text: L("CONSTRUCT PRO", "СТРОЙ ПРО", "BUILD PRO") },
        { k: "text", cx: 0.5, cy: 0.54, w: 0.8, size: 0.06, font: "Oswald", color: "#1d1d1f", bind: "phone", text: S_PHONE },
      ],
      strip: [{ k: "text", cx: 0.5, cy: 0.5, w: 0.92, size: 0.34, font: "Oswald", color: "#1d1d1f", bind: "company", text: L("CONSTRUCT PRO", "СТРОЙ ПРО", "BUILD PRO") }],
    },
  },
  {
    id: "medical-cross",
    occasion: "business",
    industries: ["medical"],
    name: L("Clinică", "Клиника", "Clinic"),
    background: WHITE,
    layouts: {
      landscape: [
        { k: "shape", shape: "rect", box: [0.17, 0.3, 0.04, 0.4], fill: "#0f8b8d", bindColor: "brandColor1" },
        { k: "shape", shape: "rect", box: [0.1, 0.41, 0.18, 0.18], fill: "#0f8b8d", bindColor: "brandColor1" },
        { k: "text", cx: 0.58, cy: 0.38, w: 0.56, size: 0.12, font: "Montserrat", color: "#0b4f6c", bind: "company", text: L("Clinica Sănătate", "Клиника Здоровье", "Health Clinic") },
        { k: "text", cx: 0.58, cy: 0.6, w: 0.5, size: 0.07, font: "Open Sans", color: "#0b4f6c", bind: "phone", text: S_PHONE },
      ],
      portrait: [
        { k: "shape", shape: "rect", box: [0.44, 0.16, 0.12, 0.2], fill: "#0f8b8d", bindColor: "brandColor1" },
        { k: "shape", shape: "rect", box: [0.37, 0.2, 0.26, 0.12], fill: "#0f8b8d", bindColor: "brandColor1" },
        { k: "text", cx: 0.5, cy: 0.5, w: 0.9, size: 0.09, font: "Montserrat", color: "#0b4f6c", bind: "company", text: L("Clinica Sănătate", "Клиника Здоровье", "Health Clinic") },
        { k: "text", cx: 0.5, cy: 0.6, w: 0.8, size: 0.05, font: "Open Sans", color: "#0b4f6c", bind: "phone", text: S_PHONE },
      ],
      strip: [{ k: "text", cx: 0.5, cy: 0.5, w: 0.92, size: 0.3, font: "Montserrat", color: "#0b4f6c", bind: "company", text: L("Clinica Sănătate", "Клиника Здоровье", "Health Clinic") }],
    },
  },
  {
    id: "school-notebook",
    occasion: "school",
    industries: ["education"],
    name: L("Carnetul meu", "Моя тетрадь", "My notebook"),
    background: "#e8f1ff",
    layouts: {
      landscape: [
        star(0.2, 0.3, 0.16, GOLD),
        { k: "shape", shape: "rounded", box: [0.3, 0.3, 0.4, 0.4], fill: WHITE, stroke: "#2f6fed", strokeMm: 0.8 },
        { k: "text", cx: 0.5, cy: 0.5, w: 0.36, size: 0.12, font: "Comfortaa", color: "#1d4fbf", bind: "name", text: L("Maria", "Мария", "Mary") },
        star(0.8, 0.72, 0.12, "#e5484d"),
      ],
      portrait: [
        { k: "shape", shape: "rounded", box: [0.12, 0.3, 0.76, 0.24], fill: WHITE, stroke: "#2f6fed", strokeMm: 1 },
        { k: "text", cx: 0.5, cy: 0.37, w: 0.7, size: 0.06, font: "Comfortaa", color: "#5b6880", text: L("Carnetul lui / al ei", "Тетрадь", "This notebook belongs to") },
        { k: "text", cx: 0.5, cy: 0.46, w: 0.7, size: 0.1, font: "Comfortaa", color: "#1d4fbf", bind: "name", text: L("Maria", "Мария", "Mary") },
        star(0.2, 0.12, 0.16, GOLD),
        star(0.8, 0.8, 0.2, "#e5484d"),
      ],
      strip: [{ k: "text", cx: 0.5, cy: 0.5, w: 0.92, size: 0.34, font: "Comfortaa", color: "#1d4fbf", bind: "name", text: L("Maria", "Мария", "Mary") }],
    },
  },
];

/** Every template: the notebook covers (`notebookCoverTemplates.ts`), the drawn mugs (`mugArtTemplates.ts`), the occasion / industry ones, the business-card families (`cardTemplates/`), flyers and the thermos band. */
export const STUDIO_TEMPLATES: readonly StudioTemplate[] = [...NOTEBOOK_COVER_TEMPLATES, ...MUG_ART_TEMPLATES, ...BASE_TEMPLATES, ...CARD_TEMPLATES, ...FLYER_TEMPLATES, ...BAND_TEMPLATES, ...TALL_TEMPLATES, ...SQUARE_TEMPLATES];

// ─── Instantiation ────────────────────────────────────────────────────────

const TEXT_PAD = 0.08;
/** Smallest text a template opens with: the quality check warns below 7 pt. */
export const TEMPLATE_MIN_PT = 7;

export function templateKinds(tpl: StudioTemplate): StudioKind[] {
  return (["mug", "notebook", "pen", "card", "flyer", "thermos", "pillow", "puzzle", "mousepad"] as const).filter((k) => templateLayout(tpl, k) != null);
}

/** Puzzle: the template is laid out for the heart — the puzzle is one (or the template has no other layout). */
function onHeart(tpl: StudioTemplate, kind: StudioKind, shape: PuzzleShape | null | undefined): boolean {
  return kind === "puzzle" && tpl.layouts.heart != null && (shape === "heart" || tpl.layouts.square == null);
}

/**
 * The template's layout for this product; a thermos one lies along it (`band`) or stands upright (`tall`), a heart
 * puzzle takes the heart's own (`shape`).
 */
export function templateLayout(tpl: StudioTemplate, kind: StudioKind, shape?: PuzzleShape | null): TplLayer[] | undefined {
  if (onHeart(tpl, kind, shape)) return tpl.layouts.heart;
  return tpl.layouts[KIND_ORIENTATION[kind]] ?? (kind === "thermos" ? tpl.layouts.tall : undefined);
}

/** Thermos: a template that stands upright. */
export function isUprightTemplate(tpl: StudioTemplate): boolean {
  return tpl.layouts.tall != null;
}

export interface StudioTemplateFilter {
  occasion?: StudioOccasion | null;
  industry?: StudioIndustry | null;
  /** Colour of the product's body: templates for white ones only are left out on another (`whiteOnly`). */
  body?: string | null;
}

/** The template may be offered on a body of this colour. */
export function fitsBody(tpl: StudioTemplate, bodyHex: string | null | undefined): boolean {
  return !tpl.whiteOnly || !bodyHex || isNearWhite(bodyHex);
}

/** A design begun from a white-mug template: on a coloured body its full wrap would be printed over the colour. */
export function designFitsBody(doc: StudioDoc, body: string | null | undefined): boolean {
  const tpl: StudioTemplate | null = studioTemplateById(doc.templateId);
  return (!tpl || fitsBody(tpl, body)) && (!body || isNearWhite(body) || !doc.surfaces.some((s) => s.layers.some((l) => isWrapArt(l, s))));
}

/** The occasions a product has templates for: no chip that opens an empty list. */
export function studioOccasionsFor(kind: StudioKind, body?: string | null): StudioOccasion[] {
  const has = new Set<StudioOccasion>(studioTemplatesFor(kind, { body }).map((t) => t.occasion));
  return STUDIO_OCCASIONS.filter((o) => has.has(o));
}

/**
 * Templates for a product, optionally filtered by occasion / industry (seasonal ones first). The heart puzzle
 * (`shape`) has only those laid out for the heart; the other puzzles only the square ones.
 */
export function studioTemplatesFor(kind: StudioKind, filter: StudioTemplateFilter = {}, shape?: PuzzleShape | null): StudioTemplate[] {
  return STUDIO_TEMPLATES.filter(
    (t) =>
      (kind === "puzzle" ? (shape === "heart" ? t.layouts.heart : t.layouts.square) != null : templateLayout(t, kind) != null) &&
      t.side !== "back" &&
      fitsBody(t, filter.body) &&
      (!filter.occasion || t.occasion === filter.occasion) &&
      (!filter.industry || (t.industries ?? []).includes(filter.industry)),
  );
}

export function studioTemplateById(id: string | null | undefined): StudioTemplate | null {
  return STUDIO_TEMPLATES.find((t) => t.id === id) ?? null;
}

/** Business-card backs («Adaugă verso» → «Șablon»). */
export function studioCardBackTemplates(): StudioTemplate[] {
  return studioBackTemplates("card");
}

/** Backs of a sheet product (business card / flyer). */
export function studioBackTemplates(kind: "card" | "flyer"): StudioTemplate[] {
  return STUDIO_TEMPLATES.filter((t) => t.side === "back" && t.layouts[KIND_ORIENTATION[kind]] != null);
}

function sqBox(sq: Sq, W: number, H: number): { x: number; y: number; w: number; h: number } {
  const s: number = sq[2] * Math.min(W, H);
  return { x: sq[0] * W - s / 2, y: sq[1] * H - s / 2, w: s, h: s };
}

function relBox(b: readonly [number, number, number, number], W: number, H: number) {
  return { x: b[0] * W, y: b[1] * H, w: b[2] * W, h: b[3] * H };
}

/** Width of the drawn mug templates' 21 × 9.6 cm field that fits into this print area (`scaleLayer` scales the same way). */
const artWidth = (W: number, H: number): number => Math.min(W, (H * 210) / 96);

/** The box round its own middle, in its own proportions on a print area of any shape. */
function keptBox(b: readonly [number, number, number, number], W: number, H: number) {
  const w: number = b[2] * artWidth(W, H);
  const h: number = (b[3] * artWidth(W, H) * 96) / 210;
  return { x: (b[0] + b[2] / 2) * W - w / 2, y: (b[1] + b[3] / 2) * H - h / 2, w, h };
}

function buildLayer(l: TplLayer, W: number, H: number, lang: ShopLang): StudioLayer {
  const m: number = Math.min(W, H);
  switch (l.k) {
    case "text": {
      // Sizes are a share of the area, but never below the print minimum (a real pen is ~6 mm high).
      const sizeMm: number = Math.max((l.sizeIn?.[lang] ?? l.size) * m, ptToMm(TEMPLATE_MIN_PT));
      const lines: number = l.text[lang].split("\n").length;
      const lh: number = l.lh ?? 1.2;
      const h: number = l.h != null ? l.h * H : lines * sizeMm * lh + sizeMm * TEXT_PAD * 2;
      // (A drawn mug template keeps its proportions on a mug of another shape, like the figures of its ground.)
      const w: number = l.fit ? l.w * artWidth(W, H) : l.w * W;
      // The drawn mug templates give their outlines for a wrap 96 mm high.
      const drawn: number = l.fit ? m / 96 : 1;
      const t: StudioTextLayer = {
        id: studioId(),
        kind: "text",
        x: l.cx * W - w / 2,
        y: l.cy * H - h / 2,
        w,
        h,
        rotation: 0,
        text: l.text[lang],
        fontFamily: l.font,
        bold: l.bold ?? true,
        ...(l.italic ? { italic: true } : {}),
        sizePt: Math.max(TEMPLATE_MIN_PT, Math.round(mmToPt(sizeMm) * 10) / 10),
        color: l.color,
        align: l.align ?? "center",
        lineHeight: lh,
        ...(l.ls ? { letterSpacingEm: l.ls } : {}),
        ...(l.arc ? { arcDeg: l.arc } : {}),
        ...(l.stroke ? { stroke: { color: l.stroke.color, widthMm: Math.max(Math.min(0.1, l.stroke.mm), l.stroke.mm * drawn) } } : {}),
        ...(l.shadow ? { shadow: { color: "#000000", blurMm: 0.8, dxMm: 0.4, dyMm: 0.4 } } : {}),
        ...(l.bind ? { bind: l.bind } : {}),
        ...(l.bind || l.ph ? { placeholder: true } : {}),
        by: "template",
        ...(l.bindColor ? { bindColor: l.bindColor } : {}),
        ...(l.slot ? { name: `slot:${l.slot}` } : {}),
        ...(l.mark ? { name: l.mark } : {}),
        ...(l.room ? { room: { w: l.room[0], h: l.room[1], cx: l.cx, cy: l.cy } } : {}),
        ...(l.needed ? { needed: true } : {}),
        ...(l.twin ? { twin: l.twin } : {}),
        ...(l.fit ? { fitMm: l.fit * artWidth(W, H) } : {}),
        ...(l.caps ? { caps: true } : {}),
        ...(l.extra ? { extra: true } : {}),
        ...(l.fx ? { fx: l.fx.k === "extrude" ? { ...l.fx, mm: Math.max(0.1, l.fx.mm * drawn) } : l.fx } : {}),
      };
      return t;
    }
    case "shape": {
      const b = l.sq ? sqBox(l.sq, W, H) : l.keep ? keptBox(l.box!, W, H) : relBox(l.box!, W, H);
      return {
        id: studioId(),
        kind: "shape",
        shape: l.shape,
        ...(l.art ? { art: l.art } : {}),
        ...(l.locked ? { locked: true } : {}),
        ...b,
        rotation: l.rot ?? 0,
        fill: l.fill,
        ...(l.stroke ? { stroke: l.stroke, strokeMm: l.strokeMm ?? 0.5, ...(l.dashMm ? { dashMm: l.dashMm } : {}) } : {}),
        ...(l.opacity != null ? { opacity: l.opacity } : {}),
        ...(l.bindColor ? { bindColor: l.bindColor } : {}),
        ...(l.sample ? { name: STUDIO_SAMPLE_SHAPE } : {}),
        ...(l.photoEdge ? { name: PHOTO_EDGE_SHAPE } : {}),
        ...(l.photoBand ? { name: PHOTO_BAND_SHAPE } : {}),
      };
    }
    case "photo": {
      const b = l.sq ? sqBox(l.sq, W, H) : l.keep ? keptBox(l.box!, W, H) : relBox(l.box!, W, H);
      return {
        id: studioId(),
        kind: "image",
        ...b,
        rotation: l.rot ?? 0,
        src: null,
        mask: l.mask,
        crop: { zoom: 1, ox: 0, oy: 0 },
        ...(l.frame ? { frame: { color: l.frame.color, widthMm: l.frame.mm } } : {}),
        ...(l.logo ? { bind: "logo" as const, name: "logo" } : {}),
        ...(l.hug ? { slot: { x: b.x, y: b.y, w: b.w, h: b.h } } : {}),
        ...(l.twin ? { twin: l.twin } : {}),
        ...(l.sampleArt ? { sampleArt: l.sampleArt } : {}),
      };
    }
    case "stack":
    case "flow":
      throw new Error("stack / flow layers are expanded by templateSurface");
    case "qr": {
      const b = sqBox(l.sq, W, H);
      const q: StudioQrLayer = l.vcard
        ? { id: studioId(), kind: "qr", ...b, rotation: 0, qr: { type: "vcard", data: {} }, color: l.color, background: l.background, bind: "vcard" }
        : { id: studioId(), kind: "qr", ...b, rotation: 0, qr: { type: "url", data: { url: "" } }, color: l.color, background: l.background };
      return q;
    }
  }
}

/**
 * A new document from a template for a product (its print area), in the
 * customer's language, filled with «Datele mele». The QR codes take the
 * customer's site when there is one.
 */
export function instantiateStudioTemplate(
  tpl: StudioTemplate,
  kind: StudioKind,
  specs: readonly StudioSurfaceSpec[],
  lang: ShopLang,
  fields: StudioFields = {},
  productColorHex?: string | null,
): StudioDoc {
  // A cushion template is drawn for the square; the other formats share the area out anew.
  if (kind === "pillow" && pillowFormatOf(specs[0]) !== "square") return pillowToFormat(instantiateStudioTemplate(tpl, kind, pillowSpecs(specs, "square"), lang, fields, productColorHex), specs);
  // A puzzle (a mouse pad) likewise: the square of its short side, then its print file lying or upright. The heart has its own layout.
  if (isFlatFileKind(kind) && specs[0] && specs[0].widthMm !== specs[0].heightMm && !onHeart(tpl, kind, specs[0].shape)) {
    const side: number = Math.min(specs[0].widthMm, specs[0].heightMm);
    const px: number = Math.min(specs[0].pxW, specs[0].pxH);
    const square: StudioSurfaceSpec[] = specs.map((s) => ({ ...s, widthMm: side, heightMm: side, pxW: px, pxH: px }));
    // Then inside this file's safe line (the magnetic card's is wider than the square layouts' margins).
    return puzzleIntoSafe(pillowToFormat(instantiateStudioTemplate(tpl, kind, square, lang, fields, productColorHex), specs), specs);
  }
  // A thermos template brings its own way round (along / upright).
  const spec: StudioSurfaceSpec = (kind === "thermos" ? thermosSpecs(specs, isUprightTemplate(tpl) ? "across" : "along") : specs)[0]!;
  const doc: StudioDoc = {
    v: STUDIO_DOC_VERSION,
    id: studioId("d"),
    kind,
    templateId: tpl.id,
    // Optional surfaces (a business card's back) are added by the customer, not by the template.
    surfaces: [templateSurface(tpl, kind, spec, lang, fields, productColorHex), ...specs.slice(1).filter((s) => !s.optional).map((s) => ({ ...surfaceBase(s), layers: [] }))],
    updatedAt: 0,
  };
  let filled: StudioDoc = applyStudioFields(doc, fields);
  // A photo layout has one caption and no field of its own: a name given before the template is it.
  const name: string = fields.name?.trim() ?? "";
  if (tpl.onBody && name) filled = { ...filled, surfaces: filled.surfaces.map((s) => ({ ...s, layers: s.layers.map((l) => (l.kind === "text" && l.placeholder ? { ...l, text: name, placeholder: false, by: "visitor" as const } : l)) })) };
  // Thermos: readable on any body colour, and the template's own colours come back with a white one.
  if (kind === "thermos") return { ...filled, surfaces: filled.surfaces.map((s) => startSizes(startInkSurface(s, productColorHex ?? "#ffffff"))) };
  if (tpl.keepInk) {
    // Over a photo the template's own ink; without one the caption stands on the product itself.
    const bare: string = spec.whiteAs ? INK_DARK : readableInk(productColorHex ?? "#ffffff");
    if (kind === "notebook") filled = { ...filled, surfaces: filled.surfaces.map(clearOfStrap) };
    return { ...filled, surfaces: filled.surfaces.map((s) => ({ ...s, layers: s.layers.map((l) => (l.kind === "text" && l.room ? { ...l, room: { ...l.room, inks: { photo: l.color, bare } } } : l)) })) };
  }
  if (spec.whiteAs) return { ...filled, surfaces: filled.surfaces.map((s) => inkForSublimation(s, spec.whiteAs!)) };
  // A notebook: the design stands on the cover colour; its inks read on it and follow another colour (`productInk.ts`).
  if (kind === "notebook") return { ...filled, surfaces: filled.surfaces.map((s) => clearOfStrap(startInkSurface(followName(s), productColorHex ?? "#ffffff"))) };
  if (kind !== "pen" && !isColouredMug(kind, productColorHex) && !tpl.onBody) return filled;
  // On a pen / a coloured mug the body colour shows: texts that would vanish on it take white / navy.
  return { ...filled, surfaces: filled.surfaces.map((s) => recolorForProduct(s, productColorHex ?? "#ffffff")) };
}

/**
 * Notebook: a template's small figures (hearts, snowflakes, balloons) that
 * would lie under the elastic band move left, clear of it (owner QA
 * 2026-12-16). Wide shapes (bands, frames) and photos stay as they are.
 */
function clearOfStrap(s: StudioDoc["surfaces"][number]): StudioDoc["surfaces"][number] {
  const edge: number = s.widthMm - notebookStrapZoneMm(s.widthMm);
  let changed = false;
  const layers: StudioLayer[] = s.layers.map((l) => {
    if (l.kind !== "shape" || l.hidden) return l;
    const b = layerBounds(l);
    if (b.w >= s.widthMm * 0.3 || b.x + b.w <= edge) return l;
    changed = true;
    return { ...l, x: l.x - (b.x + b.w - edge) };
  });
  return changed ? { ...s, layers } : s;
}

/**
 * One surface drawn from a template (no «Datele mele» yet: callers apply
 * them): the front of a new document, or a business card's back.
 */
export function templateSurface(
  tpl: StudioTemplate,
  kind: StudioKind,
  spec: StudioSurfaceSpec,
  lang: ShopLang,
  typedFields: StudioFields = {},
  productColorHex?: string | null,
): StudioDoc["surfaces"][number] {
  // Business cards / flyers: the details as printed (a Moldovan phone in the international style) — the stacks and flows are laid out for them.
  const fields: StudioFields = printedFields(typedFields, kind);
  const W: number = spec.widthMm;
  const H: number = spec.heightMm;
  const thin: TplLayer[] | undefined = kind === "pen" && H < PEN_THIN_MM ? tpl.stripThin : undefined;
  const tall: TplLayer[] | undefined = kind === "flyer" && isTallFlyer(W, H) ? tpl.layouts.flyerDl : undefined;
  const layout: TplLayer[] = thin ?? tall ?? tpl.layoutFor?.(kind, W, H) ?? templateLayout(tpl, kind, spec.shape) ?? tpl.layouts.landscape ?? tpl.layouts.portrait ?? [];
  const site: string = fields.site?.trim() ?? "";
  // An optional field left empty takes its decoration with it (once the customer typed anything).
  const typed: boolean = cardHasData(fields);
  const shown = (l: TplLayer): boolean => !typed || l.k === "stack" || !l.showIf || hasField(fields, l.showIf);
  // Business cards: columns laid out from the details, a monogram for a missing logo. Flyers: flows of wrapped texts.
  const flat: TplLayer[] = layout
    .filter(shown)
    .filter((l) => kind !== "notebook" || !isCoverBackdrop(l, W, H))
    .flatMap((l) => (l.k === "stack" ? expandStack(l, fields, W, H) : l.k === "photo" && l.logo ? logoOrFallback(l, fields) : [l]))
    .filter(shown);
  let flowNo = 0;
  const layers: StudioLayer[] = flat.flatMap((l) => (l.k === "flow" ? expandFlow(l, `f${flowNo++}`, fields, W, H, lang) : [buildLayer(l, W, H, lang)])).map((built) => {
    // A logo is shown whole, wide or tall (business cards and flyers fit theirs in `cardBuild.ts`).
    if (built.kind === "image" && built.bind === "logo" && !isSheetKind(kind)) return { ...built, fit: "contain" as const };
    return built.kind === "qr" && site && !built.bind ? { ...built, qr: { type: "url", data: { url: site } } } : built;
  });
  if (!isSheetKind(kind)) linkHalves(flat, layers, lang);
  return { ...surfaceBase(spec), background: templateBackground(kind, tpl.background, productColorHex), layers };
}

/** Unfinished words know the text that ends them: the next one, else the one before («Мария, сладких снов!»). `flat` and `layers` match one to one (no flows here). */
function linkHalves(flat: readonly TplLayer[], layers: StudioLayer[], lang: ShopLang): void {
  const texts: number[] = flat.flatMap((l, i) => (l.k === "text" && !l.mark ? [i] : []));
  texts.forEach((i, n) => {
    const l = flat[i]!;
    const other: number | undefined = texts[n + 1] ?? texts[n - 1];
    if (l.k === "text" && other != null && (l.half || /[,:]$/.test(l.text[lang]))) layers[i] = { ...(layers[i] as StudioTextLayer), half: layers[other]!.id };
  });
}

/**
 * A flow as text layers: one per item the customer will see (an empty
 * optional field is left out once they typed anything), first drawn one
 * under the other by estimate; `layoutFlows` wraps and stacks them for real.
 */
function expandFlow(fl: TplFlow, group: string, fields: StudioFields, W: number, H: number, lang: ShopLang): StudioLayer[] {
  const typed: boolean = cardHasData(fields);
  const items = fl.items.filter((it) => !typed || it.keep || !it.bind || hasField(fields, it.bind));
  const m: number = Math.min(W, H);
  const align = fl.align ?? "left";
  const wMm: number = fl.w * W;
  const xMm: number = align === "left" ? fl.x * W : align === "right" ? fl.x * W - wMm : fl.x * W - wMm / 2;
  const top: number = fl.y * H;
  const bottom: number = (fl.y + fl.h) * H;
  let y: number = top;
  return items.map((it, i) => {
    const gap: number = i > 0 ? (it.gap ?? 0) * H : 0;
    y += gap;
    const sizeMm: number = Math.max(it.size * m, ptToMm(TEMPLATE_MIN_PT));
    const lh: number = it.lh ?? 1.15;
    const sample: string = it.text?.[lang] ?? (it.bind ? (FLOW_SAMPLES[it.bind]?.[lang] ?? "") : "");
    const value: string = it.bind ? (fields[it.bind]?.trim() ?? "") : "";
    const text: string = flowText(value || sample, it.list);
    const h: number = text.split("\n").length * sizeMm * lh + sizeMm * TEXT_PAD * 2;
    const t: StudioTextLayer = {
      id: studioId(),
      kind: "text",
      x: xMm,
      y,
      w: wMm,
      h,
      rotation: 0,
      text,
      fontFamily: it.font,
      bold: it.bold ?? false,
      ...(it.italic ? { italic: true } : {}),
      sizePt: Math.max(TEMPLATE_MIN_PT, Math.round(mmToPt(sizeMm) * 10) / 10),
      color: it.color,
      align,
      lineHeight: lh,
      ...(it.ls ? { letterSpacingEm: it.ls } : {}),
      ...(it.bind ? { bind: it.bind } : {}),
      ...(it.bind && !value ? { placeholder: true } : {}),
      ...(!it.bind && it.slot ? { placeholder: true } : {}),
      by: value ? "visitor" : "template",
      ...(it.bindColor ? { bindColor: it.bindColor } : {}),
      // A slot keeps its id in the flow name (`cardSlotOf` reads it).
      name: flowName({ group, anchor: fl.anchor ?? "top", top, bottom, gap, list: it.list ?? null, ...(it.slot ? { slot: it.slot } : {}) }),
    };
    y += h;
    return t;
  });
}

/** A shape that would cover half the notebook or more, or a band from edge to edge: a backdrop, not a design on the cover. */
function isCoverBackdrop(l: TplLayer, W: number, H: number): boolean {
  if (l.k !== "shape" || l.sample || l.photoEdge || l.photoBand || !l.fill) return false;
  const band: boolean = (l.shape === "rect" || l.shape === "rounded") && l.box != null && l.box[2] >= 0.9;
  return band || layerShare(l, W, H) >= 0.5;
}

/** Share of the area a shape / photo box takes. */
function layerShare(l: TplShape | TplPhoto, W: number, H: number): number {
  if (l.box) return l.box[2] * l.box[3];
  return l.sq ? (l.sq[2] * Math.min(W, H)) ** 2 / (W * H) : 0;
}

/** Photos and filled figures of a notebook layout cover this much or more: a full-cover design. */
export const NOTEBOOK_FULL_COVER_SHARE = 0.5;

/**
 * Notebook gallery tiers: 0 — the cover designs on the notebook colour
 * (`notebookCoverTemplates.ts`), 1 — the other designs, 2 — photos all over
 * the cover (panorama, collage, grid…), offered last. Other products: 0.
 */
export function notebookTemplateTier(tpl: StudioTemplate, kind: StudioKind): 0 | 1 | 2 {
  if (kind !== "notebook") return 0;
  if (tpl.id.startsWith(NOTEBOOK_COVER_PREFIX)) return 0;
  const W = 140;
  const H = 214;
  const layout: TplLayer[] = tpl.layoutFor?.(kind, W, H) ?? templateLayout(tpl, kind) ?? [];
  let share = 0;
  for (const l of layout) if (l.k === "photo" || (l.k === "shape" && l.fill && !l.sample)) share += layerShare(l, W, H);
  return share >= NOTEBOOK_FULL_COVER_SHARE ? 2 : 1;
}

/** A mug whose body is not white (BUKS black / navy / red / green…): UV prints on the body colour. */
export function isColouredMug(kind: StudioKind, productColorHex: string | null | undefined): boolean {
  return kind === "mug" && !!productColorHex && !isNearWhite(productColorHex);
}

/**
 * The template background on this product. A white / cream background is «no
 * background» on a white mug, but on a pen it would print a white band over
 * the body colour: dropped there. On a coloured mug (UV on the body colour)
 * every template background is dropped — an opaque full wrap would turn a
 * black mug white or navy; the design sits on the real body colour. A
 * notebook never takes one: the cover colour is the background.
 */
export function templateBackground(kind: StudioKind, background: string | null, productColorHex?: string | null): string | null {
  // A notebook keeps its own colour: a red notebook under a red background makes no sense (owner, 2026-12-16).
  if (kind === "notebook" || isColouredMug(kind, productColorHex)) return null;
  return kind === "pen" && isNearWhite(background) ? null : background;
}
