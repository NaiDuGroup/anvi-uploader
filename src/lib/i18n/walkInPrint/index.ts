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
  addFiles: string;
  /** The bin button of a file. */
  remove: (name: string) => string;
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
  /** Under a typed size: each side from `min`, at most `width` × `length`, cm. */
  sizeHint: (min: number, width: number, length: number) => string;
  /** Instead of a size that is not typed yet, in the line of a file. */
  noSize: string;
  sizeMissing: (photo: boolean) => string;
  /** As on anvi.md (`printLowRes`): the order is still taken. */
  lowRes: (size: string, dpi: number) => string;
  lowResCount: (n: number) => string;
  /** A PDF that asks for a password. */
  locked: string;
  lockedFiles: (names: string) => string;
  broken: string;
  /** The file ends too early; the picture may be whole all the same. */
  maybeCut: string;
  brokenFiles: (n: number, names: string) => string;
  /** A document (a TIFF scan) without a picture of it. */
  docNotShown: string;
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
  /** «по 2 копии»: of each of `files`. */
  copies: (n: number, files: number) => string;
  /** Before sending: how the files are printed. Documents go as they are, photos are made to their paper; `crop`: some have a crop to look at. */
  check: (has: { photos: boolean; docs: boolean; crop: boolean }) => string;
  kept: string;
  send: string;
  addLink: string;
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
    /** Some of the files are stored. */
    othersStored: string;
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
    addFiles: "Выберите файлы",
    remove: (name) => `Убрать файл ${name}`,
    arePhotos: (n) => `${n} ${ruForm(n, "картинка напечатается", "картинки напечатаются", "картинок напечатаются")} на обычной бумаге. Если это фото, выберите фотобумагу.`,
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
    sizeHint: (min, width, length) => `Укажите ширину и высоту: от ${min} см, не больше ${width} × ${length} см.`,
    noSize: "размер не указан",
    sizeMissing: (photo) => `Укажите размер ${photo ? "фото" : "документа"} в сантиметрах.`,
    lowRes: (size, dpi) => `Низкое разрешение для ${size}: ${dpi} dpi. Фото может выйти нечётким, выберите размер поменьше.`,
    lowResCount: (n) => `Низкое разрешение: ${ruFiles(n)}. Фото могут выйти нечёткими. Отправить можно, но размер поменьше будет лучше.`,
    locked: "Файл закрыт паролем",
    lockedFiles: (names) => `Не можем открыть, нужен пароль: ${names}. Пришлите файл без пароля или напишите пароль в заметках на следующем шаге.`,
    broken: "Файл пустой или повреждён",
    maybeCut: "Файл мог скачаться не полностью. Проверьте, вся ли картинка видна.",
    brokenFiles: (n, names) => (n === 1 ? `Не открывается: ${names}. Файл пустой или повреждён. Уберите его или выберите другой.` : `Не открываются: ${names}. Файлы пустые или повреждены. Уберите их или выберите другие.`),
    docNotShown: "Браузер не показывает этот файл. Напечатаем как есть.",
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
    copies: (n, files) => `${files > 1 ? "по " : ""}${n} ${files > 1 ? ruForm(n, "копии", "копии", "копий") : ruForm(n, "копия", "копии", "копий")}`,
    check: ({ photos, docs, crop }) =>
      [
        "Проверьте, что загрузили нужные файлы.",
        docs && "Документы печатаем как есть.",
        photos && "Фото подгоняем под размер бумаги: если пропорции разные, лишнее обрежется или останутся белые поля.",
        crop && "Посмотреть и изменить можно на первом шаге, кнопка «Кадрировать фото».",
      ]
        .filter(Boolean)
        .join(" "),
    kept: "Файлы хранятся 6 месяцев после загрузки, затем удаляются автоматически. Телефон и данные заказа остаются в истории заказов: для связи с вами, повторных заказов и учёта.",
    send: "Отправить заказ",
    addLink: "Добавить",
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
      othersStored: "Остальные уже у нас.",
      notLoadedHint: "Проверьте интернет и нажмите «Повторить».",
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
    addFiles: "Alegeți fișierele",
    remove: (name) => `Scoateți fișierul ${name}`,
    arePhotos: (n) => `${roCount(n, "imagine se va imprima", "imagini se vor imprima")} pe hârtie obișnuită. Dacă sunt fotografii, alegeți hârtia foto.`,
    printAsPhotos: "Imprimați pe hârtie foto",
    notPictures: (n) => `Nu sunt imagini: ${roCount(n, "fișier", "fișiere")}. Le găsiți la „Printare documente”.`,
    alsoPhotos: (n) => `În aceeași comandă, fotografii: ${roCount(n, "fișier", "fișiere")}`,
    alsoDocs: (n) => `În aceeași comandă, documente: ${roCount(n, "fișier", "fișiere")}`,
    show: "Vedeți",
    crop: "Încadrați fotografiile",
    cropHint: "Opțional. Dacă proporțiile nu se potrivesc, tăiem surplusul din margini, iar fotografiile pătrate le imprimăm întregi, cu margini albe.",
    cropLook: (n) => `Merită verificat: ${roCount(n, "fișier", "fișiere")}. Se taie o parte vizibilă sau rămân margini late.`,
    size: "Dimensiunea foto",
    otherSize: "Altă dimensiune",
    sizeHint: (min, width, length) => `Indicați lățimea și înălțimea: de la ${min} cm, cel mult ${width} × ${length} cm.`,
    noSize: "fără dimensiune",
    sizeMissing: (photo) => `Indicați dimensiunea ${photo ? "fotografiei" : "documentului"} în centimetri.`,
    lowRes: (size, dpi) => `Rezoluție mică pentru ${size}: ${dpi} dpi. Poate ieși neclară, alegeți o dimensiune mai mică.`,
    lowResCount: (n) => `Rezoluție mică: ${roCount(n, "fișier", "fișiere")}. Fotografiile pot ieși neclare. Le puteți trimite, dar o dimensiune mai mică ar fi mai bună.`,
    locked: "Fișier protejat cu parolă",
    lockedFiles: (names) => `Nu putem deschide, este nevoie de parolă: ${names}. Trimiteți fișierul fără parolă sau scrieți parola în note, la pasul următor.`,
    broken: "Fișier gol sau deteriorat",
    maybeCut: "Poate că fișierul nu s-a descărcat complet. Verificați dacă se vede toată imaginea.",
    brokenFiles: (n, names) => (n === 1 ? `Nu se deschide: ${names}. Fișierul este gol sau deteriorat. Scoateți-l sau alegeți altul.` : `Nu se deschid: ${names}. Fișierele sunt goale sau deteriorate. Scoateți-le sau alegeți altele.`),
    docNotShown: "Browserul nu poate arăta acest fișier. Îl imprimăm așa cum este.",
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
    copies: (n, files) => (files > 1 ? (n === 1 ? "câte o copie" : `câte ${roCount(n, "copie", "copii")}`) : roCount(n, "copie", "copii")),
    check: ({ photos, docs, crop }) =>
      [
        "Verificați că ați încărcat fișierele potrivite.",
        docs && "Documentele le imprimăm așa cum sunt.",
        photos && "Fotografiile le potrivim la dimensiunea hârtiei: dacă proporțiile diferă, surplusul se taie sau rămân margini albe.",
        crop && "Puteți vedea și schimba la primul pas, butonul „Încadrați fotografiile”.",
      ]
        .filter(Boolean)
        .join(" "),
    kept: "Fișierele se păstrează 6 luni de la încărcare, apoi se șterg automat. Telefonul și datele comenzii rămân în istoricul comenzilor: pentru a vă contacta, pentru comenzi repetate și pentru evidența contabilă.",
    send: "Trimiteți comanda",
    addLink: "Adăugați",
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
      othersStored: "Celelalte sunt deja la noi.",
      notLoadedHint: "Verificați internetul și apăsați „Repetați”.",
      more: (n) => `și încă ${n}`,
      retry: "Repetați",
    },
  },
  en: {
    photoTile: "Photo printing",
    docTile: "Document printing",
    photo: "Photo",
    doc: "Document",
    addPhotos: "Choose photos",
    addFiles: "Choose files",
    remove: (name) => `Remove the file ${name}`,
    arePhotos: (n) => `${enCount(n, "picture", "pictures")} will be printed on plain paper. For photos, choose photo paper.`,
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
    sizeHint: (min, width, length) => `Enter the width and height: from ${min} cm, up to ${width} × ${length} cm.`,
    noSize: "no size yet",
    sizeMissing: (photo) => `Enter the size of the ${photo ? "photo" : "document"} in centimetres.`,
    lowRes: (size, dpi) => `Low resolution for ${size}: ${dpi} dpi. It may look blurry, choose a smaller size.`,
    lowResCount: (n) => `Low resolution: ${enCount(n, "file", "files")}. The photos may look blurry. You can send them, but a smaller size would be better.`,
    locked: "The file has a password",
    lockedFiles: (names) => `We cannot open this, it asks for a password: ${names}. Send the file without the password, or write the password in the notes on the next step.`,
    broken: "The file is empty or damaged",
    maybeCut: "The file may not have downloaded completely. Check that the whole picture is there.",
    brokenFiles: (n, names) => `Cannot be opened: ${names}. ${n === 1 ? "The file is empty or damaged. Remove it or choose another one." : "The files are empty or damaged. Remove them or choose others."}`,
    docNotShown: "Your browser cannot show this file. We print it as it is.",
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
    copies: (n, files) => `${enCount(n, "copy", "copies")}${files > 1 ? " each" : ""}`,
    check: ({ photos, docs, crop }) =>
      [
        "Please check that you uploaded the right files.",
        docs && "Documents are printed exactly as they are.",
        photos && "Photos are fitted to the paper: if the proportions differ, the excess is cut off or white margins stay.",
        crop && "You can see and change it on the first step, button “Crop the photos”.",
      ]
        .filter(Boolean)
        .join(" "),
    kept: "Files are kept for 6 months after upload and then deleted automatically. Your phone number and order details stay in our order history: to contact you, for repeat orders and for accounting.",
    send: "Submit order",
    addLink: "Add",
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
      othersStored: "We already have the others.",
      notLoadedHint: "Check your internet and press “Try again”.",
      more: (n) => `and ${n} more`,
      retry: "Try again",
    },
  },
};
