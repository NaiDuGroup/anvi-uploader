/**
 * «Открытки и карточки» · «Пакет файлов»: what the names of an archive say —
 * finished size, paper weight, copies of every design, sets (folders) and which
 * file is whose back. Prod #11956: archive «5,5x8cm, 300g mat, 4 seturi de
 * fiecare mapa, pe ambele parti.7z», folders «… 4 seturi 001» with `1.jpg`…
 * `8.jpg` + `0 BACK la toate.jpg`.
 *
 * Every answer is a proposal: what was not written plainly is marked as a guess
 * and the wizard shows it to be checked. Pure (names only, no file contents).
 */
import { normalizeHintText, parseGsm } from "@/lib/orderTypeHint/orderTypeHint";
import { fileNameNaturalCompare, stickerCopiesFromPath, stickerNaturalCompare } from "@/lib/stickerSheet/stickerSheetFiles";
import { artworkFitsTrim } from "@/lib/sheetProduct/sheetArtworkPlacement";
import { POSTCARD_BLEED_CM, POSTCARD_FOLDED_PRESET_ID, POSTCARD_PRESETS, type PostcardPresetId } from "./postcard";

/** One picked file: its path inside the archive (or picked folder) and the archive's own name. */
export interface PackNameFile {
  path: string;
  archive?: string | null;
}

export interface PackNamesSize {
  presetId: PostcardPresetId;
  /** As written (width × height), cm. */
  widthCm: number;
  heightCm: number;
}

/** A design of the pack; `front` / `back` are indexes into the input files. Designs with one common front repeat it. */
export interface PackNamesCard {
  front: number;
  back: number | null;
  copies: number;
  /** Copies were not written plainly for every design: to be checked. */
  copiesGuessed: boolean;
  /** Set name; "" without folders. */
  group: string;
}

/** How the backs were found: marked by name, pairs by suffix, or not at all. */
export type PackBackMode = "named" | "pairs" | "none";

export interface PostcardPackNames {
  size: PackNamesSize | null;
  /** The names state different sizes: a pack has one, so the manager decides. */
  sizesDiffer: boolean;
  gsm: number | null;
  /** In print order: set by set, natural name order inside a set. */
  cards: PackNamesCard[];
  /** Files taken for backs (used or not), in the same order. */
  backs: number[];
  /** Backs among them that are a CD inlay («inlay», «inaly») next to its own front. */
  inlays: number[];
  /** Set of every input file. */
  groups: string[];
  /** Every input file in print order. */
  order: number[];
  backMode: PackBackMode;
  /** The name says «pe ambele parti» / «двусторонние». */
  twoSidedNamed: boolean;
  /** Two sides are named, no back was found and every set has an even count: «Разбить по порядку» can be offered. */
  canSplitByOrder: boolean;
  /** «36 buc in final»: pieces of the whole pack (never per design). */
  totalPieces: number | null;
  /** «cate 1 foaie A4»: sheets of every design — the copies depend on how many fit. */
  sheetsOfEach: number | null;
  /** The size or the weight was not in the names but in the order comment. */
  fromNotes: boolean;
}

/** What is asked only when the names are silent: the order comment and the run already typed in the row. */
export interface PackNamesFallback {
  notes?: string | null;
  copies?: number | null;
}

const FOLDER = /[/\\]/;
const GROUP_MAX_CHARS = 120;

function segments(path: string): string[] {
  return path.normalize("NFC").split(FOLDER).filter(Boolean);
}

function withoutExt(name: string): string {
  return name.replace(/\.[a-z0-9]{2,4}$/i, "");
}

/** Hint text of one name: lowercase, no diacritics, separators → spaces. */
function textOf(name: string): string {
  return normalizeHintText(withoutExt(name)).normalize("NFD").replace(/[\u0300-\u0305\u0307-\u036f]/g, "").normalize("NFC");
}

// ── Size ────────────────────────────────────────────────────────────────────

const N = String.raw`(\d{1,3}(?:[.,]\d{1,2})?)`;
const UNIT = String.raw`(cm|mm|см|мм)`;
/** «5,5x8cm», «9.3 x 12.4 см», «100х150», «55mm x 80mm». */
const PAIR = new RegExp(String.raw`(?<![\d.,a-zа-я])${N} ?${UNIT}? ?[x×х*] ?${N} ?${UNIT}?(?![\d])`, "g");
/** «A5», «DL»; not «1 foaie A4» / «на листе A4» (the sheet it is printed on). */
const FORMAT = /(?<!(?:foaie|foi|foaia|coala|coli|лист[а-я]*|sheets?|format de|pe) )(?<![a-zа-я0-9])(a[3-6]|dl)(?![a-zа-я0-9])/g;

function num(s: string): number {
  return Number.parseFloat(s.replace(",", "."));
}

/** A preset of these sides (either way round), else a free size. */
function sizeOf(widthCm: number, heightCm: number): PackNamesSize {
  const same = (a: number, b: number) => Math.abs(a - b) < 0.001;
  const preset = POSTCARD_PRESETS.find(
    (p) =>
      p.id !== POSTCARD_FOLDED_PRESET_ID &&
      ((same(p.trimWidthCm, widthCm) && same(p.trimHeightCm, heightCm)) ||
        (same(p.trimWidthCm, heightCm) && same(p.trimHeightCm, widthCm))),
  );
  return { presetId: preset?.id ?? "custom", widthCm, heightCm };
}

/** `paper`: said as a format («A4»), which may also be plain numbering. */
function namedSizeInText(text: string): { size: PackNamesSize; paper: boolean } | null {
  for (const m of text.matchAll(PAIR)) {
    const a = num(m[1]!);
    const b = num(m[3]!);
    const unit = m[4] ?? m[2] ?? null;
    const mm = unit === "mm" || unit === "мм" || (unit == null && Math.max(a, b) > 50);
    const w = mm ? a / 10 : a;
    const h = mm ? b / 10 : b;
    if (Math.min(w, h) >= 1 && Math.max(w, h) <= 50) return { size: sizeOf(Math.round(w * 100) / 100, Math.round(h * 100) / 100), paper: false };
  }
  const named = [...text.matchAll(FORMAT)][0]?.[1];
  const preset = named ? POSTCARD_PRESETS.find((p) => "name" in p && p.name.toLowerCase() === named) : undefined;
  return preset ? { size: { presetId: preset.id, widthCm: preset.trimWidthCm, heightCm: preset.trimHeightCm }, paper: true } : null;
}

function sizeInText(text: string): PackNamesSize | null {
  return namedSizeInText(text)?.size ?? null;
}

const sizeKey = (s: PackNamesSize): string => [s.widthCm, s.heightCm].sort((a, b) => a - b).join("x");

/**
 * The value every name that states one agrees on, asking the file names first,
 * then the folders, then the archives. A level where only a few names say
 * something («a3.jpg», «a4.jpg» as plain numbering) is passed over.
 */
function agreed<T>(levels: string[][], read: (text: string) => T | null, key: (v: T) => string): { value: T | null; differ: boolean } {
  for (const level of levels) {
    const found = level.map(read).filter((v): v is T => v != null);
    if (found.length === 0 || found.length * 2 < level.length) continue;
    const keys = new Set(found.map(key));
    if (keys.size === 1) return { value: found[0]!, differ: false };
    return { value: null, differ: true };
  }
  return { value: null, differ: false };
}

// ── Several sizes in one archive ────────────────────────────────────────────

/** What is known of a picked file: its proportions (upright px, or a PDF's page) and its real size. */
export interface PackFileShape {
  width: number;
  height: number;
  /** Pixels ÷ dpi, a PDF's page; null = the file does not say. */
  sizeMm: { widthMm: number; heightMm: number } | null;
}

/** The files of one size of an archive that holds several (prod #12045: CD booklets 240x120 and tray cards 151x118). */
export interface PackSizePart {
  size: PackNamesSize;
  /** Indexes into the input files. */
  files: number[];
}

/** The size a file is named with: its own name, else the nearest folder, else the archive. */
function fileNamedSize(f: PackNameFile): { size: PackNamesSize; paper: boolean; own: boolean } | null {
  const [base = "", ...folders] = segments(f.path).reverse();
  const own = namedSizeInText(textOf(base));
  if (own) return { ...own, own: true };
  for (const name of [...folders.map((x) => `${x}.jpg`), ...(f.archive ? [f.archive] : [])]) {
    const found = namedSizeInText(textOf(name));
    if (found) return { ...found, own: false };
  }
  return null;
}

/** «a3.jpg», «a4.jpg» may be numbering: a format in the file's own name counts only when the file really is that big (with or without a bleed). */
function isReallyThatBig(shape: PackFileShape | null, size: PackNamesSize): boolean {
  if (!shape?.sizeMm) return false;
  const { widthMm: w, heightMm: h } = shape.sizeMm;
  const near = (mm: number, cm: number): boolean => mm >= cm * 10 - 3 && mm <= cm * 10 + 12;
  return near(Math.max(w, h), Math.max(size.widthCm, size.heightCm)) && near(Math.min(w, h), Math.min(size.widthCm, size.heightCm));
}

/** Every file is named with a size and there are at least two of them: worth looking into the files. */
export function packNamesSeveralSizes(input: readonly PackNameFile[]): boolean {
  const sizes = input.map(fileNamedSize);
  return sizes.every((s) => s != null) && new Set(sizes.map((s) => sizeKey(s!.size))).size > 1;
}

/**
 * The archive by size, in print order of the files; null = it stays one pack
 * (one size, a file without one, or a name the file itself does not bear out).
 * `shapes[i]` null = nothing is known of the file.
 */
export function splitPackBySize(input: readonly PackNameFile[], shapes: readonly (PackFileShape | null)[]): PackSizePart[] | null {
  if (!packNamesSeveralSizes(input)) return null;
  const parts = new Map<string, PackSizePart>();
  const place = input.map((f) => {
    const folders = segments(f.path);
    const base = folders.pop() ?? "";
    return { folders: [f.archive ?? "", ...folders].join(" / "), base };
  });
  const order = input
    .map((_, i) => i)
    .sort((a, b) => stickerNaturalCompare(place[a]!.folders, place[b]!.folders) || fileNameNaturalCompare(place[a]!.base, place[b]!.base) || a - b);
  for (const i of order) {
    const { size, paper, own } = fileNamedSize(input[i]!)!;
    const shape = shapes[i] ?? null;
    if (own && paper && !isReallyThatBig(shape, size)) return null;
    if (shape && !artworkFitsTrim(shape.width, shape.height, size, POSTCARD_BLEED_CM)) return null;
    const part = parts.get(sizeKey(size)) ?? { size, files: [] };
    part.files.push(i);
    parts.set(sizeKey(size), part);
  }
  return [...parts.values()];
}

// ── Copies ──────────────────────────────────────────────────────────────────

const PIECE = String.raw`(?:bu[cс](?:ati|ata|\.)?|шт[а-я]*|pcs|pc|pieces|экз[а-я]*|copii|copies|exemplare|карт[а-я]*|cartonase)`;
/** «36 buc in final», «всего 36 шт», «total 100 buc». */
const TOTAL = [
  new RegExp(String.raw`(?<![\d.,])(\d{1,5}) ?${PIECE}(?![a-zа-я]) ?(?:in|в|la)? ?(?:final|total|итог[а-я]*|общ[а-я]*|всего)`),
  new RegExp(String.raw`(?:total|всего|итого|общ[а-я]* (?:кол[а-я-]*|тираж))[ :-]{0,3}(\d{1,5}) ?${PIECE}(?![a-zа-я])`),
];
/** «cate 1 foaie A4», «по 2 листа»: sheets of a design, not pieces. */
const SHEETS_OF_EACH = /(?<![\d.,])(\d{1,3}) ?(?:foaie|foi|coala|coli|лист[а-я]*|sheets?)(?![a-zа-я])/;
/** «4 seturi», «2 set», «3 комплекта», «5 наборов»: a set holds every design once. */
const SETS = /(?<![\d.,])(\d{1,4}) ?(?:set(?:uri|s)?|komplekt[a-z]*|комплект[а-я]*|набор[а-я]*|сет(?:а|ов)?)(?![a-zа-я])/;
/** «cate 4», «по 3», «каждого 5» with no word for pieces. */
const EACH_NUMBER = [
  /(?<![a-zа-я])(?:cate|po|по) (\d{1,4})(?![\d.,]*\d)(?! ?(?:x|х|×|cm|mm|см|мм|g|г|foa?i|col|лист|sheet|part|стор))/,
  /(?<![a-zа-я])(?:fie ?care|кажд[а-я]*|each)(?: cate| по)? (\d{1,4})(?![\d.,]*\d)(?! ?(?:x|х|×|cm|mm|см|мм|g|г|foa?i|col|лист|sheet|part|стор))/,
];
const EACH = /(?<![a-zа-я])(?:fie ?car[a-z]*|cate|each|кажд[а-я]*|по \d+)/;

const inRange = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= 10_000;

interface NamedCopies {
  copies: number;
  /** Said «of each»: clearly per design. */
  plain: boolean;
  /** Said as «N seturi». */
  sets: boolean;
}

function copiesInName(name: string): NamedCopies | null {
  let text = textOf(name).replace(PAIR, " ");
  for (const re of TOTAL) text = text.replace(re, " ");
  text = text.replace(SHEETS_OF_EACH, " ");
  const each = EACH.test(text);
  const sets = SETS.exec(text);
  if (sets && inRange(Number(sets[1]))) return { copies: Number(sets[1]), plain: each, sets: true };
  const pieces = stickerCopiesFromPath(text)?.copies;
  if (pieces != null) return { copies: pieces, plain: each, sets: false };
  for (const re of EACH_NUMBER) {
    const n = Number(re.exec(text)?.[1]);
    if (inRange(n)) return { copies: n, plain: true, sets: false };
  }
  return null;
}

/**
 * Names that are the same but for the number read as copies, side by side in
 * one folder. «1 набор / 2 набор / 3 набор»: the number says which set it is,
 * never how many to print (`numbers`). «x1, x2, x3», «1 шт, 2 шт, 3 шт» count
 * up from one: may be plain numbering, so to be checked (`doubtful`).
 */
function numberedNames(siblings: ReadonlyMap<string, ReadonlySet<string>>): { numbers: Set<string>; doubtful: Set<string> } {
  const numbers = new Set<string>();
  const doubtful = new Set<string>();
  for (const [parent, names] of siblings) {
    const alike = new Map<string, { name: string; copies: number; sets: boolean }[]>();
    for (const name of names) {
      const c = copiesInName(name);
      if (!c || c.plain) continue;
      const blank = textOf(name).replace(PAIR, " ").replace(new RegExp(`(?<!\\d)${c.copies}(?!\\d)`), "#");
      alike.set(blank, [...(alike.get(blank) ?? []), { name, copies: c.copies, sets: c.sets }]);
    }
    for (const list of alike.values()) {
      const found = [...new Set(list.map((x) => x.copies))].sort((x, y) => x - y);
      if (found.length < 2) continue;
      for (const { name, sets } of list) {
        if (sets) numbers.add(`${parent}\n${name}`);
        else if (found.every((n, i) => n === i + 1)) doubtful.add(`${parent}\n${name}`);
      }
    }
  }
  return { numbers, doubtful };
}

// ── Backs ───────────────────────────────────────────────────────────────────

const BACK_WORD =
  /(?<![a-zа-я])(?:back(?! to )(?:side)?|verso|spate(?:le)?|revers[eo]?|r(?:u|ue)ckseite|оборот(?:к[аи]|ы|н[а-я]*)?|обратн[а-я]*(?: сторон[а-я]*)?|тыл(?:ьн[а-я]*)?|задн[а-я]*(?: сторон[а-я]*)?)(?![a-zа-я])/;
const FRONT_WORD = /(?<![a-zа-я])(?:front(?:side)?|fata|recto|vorderseite|лиц[оа]|лицев[а-я]*(?: сторон[а-я]*)?|перед(?:н[а-я]*)?)(?![a-zа-я])/;
/** The tray card of a CD case: a back only next to a front of the same name («151x118.jpg» + «151x118 - inaly.jpg»). */
const INLAY_WORD = /(?<![a-zа-я])(?:in[ -]?lay|inaly|inlya|inlai|inley|инл[аеэ]й)(?: ?card)?(?![a-zа-я])/;
/** «la toate», «для всех», «общий»: one back for everything. */
const FOR_ALL = /(?<![a-zа-я])(?:la|pentru|p\/u|for) (?:toate|toti|all)(?![a-zа-я])|(?<![a-zа-я])(?:всем|всех|все|общ[а-я]*|на все|comun[a-z]*)(?![a-zа-я])/;

const TWO_SIDES =
  /(?<![a-zа-я0-9])(?:ambele (?:parti|fete|laturi)|(?:2|doua|два|две|двух|2-х|обе(?:их)?)[ -]?(?:parti|fete|laturi|стор[а-я]*)|fata ?[-/ ] ?(?:verso|spate)|recto[ -]verso|двус[а-я]*|двуст[а-я]*|двухстор[а-я]*|double[ -]sided?|(?:two|2)[ -]sided?|both sides|4 ?[+ ] ?4)(?![a-zа-я0-9])/;
const ONE_SIDE =
  /(?<![a-zа-я0-9])(?:(?:doar |numai )?(?:pe |dintr-?)?(?:o|1|una|singura) (?:parte|fata|latura)|одност[а-я]*|(?:одн[а-я]+|1) стор[а-я]*|one[ -]sided?|single[ -]sided?|4 ?[+ ] ?0)(?![a-zа-я0-9])/;

type NamedSide = "front" | "back" | null;

/** The side a name says, and the rest of the name (what a front and its back share). */
function namedSide(text: string): { side: NamedSide; key: string } {
  const back = BACK_WORD.test(text);
  const front = FRONT_WORD.test(text);
  // «fata-verso 1»: a two-sided design, not the reverse of one.
  if (back === front) return { side: null, key: keyOf(text) };
  return { side: back ? "back" : "front", key: keyOf(text.replace(back ? BACK_WORD : FRONT_WORD, " ")) };
}

function keyOf(text: string): string {
  return text.replace(/[\s\-–—.,()]+/g, " ").trim();
}

/** «1a / 1b», «1_f / 1_v», «01-1 / 01-2»: what follows the common part. */
const SUFFIX_PAIRS: readonly { re: RegExp; front: string; back: readonly string[]; numberedOnly: boolean }[] = [
  { re: /^(.*\d) ?[-(]? ?([ab])\)?$/, front: "a", back: ["b"], numberedOnly: false },
  { re: /^(.*[\d a-zа-я]) ?[- (] ?([ab])\)?$/, front: "a", back: ["b"], numberedOnly: false },
  { re: /^(.*\d) ?[-(]? ?([fvb])\)?$/, front: "f", back: ["v", "b"], numberedOnly: false },
  { re: /^(.*[\d a-zа-я]) ?[- (] ?([fvb])\)?$/, front: "f", back: ["v", "b"], numberedOnly: false },
  { re: /^(.*\d) ?[-(]? ?([ло])\)?$/, front: "л", back: ["о"], numberedOnly: false },
  // Two designs are often called «flori-1», «flori-2»: only after a number, or when two sides are named.
  { re: /^(.+?) ?[-( ] ?([12])\)?$/, front: "1", back: ["2"], numberedOnly: true },
];

/**
 * back index → front index when EVERY file of the pack pairs up by a suffix;
 * null otherwise. A bare «1 / 2» without two sides named needs at least two
 * different numbers before it («01-1, 01-2, 02-1, 02-2»): one photo shot twice
 * («IMG_20241201 1 / 2») or a size («10x15-1 / 10x15-2») is two designs.
 */
function suffixPairs(files: readonly { text: string; group: string }[], twoSided: boolean): Map<number, number> | null {
  if (files.length < 2 || files.length % 2 !== 0) return null;
  for (const rule of SUFFIX_PAIRS) {
    const fronts = new Map<string, number>();
    const backs = new Map<string, number>();
    let ok = true;
    for (const [i, f] of files.entries()) {
      const m = rule.re.exec(f.text.replace(PAIR, " ").replace(/\s+/g, " ").trim());
      const stem = m?.[1]?.trim() ?? "";
      if (!m || !stem || (rule.numberedOnly && !twoSided && !/\d$/.test(stem))) {
        ok = false;
        break;
      }
      const map = m[2] === rule.front ? fronts : rule.back.includes(m[2]!) ? backs : null;
      const key = `${f.group}\n${stem}`;
      if (!map || map.has(key)) {
        ok = false;
        break;
      }
      map.set(key, i);
    }
    if (!ok || fronts.size !== backs.size || [...backs.keys()].some((k) => !fronts.has(k))) continue;
    if (rule.numberedOnly && !twoSided && new Set([...fronts.keys()].map((k) => k.split("\n")[1]!)).size < 2) continue;
    return new Map([...backs].map(([k, i]) => [i, fronts.get(k)!]));
  }
  return null;
}

// ── Sets ────────────────────────────────────────────────────────────────────

/** Folder that only says a side («fata» / «verso»): its files are fronts / backs of the folder above. */
function sideFolder(name: string): NamedSide {
  const s = namedSide(textOf(name));
  return s.key === "" ? s.side : null;
}

/** Words every set name starts / ends with taken off: «5,5x8cm, 300g mat, 4 seturi 001» → «001». */
export function shortSetNames(names: readonly string[]): Map<string, string> {
  const distinct = [...new Set(names)].filter((n) => n !== "");
  const same = new Map(names.map((n) => [n, n.slice(0, GROUP_MAX_CHARS)]));
  if (distinct.length < 2) return same;
  const words = distinct.map((n) => n.split(/[\s_]+/).filter(Boolean));
  const shortest = Math.min(...words.map((w) => w.length));
  let head = 0;
  while (head < shortest - 1 && words.every((w) => w[head] === words[0]![head])) head += 1;
  let tail = 0;
  while (tail < shortest - 1 - head && words.every((w) => w[w.length - 1 - tail] === words[0]![words[0]!.length - 1 - tail])) tail += 1;
  const short = words.map((w) =>
    w
      .slice(head, w.length - tail)
      .join(" ")
      .replace(/^[\s,.;:\-–—]+|[\s,;:\-–—]+$/g, "")
      .slice(0, GROUP_MAX_CHARS),
  );
  const usable = (list: readonly string[]) => list.every(Boolean) && new Set(list).size === list.length;
  if (!usable(short)) {
    if (usable(distinct.map((n) => same.get(n)!))) return same;
    // Equal in their first 120 characters: numbered, never merged into one set.
    return new Map([["", ""], ...distinct.map((n, i): [string, string] => [n, `${i + 1}. ${n}`.slice(0, GROUP_MAX_CHARS)])]);
  }
  return new Map([["", ""], ...distinct.map((n, i): [string, string] => [n, short[i]!])]);
}

// ── The proposal ────────────────────────────────────────────────────────────

/**
 * `part`: `input` is one size of a split archive ({@link splitPackBySize}) with
 * the files `all`: its size is known, and a number that counts the whole
 * archive («36 buc in final») says nothing of this part.
 */
export function readPostcardPackNames(
  input: readonly PackNameFile[],
  fallback: PackNamesFallback = {},
  part: { size: PackNamesSize; all: readonly PackNameFile[] } | null = null,
): PostcardPackNames {
  const files = input.map((f) => {
    const parts = segments(f.path);
    const base = parts.pop() ?? "";
    const archive = f.archive ? withoutExt(f.archive.normalize("NFC")) : null;
    const lastFolder = parts[parts.length - 1];
    const side = lastFolder ? sideFolder(lastFolder) : null;
    return { base, folders: side ? parts.slice(0, -1) : parts, allFolders: parts, archive, folderSide: side };
  });

  // Sets: the folders below everything all files share. Several archives are sets of their own.
  const archives = new Set(files.map((f) => f.archive ?? ""));
  const chains = files.map((f) => (archives.size > 1 && f.archive ? [f.archive, ...f.folders] : f.folders));
  let shared = 0;
  while (chains.length > 0 && chains.every((c) => c.length > shared && c[shared] === chains[0]![shared])) shared += 1;
  const rawGroups = chains.map((c) => c.slice(shared).join(" / "));
  const setName = shortSetNames(rawGroups);
  const groups = rawGroups.map((g) => setName.get(g) ?? g);

  const names = {
    file: files.map((f) => f.base),
    folder: files.flatMap((f) => (f.allFolders.length > 0 ? [f.allFolders] : [])),
    archive: [...archives].filter(Boolean),
  };
  const nearest = <T>(read: (t: string) => T | null) => (joined: string): T | null => {
    for (const part of joined.split("\n")) {
      const v = read(part);
      if (v != null) return v;
    }
    return null;
  };
  const levels = [
    names.file.map(textOf),
    names.folder.map((f) => [...f].reverse().map((x) => textOf(`${x}.jpg`)).join("\n")),
    names.archive.map((a) => textOf(`${a}.zip`)),
  ];
  const size = part ? { value: part.size, differ: false } : agreed(levels, nearest(sizeInText), sizeKey);
  const gsm = agreed(levels, nearest(parseGsm), String);
  // The order comment («Календарь вертикальный на а4, 7 штук, 200g mat»): one more level below the names.
  const notesText = fallback.notes ? textOf(`${fallback.notes}.txt`) : "";
  const notesSize = !size.value && !size.differ ? sizeInText(notesText) : null;
  const notesGsm = gsm.value == null && !gsm.differ ? parseGsm(notesText) : null;
  const spareCopies = fallback.copies ?? (notesText ? (copiesInName(`${notesText}.txt`)?.copies ?? null) : null);

  // «pe ambele parti» / «pe o parte»: the archive and folder names (a file name only when all say it).
  const jobText = [...levels[2]!, ...new Set(levels[1]!)].join("\n");
  const allFiles = (re: RegExp) => levels[0]!.length > 0 && levels[0]!.every((t) => re.test(t));
  const oneSided = ONE_SIDE.test(jobText) || allFiles(ONE_SIDE);
  const twoSidedNamed = !oneSided && (TWO_SIDES.test(jobText) || allFiles(TWO_SIDES));

  const order = files
    .map((_, i) => i)
    .sort(
      (a, b) =>
        stickerNaturalCompare(rawGroups[a]!, rawGroups[b]!) ||
        fileNameNaturalCompare(files[a]!.base, files[b]!.base) ||
        a - b,
    );

  // Backs.
  const info = files.map((f, i) => {
    const text = textOf(f.base);
    const own = namedSide(text);
    // «fata/1.jpg» + «verso/1.jpg»; a side in the file's own name wins.
    const side: NamedSide = own.side ?? f.folderSide;
    const inlay = side == null && INLAY_WORD.test(text);
    return { text, group: rawGroups[i]!, side, inlay, key: inlay ? keyOf(text.replace(INLAY_WORD, " ")) : own.key };
  });
  const backOf = new Map<number, number | null>(files.map((_, i) => [i, null]));
  let backs: number[] = [];
  let backMode: PackBackMode = "none";
  const inGroup = (g: string) => order.filter((i) => rawGroups[i] === g);
  const groupList = [...new Set(order.map((i) => rawGroups[i]!))];

  /** «BACK», «la toate» at the root of a pack with folders: for every set without its own back. */
  let rootBack: number | null = null;
  /** The only front of a set with several backs → those backs, each a design of its own (#12560: numbered cards). */
  const backsOfFront = new Map<number, number[]>();
  for (const g of groupList) {
    const list = inGroup(g);
    const named = list.filter((i) => info[i]!.side === "back");
    const fronts = list.filter((i) => info[i]!.side !== "back");
    if (named.length === 0) continue;
    // Every file of the folder is «back…»: a word of the design («back to school»), not a side.
    const rootOnly = g === "" && groupList.length > 1;
    if (fronts.length === 0 && !rootOnly) continue;
    backs.push(...named);
    if (fronts.length === 1 && named.length > 1 && !named.some((b) => FOR_ALL.test(info[b]!.text))) {
      backsOfFront.set(fronts[0]!, named);
      continue;
    }
    const frontByKey = new Map<string, number | null>();
    for (const i of fronts) frontByKey.set(info[i]!.key, frontByKey.has(info[i]!.key) ? null : i);
    const loose: number[] = [];
    for (const b of named) {
      const pair = info[b]!.key ? frontByKey.get(info[b]!.key) : undefined;
      if (pair != null && !FOR_ALL.test(info[b]!.text)) backOf.set(pair, b);
      else loose.push(b);
    }
    // The one back that is nobody's pair (or says «la toate») covers the cards without their own.
    const forAll = loose.length === 1 ? loose[0]! : (loose.find((b) => FOR_ALL.test(info[b]!.text)) ?? null);
    if (forAll == null) continue;
    for (const i of fronts) if (backOf.get(i) == null) backOf.set(i, forAll);
    if (rootOnly) rootBack = forAll;
  }
  // A CD inlay: only beside the one front of its name and size, in a set without named backs.
  const inlays: number[] = [];
  const sizeKeyOf = (i: number): string => {
    const named = fileNamedSize(input[i]!);
    return named ? sizeKey(named.size) : "";
  };
  for (const g of oneSided ? [] : groupList) {
    const list = inGroup(g);
    if (list.some((i) => info[i]!.side === "back")) continue;
    for (const b of list.filter((i) => info[i]!.inlay)) {
      const same = list.filter((i) => info[i]!.key === info[b]!.key && sizeKeyOf(i) === sizeKeyOf(b));
      const front = same.find((i) => !info[i]!.inlay);
      if (same.length !== 2 || front == null) continue;
      backOf.set(front, b);
      inlays.push(b);
    }
  }
  backs.push(...inlays);
  const isBack = new Set(backs);
  if (rootBack != null) {
    for (const i of order) if (!isBack.has(i) && backOf.get(i) == null) backOf.set(i, rootBack);
  }
  if (backs.length > 0) backMode = "named";
  else if (!oneSided) {
    const pairs = suffixPairs(info, twoSidedNamed);
    if (pairs) {
      backMode = "pairs";
      for (const [b, f] of pairs) {
        isBack.add(b);
        backOf.set(f, b);
      }
      backs = [...pairs.keys()];
    }
  }

  const fronts = order.filter((i) => !isBack.has(i));
  const designs = fronts.flatMap((front): { front: number; back: number | null; oneFrontOf: number }[] => {
    const own = backsOfFront.get(front);
    return own ? own.map((back) => ({ front, back, oneFrontOf: own.length })) : [{ front, back: backOf.get(front) ?? null, oneFrontOf: 1 }];
  });

  // Copies: the file, its folders, then the archive name.
  const siblings = new Map<string, Set<string>>();
  const chainOf = (f: PackNameFile): string[] => [f.archive ? withoutExt(f.archive.normalize("NFC")) : "", ...segments(f.path)];
  for (const chain of (part?.all ?? input).map(chainOf)) {
    for (let i = 1; i < chain.length; i++) {
      const parent = chain.slice(0, i).join("/");
      siblings.set(parent, (siblings.get(parent) ?? new Set()).add(chain[i]!));
    }
  }
  const numbered = numberedNames(siblings);
  const archiveCopies = new Map(names.archive.map((a) => [a, copiesInName(`${a}.zip`)]));
  const jobTexts = [...levels[2]!, ...new Set(levels[1]!.flatMap((t) => t.split("\n")))];
  const inPart = new Set(input);
  /** Archive and folder names the other sizes of the archive are under too. */
  const sharedTexts = new Set(
    (part?.all ?? []).filter((f) => !inPart.has(f)).flatMap((f) => chainOf(f).slice(0, -1).map((name) => textOf(`${name}.jpg`))),
  );
  const firstNumber = (re: RegExp[], texts: readonly string[] = jobTexts): number | null => {
    for (const t of texts) {
      for (const r of re) {
        const n = Number(r.exec(t.replace(PAIR, " "))?.[1]);
        if (Number.isInteger(n) && n > 0) return n;
      }
    }
    return null;
  };
  const totalPieces = firstNumber(TOTAL, jobTexts.filter((t) => !sharedTexts.has(t)));
  const sheetsOfEach = firstNumber([SHEETS_OF_EACH]);
  const evenShare = totalPieces != null && designs.length > 0 && totalPieces % designs.length === 0 ? totalPieces / designs.length : null;
  const copiesOf = (i: number): { copies: number; guessed: boolean } => {
    const f = files[i]!;
    const a = f.archive ? (archiveCopies.get(f.archive) ?? null) : null;
    const chain = [f.archive ?? "", ...f.allFolders, f.base];
    // The file itself, then its folders from the nearest.
    for (let k = chain.length - 1; k >= 1; k--) {
      const name = chain[k]!;
      const c = copiesInName(k === chain.length - 1 ? name : `${name}.jpg`);
      const at = `${chain.slice(0, k).join("/")}\n${name}`;
      if (!c || numbered.numbers.has(at)) continue;
      // «4 seturi» may also number a set: sure only with «of each», or when the archive says the same plainly.
      return { copies: c.copies, guessed: ((c.sets && !c.plain) || numbered.doubtful.has(at)) && !(a?.plain && a.copies === c.copies) };
    }
    // «10 buc» on the whole archive may be the total, «4 seturi» its four folders: shown to be checked.
    if (a) return { copies: a.copies, guessed: !a.plain && !(a.sets && a.copies !== groupList.length) };
    return { copies: evenShare ?? spareCopies ?? 1, guessed: true };
  };

  const cards = designs.map(({ front, back, oneFrontOf }): PackNamesCard => {
    const group = groups[front]!;
    if (back == null || oneFrontOf === 1) {
      const c = copiesOf(front);
      return { front, back, copies: c.copies, copiesGuessed: c.guessed, group };
    }
    // One front, many backs: the back is the design, so it says the copies. «200 buc» on 200 backs counts them all.
    const { copies } = copiesOf(back);
    return { front, back, copies: copies === oneFrontOf ? 1 : copies, copiesGuessed: true, group };
  });
  return {
    size: size.value ?? notesSize,
    sizesDiffer: size.differ,
    gsm: gsm.value ?? notesGsm,
    fromNotes: notesSize != null || notesGsm != null,
    cards,
    backs: order.filter((i) => isBack.has(i)),
    inlays: order.filter((i) => inlays.includes(i)),
    groups,
    order,
    backMode,
    twoSidedNamed,
    canSplitByOrder:
      twoSidedNamed && backMode === "none" && files.length > 0 && groupList.every((g) => inGroup(g).length % 2 === 0),
    totalPieces,
    sheetsOfEach,
  };
}

/**
 * Names the files are stored under: the set in front of a base name that
 * repeats across the sets («001 - 1.jpg»), never a slash.
 */
export function packStoredFileNames(files: readonly { name: string; group: string }[]): string[] {
  const clean = (s: string) => s.replace(/[/\\]+/g, " - ").replace(/\s+/g, " ").trim();
  const groupsOf = new Map<string, Set<string>>();
  for (const f of files) {
    const k = f.name.toLowerCase();
    groupsOf.set(k, (groupsOf.get(k) ?? new Set()).add(f.group));
  }
  return files.map((f) =>
    f.group && groupsOf.get(f.name.toLowerCase())!.size > 1 ? `${clean(f.group)} - ${clean(f.name)}` : clean(f.name),
  );
}
