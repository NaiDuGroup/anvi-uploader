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

/** Frozen on `BusinessCardLineData.postcard.pack`. */
export interface PostcardPackData {
  /** Every set on its own sheets (default) — false = all sets pooled. */
  separateSets: boolean;
  /** In print order: set by set, natural name order inside a set. */
  cards: PostcardPackCard[];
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

/** Every distinct sheet of the pack, in print order. Empty when nothing fits a sheet. */
export function planPostcardPack(input: {
  cards: readonly PostcardPackPlanCard[];
  perSheet: number;
  separateSets: boolean;
}): PostcardPackSheet[] {
  const perSheet = Math.floor(input.perSheet);
  if (input.cards.length === 0 || !(perSheet > 0)) return [];
  const all = input.cards.map((_, i) => i);
  const groups = postcardPackGroups(input.cards);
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
