import { GRAPHICS } from "./graphics/catalog.gen";
import { GRAPHIC_SECTION_NAMES } from "./graphics/sectionNames";
import type { GraphicEntry } from "./graphics/types";

/** Lower case, no accents: «mărțișor» is found by «martisor», «ёлка» by «елка». */
const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const wordsOf = (s: string): string[] => plain(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** A typed word without its ending: «сердца» finds «сердце», «flori» finds «floare». */
function stem(word: string): string {
  return word.length >= 7 ? word.slice(0, -2) : word.length >= 5 ? word.slice(0, -1) : word;
}

/** What customers type for an occasion no drawing is named after, and what is meant (`plain` spelling). */
const MEANT: readonly (readonly [string, readonly string[]])[] = [
  ["день рождения", ["др", "д р", "с днем рождения", "happy birthday", "birthday", "la multi ani", "zi de nastere", "aniversare", "юбилей"]],
  ["цветок", ["8 марта", "8 martie", "8 march", "женский день", "ziua femeii", "women s day"]],
  ["сердце", ["серце", "мама", "маме", "папа", "папе", "мамочка", "mama", "tata", "mami", "tati", "mom", "dad", "mother", "father", "бабушка", "дедушка", "bunica", "bunicul", "семья", "familie", "family", "i love you", "love you", "te iubesc", "я тебя люблю", "я люблю тебя", "14 февраля", "14 februarie", "валентинка", "valentine"]],
  ["школа", ["1 сентября", "1 septembrie", "первое сентября", "последний звонок", "ultimul sunet"]],
  ["мужчина", ["23 февраля", "23 februarie"]],
  ["вышивка", ["вышиванка", "ie", "национальный", "traditional", "этно"]],
  ["офис", ["бизнес", "business", "afaceri", "работа", "фирма", "firma"]],
  ["новый год", ["нг", "рождество и новый год", "sarbatori de iarna", "revelion"]],
];
const MEANT_BY: ReadonlyMap<string, string> = new Map(MEANT.flatMap(([to, from]) => from.map((f) => [f, to] as const)));

interface Hay {
  name: string[];
  keys: string[];
  section: string[];
}
const HAY: ReadonlyMap<string, Hay> = new Map(
  GRAPHICS.map((g) => [
    g.id,
    {
      name: wordsOf(`${g.name.ro} ${g.name.ru} ${g.name.en}`),
      keys: wordsOf(g.keys),
      section: wordsOf(`${GRAPHIC_SECTION_NAMES.ro[g.section]} ${GRAPHIC_SECTION_NAMES.ru[g.section]} ${GRAPHIC_SECTION_NAMES.en[g.section]}`),
    },
  ]),
);

/** How well a graphic answers: the very word in its name, its name, its search words, only its section; null = not at all. */
function rank(h: Hay, words: readonly string[]): number | null {
  const all = (test: (w: string) => boolean): boolean => words.every(test);
  const starts = (list: readonly string[], w: string): boolean => list.some((x) => x.startsWith(stem(w)));
  if (all((w) => h.name.includes(w))) return 0;
  if (all((w) => h.keys.includes(w) || h.name.includes(w))) return 1;
  if (all((w) => starts(h.name, w))) return 2;
  // Two letters are the start of too many words.
  if (words.some((w) => w.length < 3)) return null;
  if (all((w) => starts(h.name, w) || starts(h.keys, w))) return 3;
  return all((w) => starts(h.name, w) || starts(h.keys, w) || starts(h.section, w)) ? 4 : null;
}

function search(words: readonly string[]): GraphicEntry[] {
  if (words.length === 0) return [];
  return GRAPHICS.map((g, i) => ({ g, i, r: rank(HAY.get(g.id)!, words) }))
    .filter((x): x is { g: GraphicEntry; i: number; r: number } => x.r != null)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.g);
}

/** Graphics for what the customer typed, in any language of the shop, the best first. */
export function findGraphics(query: string): GraphicEntry[] {
  const words: string[] = wordsOf(query);
  const own = search(words);
  const meant: string | undefined = MEANT_BY.get(words.join(" "));
  if (!meant) return own;
  const seen = new Set(own.map((g) => g.id));
  return [...own, ...search(wordsOf(meant)).filter((g) => !seen.has(g.id))];
}
