import type { Locale } from "@/lib/i18n";

/** «Фото / Документ» and the price in the walk-in upload (print.anvi.md, `/`). */
export interface WalkInPrintStrings {
  kind: string;
  photo: string;
  doc: string;
  photoHint: string;
  docHint: string;
  /** Pictures and documents in one upload, nobody chose: what each is printed as. */
  mixed: (photos: number, docs: number) => string;
  /** «Фото» was chosen for all, but these files are not pictures. */
  onlyPictures: (docs: number) => string;
  size: string;
  otherSize: string;
  finish: string;
  glossy: string;
  matte: string;
  material: string;
  paper: string;
  magnet: string;
  resized: (from: string, to: string) => string;
  cardFit: string;
  cardFill: string;
  cardWhole: string;
  polaroidHint: string;
  sides: string;
  oneSided: string;
  twoSided: string;
  /** On its own, in a list of options. */
  twoSidedLong: string;
  pages: (n: number) => string;
  lei: (n: number) => string;
  /** Short, in place of a price. */
  studioPrice: string;
  total: string;
  /** The priced part, while some files have no price. */
  priced: string;
  unpriced: (n: number) => string;
  whyUnpriced: string;
  totalUnknown: string;
  tooMany: (max: number, over: number) => string;
}

const ruForm = (n: number, one: string, few: string, many: string): string => {
  const m10 = n % 10;
  const m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};
/** «20 de pagini», «19 pagini». */
const roCount = (n: number, one: string, many: string): string => (n === 1 ? `1 ${one}` : `${n} ${n % 100 === 0 || n % 100 >= 20 ? "de " : ""}${many}`);
const enCount = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const ruFiles = (n: number): string => `${n} ${ruForm(n, "файл", "файла", "файлов")}`;

export const WALK_IN_PRINT_STRINGS: Record<Locale, WalkInPrintStrings> = {
  ru: {
    kind: "Что печатаем",
    photo: "Фото",
    doc: "Документ",
    photoHint: "на фотобумаге",
    docHint: "на обычной бумаге",
    mixed: (p, d) => `Картинки (${p}) напечатаем как фото, остальное (${d}) – как документы. Можно выбрать одно для всех.`,
    onlyPictures: (d) => `${ruFiles(d)} – не картинки, их напечатаем как документы.`,
    size: "Размер фото",
    otherSize: "Другой размер",
    finish: "Поверхность",
    glossy: "Глянцевая",
    matte: "Матовая",
    material: "Вид",
    paper: "На бумаге",
    magnet: "Магнит",
    resized: (from, to) => `Магниты ${from} мы не делаем. Поставили ближайший размер: ${to}.`,
    cardFit: "Фото на карточке",
    cardFill: "На всю рамку",
    cardWhole: "Целиком",
    polaroidHint: "Белая карточка с широким полем снизу.",
    sides: "Стороны",
    oneSided: "С одной",
    twoSided: "С двух",
    twoSidedLong: "с двух сторон",
    pages: (n) => `${n} стр.`,
    lei: (n) => `${n} ${ruForm(n, "лей", "лея", "лей")}`,
    studioPrice: "цену подтвердит студия",
    total: "Итого",
    priced: "С ценой",
    unpriced: (n) => `Ещё ${ruFiles(n)}: цену подтвердит студия`,
    whyUnpriced: "Сразу не считаем ссылки, Word, файлы без числа страниц, фото из TIFF с несколькими страницами и размеры не из прайса.",
    totalUnknown: "Цену подтвердит студия",
    tooMany: (max, over) => `В одном заказе можно отправить до ${max} файлов. Уберите ${ruFiles(over)} и отправьте вторым заказом.`,
  },
  ro: {
    kind: "Ce imprimăm",
    photo: "Foto",
    doc: "Document",
    photoHint: "pe hârtie foto",
    docHint: "pe hârtie obișnuită",
    mixed: (p, d) => `Imaginile (${p}) le imprimăm ca fotografii, restul (${d}) ca documente. Puteți alege același lucru pentru toate.`,
    onlyPictures: (d) => `${roCount(d, "fișier nu este imagine: îl", "fișiere nu sunt imagini: le")} imprimăm ca document.`,
    size: "Dimensiunea foto",
    otherSize: "Altă dimensiune",
    finish: "Suprafața",
    glossy: "Lucioasă",
    matte: "Mată",
    material: "Tipul",
    paper: "Pe hârtie",
    magnet: "Magnet",
    resized: (from, to) => `Magneți de ${from} nu facem. Am ales cea mai apropiată dimensiune: ${to}.`,
    cardFit: "Fotografia pe card",
    cardFill: "Umple rama",
    cardWhole: "Întreagă",
    polaroidHint: "Card alb cu margine lată jos.",
    sides: "Fețe",
    oneSided: "O față",
    twoSided: "Față-verso",
    twoSidedLong: "față-verso",
    pages: (n) => `${n} pag.`,
    lei: (n) => (n === 1 ? "1 leu" : roCount(n, "leu", "lei")),
    studioPrice: "prețul îl confirmă studioul",
    total: "Total",
    priced: "Cu preț",
    unpriced: (n) => `Încă ${roCount(n, "fișier", "fișiere")}: prețul îl confirmă studioul`,
    whyUnpriced: "Nu calculăm pe loc linkurile, fișierele Word, fișierele fără număr de pagini, fotografiile din TIFF cu mai multe pagini și dimensiunile din afara listei de prețuri.",
    totalUnknown: "Prețul îl confirmă studioul",
    tooMany: (max, over) => `Într-o comandă puteți trimite până la ${max} de fișiere. Scoateți ${roCount(over, "fișier", "fișiere")} și trimiteți în a doua comandă.`,
  },
  en: {
    kind: "What we print",
    photo: "Photo",
    doc: "Document",
    photoHint: "on photo paper",
    docHint: "on plain paper",
    mixed: (p, d) => `Pictures (${p}) are printed as photos, the rest (${d}) as documents. You can choose one for all.`,
    onlyPictures: (d) => `${enCount(d, "file is", "files are")} not a picture and will be printed as a document.`,
    size: "Photo size",
    otherSize: "Another size",
    finish: "Finish",
    glossy: "Glossy",
    matte: "Matte",
    material: "Type",
    paper: "On paper",
    magnet: "Magnet",
    resized: (from, to) => `We don't make ${from} magnets. We chose the closest size: ${to}.`,
    cardFit: "Photo on the card",
    cardFill: "Fill the frame",
    cardWhole: "Whole",
    polaroidHint: "A white card with a wide margin at the bottom.",
    sides: "Sides",
    oneSided: "One",
    twoSided: "Both",
    twoSidedLong: "both sides",
    pages: (n) => enCount(n, "page", "pages"),
    lei: (n) => `${n} ${n === 1 ? "leu" : "lei"}`,
    studioPrice: "the studio will confirm the price",
    total: "Total",
    priced: "Priced",
    unpriced: (n) => `${enCount(n, "more file", "more files")}: the studio will confirm the price`,
    whyUnpriced: "Links, Word files, files without a page count, photos from a TIFF with several pages and sizes outside the price list are not priced here.",
    totalUnknown: "The studio will confirm the price",
    tooMany: (max, over) => `One order takes up to ${max} files. Remove ${enCount(over, "file", "files")} and send them as a second order.`,
  },
};
