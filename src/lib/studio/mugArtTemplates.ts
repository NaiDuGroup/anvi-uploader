import type { StudioLocalized } from "./i18n";
import type { StudioTextFx } from "./document";
import type { StudioTemplate, TplLayer, TplPhoto, TplShape, TplText } from "./templates";
import { BUDDY_COLORS, PATIENCE_BANDS } from "./art/mugArt";
import { BUDDIES_BOTTOM, BUDDIES_TOP } from "./textFx";

/**
 * Drawn mug templates (owner, 2026-12-28), white mugs only: a full-wrap drawing (`art/`) with editable words.
 * The same words stand on both sides, tied by `twin`: write on one, the other follows. Places are given in the units
 * of the drawing (2100 × 960 = 21 × 9.6 cm), a text by its baseline, and turned into shares here.
 */

const W = 2100;
const H = 960;
const SIDES = [560, 1540] as const;
const FRONT = 1050;
/** Baseline to the middle of the line box, share of the font size (`TEXT_ASCENT`, `TEXT_DESCENT`). */
const TO_MIDDLE = 0.28;

const L = (ro: string, ru: string, en: string): StudioLocalized => ({ ro, ru, en });

type Opts = Partial<Omit<TplText, "k" | "cx" | "cy" | "w" | "size" | "font" | "color" | "text">> & {
  /** Middle of the text instead of its baseline. */
  mid?: boolean;
};

/** One line (or lines, `y` = the mean baseline): x, y, font size, widest box — units of the drawing. */
function text(x: number, y: number, size: number, room: number, font: TplText["font"], color: string, words: StudioLocalized, { mid, ...o }: Opts = {}): TplText {
  return { k: "text", cx: x / W, cy: (mid ? y : y - TO_MIDDLE * size) / H, w: room / W, fit: room / W, size: size / H, font, color, text: words, bold: false, lh: 1.08, ...o };
}

/** The same layers on both sides; texts and photos tied. */
function both(make: (x: number) => TplLayer[]): TplLayer[] {
  const [left, right] = SIDES.map(make) as [TplLayer[], TplLayer[]];
  const tied = (list: TplLayer[]): TplLayer[] => list.map((l, i) => (l.k === "text" || l.k === "photo" ? { ...l, twin: `side${i}` } : l));
  return [...tied(left), ...tied(right)];
}

const ground = (art: string): TplShape => ({ k: "shape", shape: "art", art, box: [0, 0, 1, 1], fill: null, locked: true });
const figure = (art: string, x: number, y: number, w: number, h: number): TplShape => ({ k: "shape", shape: "art", art, box: [(x - w / 2) / W, (y - h / 2) / H, w / W, h / H], keep: true, fill: null });
const photo = (x: number, y: number, w: number, h: number, mask: TplPhoto["mask"], sampleArt: string): TplPhoto => ({ k: "photo", box: [(x - w / 2) / W, (y - h / 2) / H, w / W, h / H], keep: true, mask, sampleArt });
const extrude = (color: string, units: number): StudioTextFx => ({ k: "extrude", color, mm: units / 10 });

const name = (ro: string, ru: string, en: string): StudioLocalized => L(ro, ru, en);
const mug = (id: string, occasion: StudioTemplate["occasion"], title: StudioLocalized, background: string, layers: TplLayer[]): StudioTemplate => ({ id: `mug-${id}`, occasion, name: title, background, whiteOnly: true, layouts: { landscape: layers } });

const DRAWN: readonly StudioTemplate[] = [
  mug("retro", "birthday", L("Retro cu nume", "Ретро с именем", "Retro name"), "#fdf3dc", [
    ground("retro-wrap"),
    ...both((x) => [
      text(x, 532, 245, 740, "Shrikhand", "#e4572e", name("Andrei", "Андрей", "Andrew"), { bind: "name", stroke: { color: "#fdf3dc", mm: 0.35 }, fx: extrude("#264653", 14) }),
      text(x, 646, 42, 535, "Rubik", "#264653", L("EDIȚIE LIMITATĂ · 1988", "ОСОБЫЙ ВЫПУСК · 1988", "LIMITED EDITION · 1988"), { bold: true, ls: 0.08, ph: true }),
    ]),
  ]),
  mug("tati", "family", L("Clubul taților obosiți", "Клуб уставших пап", "Tired dads club"), "#14402f", [
    ground("club-wrap"),
    ...both((x) => [
      figure("club-cup", x + 8, 172, 98, 122),
      text(x, 343, 116, 640, "Graduate", "#f7ecd3", L("CLUBUL", "КЛУБ", "TIRED"), { mid: true, arc: 62, h: 0.2, ls: 0.05, caps: true, stroke: { color: "#f7ecd3", mm: 0.12 } }),
      text(x, 549, 126, 690, "Graduate", "#f4b83f", L("TAȚILOR", "УСТАВШИХ", "DADS"), { ls: 0.03, caps: true, stroke: { color: "#f4b83f", mm: 0.18 } }),
      text(x, 677, 110, 690, "Graduate", "#f7ecd3", L("OBOSIȚI", "ПАП", "CLUB"), { ls: 0.05, caps: true, stroke: { color: "#f7ecd3", mm: 0.12 } }),
      text(x, 776, 48, 600, "Rubik", "#f7ecd3", name("Andrei", "Андрей", "Andrew"), { bind: "name", bold: true }),
      text(x, 829, 34, 600, "Rubik", "#f4b83f", L("membru din 2021", "в клубе с 2021 года", "member since 2021"), { ph: true }),
    ]),
  ]),
  mug("bunica", "family", L("Bunică, definiție", "Бабушка, определение", "Grandma, defined"), "#fffdf8", [
    figure("grandma-pie", 1540, 470, 740, 647.5),
    text(625, 290, 170, 780, "DM Serif Display", "#1d1d1f", L("bunică", "бабушка", "grandma"), { align: "left" }),
    text(625, 380, 46, 780, "DM Serif Display", "#c0392b", L("[bu·ni·că] substantiv, f.", "[ба·буш·ка] сущ., ж. р.", "[grand·ma] noun"), { align: "left", italic: true }),
    text(
      625,
      596,
      47,
      780,
      "Playfair Display",
      "#1d1d1f",
      L(
        "1. Persoană care zice „mai ia puțin”\ndupă ce te-ai săturat.\n2. Singura care știe unde sunt toate.\n3. Vezi și: plăcinte, iubire,\nbani puși pe ascuns în buzunar.",
        "1. Говорит «съешь ещё немножко»,\nкогда ты уже наелся.\n2. Одна знает, где что лежит.\n3. См. также: пирожки, любовь,\nденежка тайком в карман.",
        "1. Says “just a little more”\nwhen you are already full.\n2. The only one who knows where it is.\n3. See also: pies, love,\nmoney slipped into your pocket.",
      ),
      { align: "left", lh: 1.4, mid: true, fx: { k: "list", color: "#c0392b" } },
    ),
  ]),
  mug("fotbal", "birthday", L("Fotbal cu nume și număr", "Футбол: имя и номер", "Football name & number"), "#0d7a3f", [
    ground("pitch-wrap"),
    ...both((x) => [
      text(x, 318, 180, 560, "Bebas Neue", "#ffffff", name("ROBERT", "АРТЁМ", "ROBERT"), { bind: "name", ls: 0.04, caps: true }),
      text(x, 772, 485, 560, "Bebas Neue", "#ffd400", L("10", "10", "10"), { ph: true, needed: true, stroke: { color: "#ffffff", mm: 0.6 }, fx: extrude("#063d20", 18) }),
    ]),
  ]),
  mug("funda", "birthday", L("Fundiță și nume", "Бантик и имя", "Bow & name"), "#fff6f4", [
    ground("bows-wrap"),
    figure("bow", FRONT, 482, 345, 301),
    ...both((x) => [
      figure("bow", x, 292, 306, 267),
      text(x, 575, 215, 590, "Pinyon Script", "#b3122e", name("Sofia", "София", "Sophia"), { bind: "name" }),
      text(x, 700, 38, 375, "DM Serif Display", "#b3122e", L("fată cu gust", "девушка со вкусом", "a girl with taste"), { italic: true, ls: 0.06 }),
    ]),
  ]),
  mug("pisici", "fun", L("Nu locuiesc singură", "Я живу не одна", "I don't live alone"), "#cdb7f6", [
    ground("cats-wrap"),
    ...both((x) => [
      { k: "shape", shape: "rounded", box: [(x - 340) / W, 282 / H, 680 / W, 396 / H], fill: "#1f1a2e" },
      text(x, 414, 104, 610, "Rubik Black", "#ffffff", L("NU LOCUIESC", "Я ЖИВУ", "I DON'T LIVE")),
      text(x, 535, 104, 610, "Rubik Black", "#ffe066", L("SINGURĂ.", "НЕ ОДНА.", "ALONE.")),
      text(x, 622, 46, 610, "Rubik", "#cdb7f6", L("Locuiesc la pisica mea.", "Я живу у своей кошки.", "I live at my cat's place.")),
    ]),
  ]),
  mug("cusatura", "family", L("Cusătură cu nume", "Вышиванка с именем", "Cross-stitch name"), "#faf5ea", [
    ground("stitch-wrap"),
    // Twenty-five crosses in the font size, as wide as those of the pattern.
    ...both((x) => [text(x, 608, 375, 700, "Bebas Neue", "#b5121b", name("ELENA", "ЕЛЕНА", "HELEN"), { bind: "name", caps: true, fx: { k: "stitch" } })]),
  ]),
  mug("rabdare", "fun", L("Scara răbdării", "Шкала терпения", "Patience scale"), "#ffd23f", [
    ground("patience-wrap"),
    ...both((x) =>
      [
        L("Nici nu încerca", "Даже не пробуй", "Don't even try"),
        L("Încă nu.", "Ещё нет.", "Not yet."),
        L("Poți să saluți", "Можно «привет»", "You may say hi"),
        L("Hai, spune", "Ну, говори", "OK, go ahead"),
        L("Vă iubesc!", "Люблю вас всех!", "Love you all!"),
      ].map((words, i) => text(x, (i + 0.5) * (H / 5) + (i === 0 ? 10 : i === 4 ? -10 : 0), 84, 740, "Unbounded", PATIENCE_BANDS[i]![1], words, { mid: true, bold: true, ls: -0.03 })),
    ),
  ]),
  mug("flori", "birthday", L("Flori și nume", "Цветы и имя", "Flowers & name"), "#f7e3d4", [
    ground("flowers-wrap"),
    ...both((x) => [
      text(x, 582, 240, 620, "DM Serif Display", "#1b1b3a", name("Elena", "Елена", "Helen"), { bind: "name", italic: true }),
      text(x, 676, 42, 560, "Rubik", "#1b1b3a", L("înflorește oriunde", "цветёт везде", "blooms anywhere"), { ls: 0.07 }),
    ]),
  ]),
  mug("revista", "fun", L("Vedetă pe copertă", "Звезда с обложки", "Cover star"), "#ffd9dd", [
    ground("magazine-wrap"),
    ...both((x) => [
      photo(x, 480, 600, 848, "rect", "magazine-cat"),
      { ...figure("magazine-shade", x, 480, 600, 848), locked: true },
      text(x, 97, 27, 550, "Rubik", "#ffffff", L("NR. 1 · EDIȚIE DE COLECȚIE", "№ 1 · ОСОБЫЙ ВЫПУСК", "NO. 1 · COLLECTOR'S EDITION"), { bold: true, ls: 0.08 }),
      text(x, 296, 225, 550, "Bodoni Moda", "#ffffff", name("PUFI", "ПУШОК", "FLUFFY"), { bind: "name", caps: true }),
      text(x - 95, 762, 50, 340, "Rubik Black", "#ffffff", L("ȘEFUL\nCASEI", "ГЛАВА\nСЕМЬИ", "HOUSE\nBOSS"), { align: "left", lh: 1.22, stroke: { color: "#111111", mm: 0.45 } }),
      text(x + 92, 868, 30, 390, "Rubik", "#ffffff", L("„Dorm 18 ore.\nȘi sunt obosit.”", "«Сплю 18 часов.\nИ всё равно устал.»", "“I sleep 18 hours.\nStill tired.”"), { align: "right", bold: true, lh: 1.18, stroke: { color: "#111111", mm: 0.35 } }),
    ]),
    text(FRONT, 560, 40, 330, "Rubik", "#c2184a", L("vedeta lunii", "звезда месяца", "star of the month"), { bold: true }),
  ]),
  mug("melodie", "love", L("Melodia noastră", "Наша песня", "Our song"), "#5a2580", [
    ground("song-wrap"),
    ...both((x) => [
      photo(x, 305, 430, 430, "rounded", "song-sunset"),
      text(x, 603, 66, 500, "Rubik Black", "#ffffff", name("Ana & Ion", "Аня и Ваня", "Anna & John"), { bind: "name" }),
      text(x, 667, 38, 600, "Rubik", "#ffd3e0", L("Melodia noastră · 14.02.2021", "Наша песня · 14.02.2021", "Our song · 14.02.2021"), { ph: true }),
    ]),
  ]),
  mug("litere", "birthday", L("Litere cu ochi", "Буквы с глазами", "Letters with eyes"), "#e6f6ff", [
    ground("confetti-wrap"),
    ...both((x) => [text(x, 480, 420, 800, "Titan One", BUDDY_COLORS[3], name("MATEI", "МАТВЕЙ", "OLIVER"), { mid: true, bind: "name", caps: true, h: ((BUDDIES_TOP + BUDDIES_BOTTOM) * 420) / H, fx: { k: "buddies", colors: [...BUDDY_COLORS], ink: "#22223b" } })]),
  ]),
  mug("iubire", "love", L("Mai mult ca pe cafea", "Больше, чем кофе", "More than coffee"), "#fff0f0", [
    ground("love-wrap"),
    ...both((x) => [
      text(x, 440, 84, 610, "Shrikhand", "#fff0f0", L("Te iubesc\nmai mult", "Люблю тебя\nбольше,", "I love you\nmore")),
      text(x, 577, 84, 540, "Shrikhand", "#ffd1dc", L("ca pe cafea", "чем кофе", "than coffee")),
      text(x, 652, 50, 300, "Caveat", "#ffffff", L("(aproape)", "(почти)", "(almost)"), { bold: true }),
    ]),
  ]),
  mug("maine", "fun", L("Mâine cuceresc lumea", "Завтра покорю мир", "Tomorrow, the world"), "#efe6d8", [
    ground("speckle-wrap"),
    ...both((x) => [
      text(x, 478, 116, 720, "Caveat", "#2b2118", L("Azi beau cafea,\nmâine cuceresc\nlumea.", "Сегодня пью кофе,\nзавтра покорю\nмир.", "Coffee today,\nthe world\ntomorrow."), { bold: true, lh: 0.97 }),
      { k: "shape", shape: "heart", sq: [x / W, 716 / H, 0.066], fill: "#d1322e", rot: 10 },
    ]),
  ]),
  mug("capsuni", "birthday", L("Căpșuni și nume", "Клубника и имя", "Strawberries & name"), "#fbf1df", [
    ground("berries-wrap"),
    ...both((x) => [
      text(x, 556, 225, 590, "Shrikhand", "#a31621", name("Sofia", "София", "Sophia"), { bind: "name" }),
      text(x, 668, 64, 590, "Caveat", "#3f7d3a", L("dulce, dar cu caracter", "сладко, но с характером", "sweet, with a bit of character"), { bold: true }),
    ]),
  ]),
  mug("floare", "birthday", L("Floarea lunii", "Цветок месяца", "Birth month flower"), "#54405f", [
    ground("chalk-wrap"),
    ...both((x) => [
      text(x + 95, 480, 205, 420, "Great Vibes", "#f3e4cf", name("Elena", "Елена", "Helen"), { bind: "name" }),
      text(x + 95, 570, 38, 420, "Forum", "#f3e4cf", L("ÎNFLOREȘTE ÎN MAI", "ЦВЕТЁТ В МАЕ", "BLOOMS IN MAY"), { ph: true, ls: 0.13 }),
    ]),
  ]),
  mug("fata", "fun", L("Înainte și după cafea", "До и после кофе", "Before & after coffee"), "#7f9bb8", [
    ground("faces-wrap"),
    text(560, 832, 82, 740, "Titan One", "#ffffff", L("înainte de cafea", "до кофе", "before coffee")),
    text(1540, 848, 82, 740, "Titan One", "#1d1d2b", L("după cafea", "после кофе", "after coffee")),
  ]),
  mug("mama", "family", L("Pentru mama", "Для мамы", "For mum"), "#7cc6d9", [
    ground("daisies-wrap"),
    ...both((x) => [
      text(x, 520, 194, 720, "Shrikhand", "#fff6e3", L("mama", "мама", "mum"), { fx: extrude("#c8372d", 22) }),
      text(x, 640, 47, 600, "Rubik", "#12394a", L("oficial, cea mai bună", "официально лучшая", "officially the best"), { bold: true }),
      text(x, 712, 60, 600, "Caveat", "#12394a", L("cu drag, Sofia și Luca", "с любовью, Соня и Лука", "love, Sophia & Luke"), { bold: true, ph: true }),
    ]),
  ]),
  mug("teckel", "fun", L("Teckel lung cu nume", "Длинная такса с именем", "Long dachshund & name"), "#ffdf9e", [
    ground("dachshund-wrap"),
    // The name over the back and over the head, each clear of the dog and the butterfly.
    { ...text(560, 322, 225, 570, "Titan One", "#e4572e", name("Bruno", "Бруно", "Bruno"), { bind: "name" }), twin: "name" },
    text(560, 438, 62, 600, "Caveat", "#2b160c", L("câine lung, iubire mare", "длинная такса, большая любовь", "long dog, big love"), { bold: true }),
    { ...text(1365, 250, 225, 570, "Titan One", "#e4572e", name("Bruno", "Бруно", "Bruno"), { bind: "name" }), twin: "name" },
  ]),
  mug("lamai", "birthday", L("Lămâi și azulejo", "Лимоны и плитка", "Lemons & tiles"), "#fffaf0", [
    ground("lemons-wrap"),
    ...both((x) => [
      text(x, 545, 250, 590, "DM Serif Display", "#1d4ed8", name("Elena", "Елена", "Helen"), { bind: "name", italic: true }),
      text(x, 655, 58, 590, "Caveat", "#2f7d4f", L("puțin acru, mult soare", "чуть кислинки, море солнца", "a little sour, a lot of sunshine"), { bold: true }),
    ]),
  ]),
  mug("tarot", "fun", L("Carte de tarot", "Карта таро", "Tarot card"), "#171a3d", [
    ground("tarot-wrap"),
    ...both((x) => [
      text(x, 146, 56, 300, "Forum", "#171a3d", L("XXI", "XXI", "XXI"), { extra: true }),
      text(x, 772, 100, 430, "Forum", "#171a3d", name("ELENA", "ЕЛЕНА", "HELEN"), { bind: "name", caps: true }),
      text(x, 838, 40, 430, "Forum", "#a1561c", L("destin: încă o cafea", "судьба: ещё один кофе", "destiny: one more coffee"), { ls: 0.06 }),
    ]),
  ]),
  mug("ziar", "birthday", L("Știre de prima pagină", "Новость с первой полосы", "Front-page news"), "#c8372d", [
    ground("news-wrap"),
    ...both((x) => [
      photo(x, 581, 540, 282, "rect", "news-cake"),
      text(x, 122, 74, 590, "Playfair Display", "#1f1c18", L("Gazeta Familiei", "Семейная газета", "The Family Times"), { bold: true, extra: true }),
      text(x, 181, 34, 580, "Rubik", "#1f1c18", L("14 mai 2027 · preț: un pupic", "14 мая 2027 · цена: поцелуй", "14 May 2027 · price: one kiss"), { ph: true }),
      // The name is a line of its own and the news the next one: a sentence whatever the name is, and no half of it is printed.
      text(x, 284, 104, 590, "Playfair Display", "#1f1c18", name("Andrei", "Андрей", "Andrew"), { bind: "name", bold: true, needed: true }),
      text(x, 366, 64, 590, "Playfair Display", "#1f1c18", L("împlinește 30 de ani!", "празднует 30 лет!", "turns 30!"), { bold: true, ph: true, needed: true }),
      text(x, 420, 38, 590, "DM Serif Display", "#1f1c18", L("Martorii confirmă: arată tot de 20", "Свидетели: выглядит на 20", "Witnesses agree: still looks 20"), { italic: true }),
    ]),
  ]),
  mug("bon", "fun", L("Bon de prietenie", "Чек дружбы", "Friendship receipt"), "#ff7a59", [
    ground("receipt-wrap"),
    ...both((x) => [
      text(x, 117, 70, 500, "Bebas Neue", "#26262b", L("BON DE PRIETENIE", "ЧЕК ДРУЖБЫ", "FRIENDSHIP RECEIPT"), { ls: 0.05 }),
      text(x, 164, 34, 500, "Fira Sans Condensed", "#26262b", L("client fidel:", "постоянный клиент:", "loyal customer:"), { extra: true }),
      text(x, 219, 58, 500, "Fira Sans Condensed", "#26262b", name("Ana", "Аня", "Anna"), { bind: "name", bold: true }),
      text(
        x,
        354,
        40,
        500,
        "Fira Sans Condensed",
        "#26262b",
        L(
          "365 × râs cu lacrimi = 0 lei\n48 × cafele împreună = 0 lei\n12 × „hai, ultima” = 0 lei\n1 × umăr de plâns = 0 lei",
          "365 × смех до слёз = 0 лей\n48 × кофе вместе = 0 лей\n12 × «ну, последний» = 0 лей\n1 × жилетка для слёз = 0 лей",
          "365 × laughing till we cry = 0 lei\n48 × coffee together = 0 lei\n12 × “just one more” = 0 lei\n1 × shoulder to cry on = 0 lei",
        ),
        { lh: 1.32, mid: true, fx: { k: "columns" } },
      ),
      text(x, 541, 66, 500, "Fira Sans Condensed", "#26262b", L("TOTAL = neprețuit", "ИТОГО = бесценно", "TOTAL = priceless"), { bold: true, fx: { k: "columns" } }),
      text(x, 628, 34, 500, "Fira Sans Condensed", "#26262b", L("Garanție: pe viață.\nRetur: imposibil.", "Гарантия: на всю жизнь.\nВозврат: невозможен.", "Warranty: for life.\nReturns: impossible."), { lh: 1.15, extra: true }),
      text(x, 872, 42, 500, "Caveat", "#c8372d", L("mulțumim că exiști!", "спасибо, что ты есть!", "thank you for being you!"), { bold: true }),
    ]),
  ]),
  mug("angajat", "fun", L("Angajatul lunii", "Сотрудник месяца", "Employee of the month"), "#1b3fa8", [
    ground("rosette-wrap"),
    ...both((x) => [
      text(x, 300, 58, 450, "Bebas Neue", "#1b3fa8", L("ANGAJATUL LUNII", "СОТРУДНИК МЕСЯЦА", "EMPLOYEE OF THE MONTH"), { ls: 0.08 }),
      text(x, 474, 170, 500, "Lobster", "#c8372d", name("Mihai", "Михаил", "Michael"), { bind: "name" }),
      text(x, 580, 46, 460, "Rubik", "#1b3fa8", L("la pauza de cafea", "по кофе-паузам", "at coffee breaks"), { bold: true }),
    ]),
  ]),
];

/** The gallery: the first screen shows how different they are, then mixed on. */
const ORDER = [
  ...["cusatura", "retro", "capsuni", "pisici", "teckel", "fotbal", "lamai", "revista"],
  ...["mama", "ziar", "litere", "fata", "floare", "tati", "bon", "iubire"],
  ...["angajat", "bunica", "tarot", "melodie", "flori", "funda", "rabdare", "maine"],
].map((id) => `mug-${id}`);

export const MUG_ART_TEMPLATES: readonly StudioTemplate[] = [...DRAWN].sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
