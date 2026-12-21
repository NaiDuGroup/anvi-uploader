/**
 * «Открытки и карточки» · «Пакет файлов»: the pack against the files of its
 * line. The pack points at the files by `fileUrl`, so the two must always
 * agree: every front / back is a file of the line with that side tag, every
 * file is used, and its copies are the cards it is printed on. Checked by the
 * request schema when all URLs are in the request, and always by the resolver
 * (an edit names stored files by id: `adminOrderCreateHelpers.ts`).
 *
 * Pure (validation, server, board).
 */

import { BUSINESS_CARD_BACK_PAPER_TYPE, BUSINESS_CARD_FRONT_PAPER_TYPE } from "@/lib/businessCard/businessCardConstants";
import { packCopies, postcardPackGroups, postcardPackPieces, type PostcardPackData } from "./postcardPack";

/** Max copies of one design. */
export const POSTCARD_PACK_MAX_COPIES = 10_000;
export const POSTCARD_PACK_MAX_GROUP_LENGTH = 120;

/** Messages of a refused pack (request schema and resolver alike). */
export type PostcardPackIssue =
  /** Quantity of the line ≠ Σ copies. */
  | "postcard_pack_quantity"
  /** «Две стороны» without a back, or a back on a one-sided line. */
  | "postcard_pack_sides"
  /** A front / back that is no file of the line, or a file no card uses. */
  | "postcard_pack_files"
  /** A file's copies ≠ the cards it is printed on. */
  | "postcard_pack_copies"
  | "postcard_pack_whole_sheet"
  /** Dealers, cabinet and shop cannot create packs. */
  | "postcard_pack_staff_only";

export interface PostcardPackFileRef {
  fileUrl: string;
  paperType?: string | null;
  copies: number;
}

/** Files the pack must have on its line: every distinct front and back with its copies. */
export function postcardPackFileCopies(pack: Pick<PostcardPackData, "cards">): { fronts: Map<string, number>; backs: Map<string, number> } {
  const fronts = new Map<string, number>();
  const backs = new Map<string, number>();
  for (const c of pack.cards) {
    const n = packCopies(c.copies);
    fronts.set(c.front, (fronts.get(c.front) ?? 0) + n);
    if (c.back != null) backs.set(c.back, (backs.get(c.back) ?? 0) + n);
  }
  return { fronts, backs };
}

/** Why the pack does not match its line (null = fine). `files` undefined: only the numbers are checked. */
export function postcardPackIssue(
  pack: PostcardPackData,
  line: { quantity?: number | null; cardSides?: "one" | "two" | null; wholeSheet?: boolean; files?: readonly PostcardPackFileRef[] | null },
): PostcardPackIssue | null {
  if (line.wholeSheet) return "postcard_pack_whole_sheet";
  if (line.quantity != null && line.quantity !== postcardPackPieces(pack.cards)) return "postcard_pack_quantity";
  if ((line.cardSides ?? "one") !== (pack.cards.some((c) => c.back != null) ? "two" : "one")) return "postcard_pack_sides";
  if (!line.files) return null;
  const { fronts, backs } = postcardPackFileCopies(pack);
  const seen = { fronts: new Set<string>(), backs: new Set<string>() };
  for (const f of line.files) {
    const side = f.paperType === BUSINESS_CARD_FRONT_PAPER_TYPE ? "fronts" : f.paperType === BUSINESS_CARD_BACK_PAPER_TYPE ? "backs" : null;
    if (!side || seen[side].has(f.fileUrl)) return "postcard_pack_files";
    const copies = (side === "fronts" ? fronts : backs).get(f.fileUrl);
    if (copies == null) return "postcard_pack_files";
    if (copies !== f.copies) return "postcard_pack_copies";
    seen[side].add(f.fileUrl);
  }
  return seen.fronts.size === fronts.size && seen.backs.size === backs.size ? null : "postcard_pack_files";
}

/** Files of a pack shown on the cabinet order page before «Показать все». */
export const POSTCARD_PACK_LISTED_FILES = 6;

/** What the lists say about a pack: designs, named sets (1 without folders), pieces. */
export function postcardPackCounts(pack: Pick<PostcardPackData, "cards">): { designs: number; sets: number; pieces: number } {
  return { designs: pack.cards.length, sets: postcardPackGroups(pack.cards).length, pieces: postcardPackPieces(pack.cards) };
}

/**
 * The pack after one file of its line got a new URL (the client's fixed
 * layout, «Заменить файл»): every card on that side that used the old file
 * uses the new one. Null when no card of that side points at `from`.
 */
export function repointPostcardPack(
  pack: PostcardPackData,
  change: { from: string; to: string; paperType?: string | null },
): PostcardPackData | null {
  const back = change.paperType === BUSINESS_CARD_BACK_PAPER_TYPE;
  let hit = false;
  const cards = pack.cards.map((c) => {
    if (back ? c.back !== change.from : c.front !== change.from) return c;
    hit = true;
    return back ? { ...c, back: change.to } : { ...c, front: change.to };
  });
  return hit ? { ...pack, cards } : null;
}
