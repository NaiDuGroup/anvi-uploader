import type { PostcardAssemblyFacts } from "@/lib/postcard/postcardPack";

/** «Открытки и карточки» · «Пакет файлов» on the workshop board, in order lists and in the cabinet. */
export interface PostcardPackBoardDictionary {
  /** «Пакет: 32 макета · 4 набора · 128 шт · 16 листов» (sets only when 2+, sheets for the staff). */
  summary: (designs: number, sets: number, pieces: number, sheets: number | null) => string;
  /** «Собрать в календарь / блок»: «Календарь: 7 шт × 13 листов, пружина сверху» (`titles` different ones: «2 вида по 7 шт»). */
  assembly: (book: PostcardAssemblyFacts) => string;
  /** What to do with the print, one line each: print once, cut, put the piles together, the spiral. */
  assemblySteps: (book: PostcardAssemblyFacts, perSheet: number) => string[];
  /** Number of the pile a slot of the sheet gives after the cut. */
  pile: (n: number) => string;
  /** «Наборы вместе» / «Каждый набор на своих листах» (2+ sets). */
  setsMixed: string;
  setsSeparate: string;
  /** Shown sheet: «Лист 1–4 из 16». */
  sheetOf: (from: number, to: number, total: number) => string;
  /** What the shown sheet holds when it mixes sets. */
  mixedSheet: string;
  prevSheet: string;
  nextSheet: string;
  front: string;
  back: string;
  /** The back preview shows every back at its own front's place. */
  backTitle: string;
  /** Chips: «Точный размер, не ужимать» and «Головой вверх, как книга», with what they mean. */
  exactSizeChip: string;
  exactSizeTitle: string;
  headUpChip: string;
  headUpTitle: string;
  /** Set without a name / pack without folders. */
  noSet: string;
  /** «8 макетов · 32 шт · листы 1–4». */
  setLine: (designs: number, pieces: number, sheets: string | null) => string;
  copies: (n: number) => string;
  noBack: string;
  /** The file is gone from the line. */
  fileGone: string;
  showAll: (designs: number) => string;
  collapse: string;
  download: string;
  downloadTitle: string;
  building: string;
  /** A big pack: «Собираем файл 2…». */
  buildingPart: (part: number) => string;
  /** After an error in the middle: the same button goes on. */
  resume: (fromSheet: number) => string;
  /** Said before printing: «В файле уже все 16 листов — печатать 1 раз». */
  printOnce: (sheets: number) => string;
  /** «В 3 файлах уже все 16 листов — каждый файл печатать 1 раз, по порядку». */
  partsDone: (files: number, sheets: number) => string;
  failed: string;
  noFile: string;
  /** Two-sided pack: which edge the duplexer must flip on. */
  duplexHint: string;
  /** Why there is no Purcell, butt cut or common layout. */
  guillotineOnly: string;
  /** «Общий макет»: packs of the paper are not in the list. */
  notInGang: (lines: number) => string;
}
