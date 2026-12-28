import type { StudioLocalized } from "./i18n";
import type { StudioTextFx } from "./document";
import type { StudioTemplate, TplLayer, TplPhoto, TplShape, TplText } from "./templates";
import { BUDDY_COLORS, PATIENCE_BANDS } from "./art/mugArt";
import { BUDDIES_BOTTOM, BUDDIES_TOP } from "./textFx";

/**
 * Drawn mug templates (owner, 2026-12-28), white mugs only: a full-wrap drawing (`art/mugArt.ts`) with editable words.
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

export const MUG_ART_TEMPLATES: readonly StudioTemplate[] = [
  mug("retro", "birthday", L("Retro cu nume", "Ретро с именем", "Retro name"), "#fdf3dc", [
    ground("retro-wrap"),
    ...both((x) => [
      text(x, 532, 245, 740, "Shrikhand", "#e4572e", name("Andrei", "Андрей", "Andrew"), { bind: "name", stroke: { color: "#fdf3dc", mm: 0.35 }, fx: extrude("#264653", 14) }),
      text(x, 646, 42, 600, "Rubik", "#264653", L("EDIȚIE LIMITATĂ · 1988", "ОСОБЫЙ ВЫПУСК · 1988", "LIMITED EDITION · 1988"), { bold: true, ls: 0.08, ph: true }),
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
      text(x, 772, 485, 560, "Bebas Neue", "#ffd400", L("10", "10", "10"), { ph: true, stroke: { color: "#ffffff", mm: 0.6 }, fx: extrude("#063d20", 18) }),
    ]),
  ]),
  mug("funda", "birthday", L("Fundiță și nume", "Бантик и имя", "Bow & name"), "#fff6f4", [
    ground("bows-wrap"),
    figure("bow", FRONT, 482, 345, 301),
    ...both((x) => [
      figure("bow", x, 292, 306, 267),
      text(x, 575, 215, 590, "Pinyon Script", "#b3122e", name("Sofia", "София", "Sophia"), { bind: "name" }),
      text(x, 700, 38, 480, "DM Serif Display", "#b3122e", L("fată cu gust", "девушка со вкусом", "a girl with taste"), { italic: true, ls: 0.06 }),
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
      text(x, 577, 84, 560, "Shrikhand", "#ffd1dc", L("ca pe cafea", "чем кофе", "than coffee")),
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
];
