/**
 * «Открытки и карточки» · «Пакет файлов»: many designs of one size on ONE
 * postcard line, each with its own copies and (optionally) its own back —
 * prod #11956: 4 folders × 8 fronts + one shared «BACK la toate» per folder,
 * «4 seturi de fiecare mapa» = 128 cards.
 *
 * Owner's decisions, 2026-12-21:
 *  - every set (folder) on its own sheets by default, so decks are not mixed at
 *    the guillotine; «смешать все наборы» pools everything to save paper;
 *  - priced by printed sheets only, no fee per design;
 *  - a back is shared by the folder, the card's own, or absent (blank);
 *  - cards AND plain A4 / A3 stacks (one piece per sheet); staff only for now.
 *
 * «Собрать в календарь / блок» ({@link PostcardPackAssembly}, prod #11960:
 * cover + 12 months × 7, spiral on top): the cards of a set are the leaves of
 * one book in order, every copy count is the number of books, and the sheets
 * are COLLATED FOR CUT AND STACK. Leaves 1..P are written out book after book;
 * with S = ⌈P·N / perSheet⌉ sheets, slot k of sheet s holds leaf s + k·S of
 * that row. In the workshop:
 *  1. the file is printed once and the whole run lies in one stack, printed
 *     side up, sheet 1 on top (as the Ricoh delivers it face down: turn the
 *     whole stack over, never sheet by sheet);
 *  2. the stack is cut as it lies: every slot gives one pile, its top leaf is
 *     the one printed on sheet 1;
 *  3. the piles go one on another in slot order (left to right, top to bottom
 *     on the sheet held as in the preview), pile 1 on top. The result is
 *     book 1 from its first leaf to its last, then book 2 …
 * One leaf per sheet needs no step 2–3: the stack is already the books. Empty
 * slots are at the ends of the last piles, so a pile may be shorter, never
 * broken. Backs lie behind their own fronts and travel with them. Sets are
 * different books, each on its own sheets, cut and stacked on its own.
 *
 * Pure (wizard, server, board, PDF): the ONE sheet plan of a pack.
 */

/** Max designs on one pack line. */
export const POSTCARD_PACK_MAX_CARDS = 300;

/** One design of the pack. Files are referenced by their stored `fileUrl`. */
export interface PostcardPackCard {
  front: string;
  /** Several cards may share one back; null = blank back. */
  back: string | null;
  copies: number;
  /** Set (folder) name; "" when the pack has no folders. */
  group: string;
}

export const POSTCARD_BINDINGS = ["spiral", "none"] as const;
export const POSTCARD_BINDING_EDGES = ["top", "left"] as const;

/** «Собрать в календарь / блок»: how the leaves are held together and on which edge of the page as it is read. */
export interface PostcardPackAssembly {
  binding: (typeof POSTCARD_BINDINGS)[number];
  edge: (typeof POSTCARD_BINDING_EDGES)[number];
}

/** Strip of the page the spiral takes, from the bound edge (mm). */
export const POSTCARD_SPIRAL_ZONE_MM = 10;

/** Frozen on `BusinessCardLineData.postcard.pack`. */
export interface PostcardPackData {
  /** Every set on its own sheets (default) — false = all sets pooled. */
  separateSets: boolean;
  /** In print order: set by set, natural name order inside a set. */
  cards: PostcardPackCard[];
  /** Cards are the leaves of a calendar / block; absent = loose cards. Copies are then all equal: the number of books. */
  assembly?: PostcardPackAssembly;
  /**
   * «Точный размер, не ужимать»: a file made at the trim size prints 1:1 and its
   * edge colour is carried out over the bleed; absent = it is shrunk one bleed
   * inside the cut, as every postcard. Neither this nor `headUpBacks` changes
   * the sheets or the price.
   */
  exactSize?: true;
  /**
   * «Головой вверх, как книга»: the head of a back lies behind the head of its
   * front, whichever way the grid is turned; absent = «через верх», the backs as
   * the grid turns them. Two-sided loose cards only: a calendar / block does it by itself.
   */
  headUpBacks?: true;
}

/** The back stands head to head with its front: a calendar / block always, loose cards when asked. */
export function packBacksHeadUp(pack: Pick<PostcardPackData, "assembly" | "headUpBacks">): boolean {
  return pack.assembly != null || pack.headUpBacks === true;
}

/** What the plan needs from a card. */
export type PostcardPackPlanCard = Pick<PostcardPackCard, "copies" | "group">;

/** One distinct sheet of the pack and how many times it is printed. */
export interface PostcardPackSheet {
  /** Card index per grid cell in reading order, `perSheet` long; null = empty cell. */
  cells: Array<number | null>;
  /** Printed copies of this very sheet. */
  count: number;
  /** Set the sheet belongs to; null when it mixes sets. */
  group: string | null;
}

export function packCopies(copies: number | null | undefined): number {
  return Math.max(1, Math.floor(typeof copies === "number" && Number.isFinite(copies) ? copies : 1));
}

/** Pieces of the pack: Σ copies. */
export function postcardPackPieces(cards: readonly Pick<PostcardPackCard, "copies">[]): number {
  return cards.reduce((sum, c) => sum + packCopies(c.copies), 0);
}

/** Set names in print order. */
export function postcardPackGroups(cards: readonly Pick<PostcardPackCard, "group">[]): string[] {
  return [...new Set(cards.map((c) => c.group))];
}

function pad(cells: number[], perSheet: number): Array<number | null> {
  return Array.from({ length: perSheet }, (_, i) => cells[i] ?? null);
}

function chunk(list: readonly number[], size: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * One run (a set, or the whole pack when pooled). Never more sheets than
 * ⌈pieces / perSheet⌉. When every design has the same copies and it costs no
 * extra sheet, sheets repeat: whole sets on a sheet (8 cards on a 10-up sheet
 * × 4), so every pile cut from the stack is one design. Otherwise copies run
 * on one after another.
 */
function planRun(cards: readonly PostcardPackPlanCard[], run: readonly number[], perSheet: number): Array<Omit<PostcardPackSheet, "group">> {
  const copies = run.map((i) => packCopies(cards[i]!.copies));
  const pieces = copies.reduce((s, c) => s + c, 0);
  const minSheets = Math.ceil(pieces / perSheet);
  const each = copies[0]!;
  if (copies.every((c) => c === each)) {
    if (run.length > perSheet) {
      const distinct = chunk(run, perSheet);
      if (distinct.length * each <= minSheets) return distinct.map((c) => ({ cells: pad(c, perSheet), count: each }));
    } else {
      const setsPerSheet = Math.min(each, Math.floor(perSheet / run.length));
      if (Math.ceil(each / setsPerSheet) <= minSheets) {
        const sheetOf = (sets: number) => pad(Array.from({ length: sets }, () => [...run]).flat(), perSheet);
        const full = Math.floor(each / setsPerSheet);
        const rest = each % setsPerSheet;
        return [
          { cells: sheetOf(setsPerSheet), count: full },
          ...(rest > 0 ? [{ cells: sheetOf(rest), count: 1 }] : []),
        ];
      }
    }
  }
  const pieceList = run.flatMap((i, k) => Array.from({ length: copies[k]! }, () => i));
  const sheets: Array<Omit<PostcardPackSheet, "group">> = [];
  for (const part of chunk(pieceList, perSheet)) {
    const cells = pad(part, perSheet);
    const last = sheets[sheets.length - 1];
    if (last && last.cells.every((c, i) => c === cells[i])) last.count += 1;
    else sheets.push({ cells, count: 1 });
  }
  return sheets;
}

/** One book × its copies, collated for cut and stack (file header). Equal neighbours are one entry: the order stays. */
function planBooks(cards: readonly PostcardPackPlanCard[], run: readonly number[], perSheet: number): Array<Omit<PostcardPackSheet, "group">> {
  const leaves = run.length * packCopies(cards[run[0]!]!.copies);
  const count = Math.ceil(leaves / perSheet);
  const sheets: Array<Omit<PostcardPackSheet, "group">> = [];
  for (let s = 0; s < count; s++) {
    const cells = Array.from({ length: perSheet }, (_, k) => {
      const leaf = s + k * count;
      return leaf < leaves ? run[leaf % run.length]! : null;
    });
    const last = sheets[sheets.length - 1];
    if (last && last.cells.every((c, i) => c === cells[i])) last.count += 1;
    else sheets.push({ cells, count: 1 });
  }
  return sheets;
}

/** Every distinct sheet of the pack, in print order. Empty when nothing fits a sheet. */
export function planPostcardPack(input: {
  cards: readonly PostcardPackPlanCard[];
  perSheet: number;
  separateSets: boolean;
  assembly?: PostcardPackAssembly;
}): PostcardPackSheet[] {
  const perSheet = Math.floor(input.perSheet);
  if (input.cards.length === 0 || !(perSheet > 0)) return [];
  const all = input.cards.map((_, i) => i);
  const groups = postcardPackGroups(input.cards);
  if (input.assembly) {
    return groups.flatMap((group) =>
      planBooks(input.cards, all.filter((i) => input.cards[i]!.group === group), perSheet).map((s) => ({ ...s, group })),
    );
  }
  if (!input.separateSets || groups.length <= 1) {
    return planRun(input.cards, all, perSheet).map((s) => {
      const names = new Set(s.cells.flatMap((c) => (c == null ? [] : [input.cards[c]!.group])));
      return { ...s, group: names.size === 1 ? [...names][0]! : null };
    });
  }
  return groups.flatMap((group) =>
    planRun(input.cards, all.filter((i) => input.cards[i]!.group === group), perSheet).map((s) => ({ ...s, group })),
  );
}

/** Printed sheets of the pack: Σ counts. */
export function postcardPackSheetCount(sheets: readonly Pick<PostcardPackSheet, "count">[]): number {
  return sheets.reduce((sum, s) => sum + s.count, 0);
}

/** What an assembled pack says in one line: «Календарь: 7 шт × 13 листов, пружина сверху». */
export interface PostcardAssemblyFacts extends PostcardPackAssembly {
  /** Books of every set. */
  books: number;
  /** Different books (sets). */
  titles: number;
  /** Leaves of the thinnest and the thickest book. */
  leaves: [number, number];
}

export function postcardAssemblyFacts(pack: PostcardPackBooks): PostcardAssemblyFacts | null {
  if (!pack.assembly || pack.cards.length === 0) return null;
  const leaves = postcardPackBooks(pack.cards).map((b) => b.leaves);
  return {
    binding: pack.assembly.binding,
    edge: pack.assembly.edge,
    books: packCopies(pack.cards[0]!.copies),
    titles: leaves.length,
    leaves: [Math.min(...leaves), Math.max(...leaves)],
  };
}

/** Bound on top = a calendar; anything else is a block. */
export function isPostcardCalendar(a: PostcardPackAssembly): boolean {
  return a.binding === "spiral" && a.edge === "top";
}

/** A pack as the books read it: its cards need no files. */
export type PostcardPackBooks = { cards: readonly PostcardPackPlanCard[]; assembly?: PostcardPackAssembly };

/** The books of an assembled pack, set by set: leaves of one and how many of it. */
export function postcardPackBooks(cards: readonly PostcardPackPlanCard[]): { leaves: number; copies: number }[] {
  return postcardPackGroups(cards).map((group) => {
    const own = cards.filter((c) => c.group === group);
    return { leaves: own.length, copies: packCopies(own[0]!.copies) };
  });
}
