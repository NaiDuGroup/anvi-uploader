import type { Locale } from "@/lib/i18n";

/** «Фотопечать», «Печать документов» and the price in the walk-in upload (print.anvi.md, `/`). */
export interface WalkInPrintStrings {
  /** The two parts of the page, and what each is for. */
  photoTile: string;
  docTile: string;
  /** Of a file: «Фото 10×15», «Документ A4». */
  photo: string;
  doc: string;
  addPhotos: string;
  /** Pictures among the documents. */
  arePhotos: (n: number) => string;
  printAsPhotos: string;
  /** Picked in «Фотопечать», but no pictures. */
  notPictures: (n: number) => string;
  /** The files of the other part of the page go in the same order. */
  alsoPhotos: (n: number) => string;
  alsoDocs: (n: number) => string;
  show: string;
  crop: string;
  /** Under the crop button: what happens without it. */
  cropHint: string;
  cropLook: (n: number) => string;
  size: string;
  otherSize: string;
  finish: string;
  glossy: string;
  matte: string;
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
  /** Too many positions: documents and files without a price are one each. */
  tooManyLines: (max: number, over: number) => string;
  /** The files go up while the form is filled in. */
  uploading: {
    progress: (done: number, total: number, photos: boolean) => string;
    ready: (total: number, photos: boolean) => string;
    offline: string;
    limit: string;
    notLoaded: (n: number, total: number) => string;
    notLoadedHint: string;
    /** After the first names. */
    more: (n: number) => string;
    retry: string;
  };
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
    photoTile: "Фотопечать",
    docTile: "Печать документов",
    photo: "Фото",
    doc: "Документ",
    addPhotos: "Выберите фото",
    arePhotos: (n) => `Картинок: ${n}. Сейчас выбрана печать на обычной бумаге.`,
    printAsPhotos: "Напечатать на фотобумаге",
    notPictures: (n) => `Не картинки: ${ruFiles(n)}. Добавили в «Печать документов».`,
    alsoPhotos: (n) => `В этом же заказе фото: ${ruFiles(n)}`,
    alsoDocs: (n) => `В этом же заказе документы: ${ruFiles(n)}`,
    show: "Показать",
    crop: "Кадрировать фото",
    cropHint: "Необязательно. Если пропорции не совпадают, лишнее обрежем по центру, а квадратные фото напечатаем целиком, с белыми полями.",
    cropLook: (n) => `Лучше проверить: ${ruFiles(n)}. Обрежется заметная часть или останутся широкие поля.`,
    size: "Размер фото",
    otherSize: "Другой размер",
    finish: "Поверхность",
    glossy: "Глянцевая",
    matte: "Матовая",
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
    tooManyLines: (max, over) =>
      `Документы и файлы без цены идут в заказе по одному, не больше ${max} позиций. Фото одного размера и вида считаются вместе. Уберите ${ruFiles(over)} и отправьте вторым заказом.`,
    uploading: {
      progress: (done, total, photos) => `Загружаем ${photos ? "фото" : "файлы"}: ${done} из ${total}`,
      ready: (total, photos) => (photos ? `Все фото загружены: ${total}` : `Все файлы загружены: ${total}`),
      offline: "Нет интернета. Продолжим сами, как только появится связь.",
      limit: "Сейчас слишком много загрузок. Подождём и продолжим сами, страницу не закрывайте.",
      notLoaded: (n, total) => `Не загрузились: ${ruFiles(n)} из ${total}`,
      notLoadedHint: "Остальные уже у нас. Проверьте интернет и нажмите «Повторить».",
      more: (n) => `и ещё ${n}`,
      retry: "Повторить",
    },
  },
  ro: {
    photoTile: "Printare foto",
    docTile: "Printare documente",
    photo: "Foto",
    doc: "Document",
    addPhotos: "Alegeți fotografiile",
    arePhotos: (n) => `Imagini: ${n}. Acum este aleasă hârtia obișnuită.`,
    printAsPhotos: "Imprimă pe hârtie foto",
    notPictures: (n) => `Nu sunt imagini: ${roCount(n, "fișier", "fișiere")}. Le găsiți la „Printare documente”.`,
    alsoPhotos: (n) => `În aceeași comandă, fotografii: ${roCount(n, "fișier", "fișiere")}`,
    alsoDocs: (n) => `În aceeași comandă, documente: ${roCount(n, "fișier", "fișiere")}`,
    show: "Arată",
    crop: "Încadrează fotografiile",
    cropHint: "Opțional. Dacă proporțiile nu se potrivesc, tăiem surplusul din margini, iar fotografiile pătrate le imprimăm întregi, cu margini albe.",
    cropLook: (n) => `Merită verificat: ${roCount(n, "fișier", "fișiere")}. Se taie o parte vizibilă sau rămân margini late.`,
    size: "Dimensiunea foto",
    otherSize: "Altă dimensiune",
    finish: "Suprafața",
    glossy: "Lucioasă",
    matte: "Mată",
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
    tooManyLines: (max, over) =>
      `Documentele și fișierele fără preț intră în comandă câte unul, cel mult ${max} de poziții. Fotografiile de aceeași dimensiune și același tip se numără împreună. Scoateți ${roCount(over, "fișier", "fișiere")} și trimiteți în a doua comandă.`,
    uploading: {
      progress: (done, total, photos) => `Încărcăm ${photos ? "fotografiile" : "fișierele"}: ${done} din ${total}`,
      ready: (total, photos) => (photos ? `Toate fotografiile sunt încărcate: ${total}` : `Toate fișierele sunt încărcate: ${total}`),
      offline: "Nu este internet. Continuăm singuri când revine conexiunea.",
      limit: "Acum sunt prea multe încărcări. Așteptăm și continuăm singuri, nu închideți pagina.",
      notLoaded: (n, total) => `Nu s-au încărcat: ${roCount(n, "fișier", "fișiere")} din ${total}`,
      notLoadedHint: "Celelalte sunt deja la noi. Verificați internetul și apăsați „Repetă”.",
      more: (n) => `și încă ${n}`,
      retry: "Repetă",
    },
  },
  en: {
    photoTile: "Photo printing",
    docTile: "Document printing",
    photo: "Photo",
    doc: "Document",
    addPhotos: "Choose photos",
    arePhotos: (n) => `Pictures: ${n}. Plain paper is chosen now.`,
    printAsPhotos: "Print on photo paper",
    notPictures: (n) => `Not pictures: ${enCount(n, "file", "files")}. Added to “Document printing”.`,
    alsoPhotos: (n) => `Photos in the same order: ${enCount(n, "file", "files")}`,
    alsoDocs: (n) => `Documents in the same order: ${enCount(n, "file", "files")}`,
    show: "Show",
    crop: "Crop the photos",
    cropHint: "Optional. If the proportions differ, we trim the excess evenly, and print square photos whole, with white margins.",
    cropLook: (n) => `Worth a look: ${enCount(n, "file", "files")}. A visible part is cut off or wide margins stay.`,
    size: "Photo size",
    otherSize: "Another size",
    finish: "Finish",
    glossy: "Glossy",
    matte: "Matte",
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
    tooManyLines: (max, over) =>
      `Documents and files without a price take one position each, up to ${max} per order. Photos of the same size and kind count as one. Remove ${enCount(over, "file", "files")} and send them as a second order.`,
    uploading: {
      progress: (done, total, photos) => `Uploading ${photos ? "photos" : "files"}: ${done} of ${total}`,
      ready: (total, photos) => (photos ? `All photos are uploaded: ${total}` : `All files are uploaded: ${total}`),
      offline: "No internet. We will go on by ourselves once the connection is back.",
      limit: "Too many uploads right now. We will wait and go on by ourselves, please keep the page open.",
      notLoaded: (n, total) => `Not uploaded: ${enCount(n, "file", "files")} of ${total}`,
      notLoadedHint: "We already have the others. Check your internet and press “Try again”.",
      more: (n) => `and ${n} more`,
      retry: "Try again",
    },
  },
};
