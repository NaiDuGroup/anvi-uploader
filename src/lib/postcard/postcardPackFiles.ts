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
import { fileNameNaturalCompare } from "@/lib/stickerSheet/stickerSheetFiles";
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
  /** «Собрать в календарь»: the pages do not all have the same number of copies. */
  | "postcard_pack_assembly_copies"
  /** «Головой вверх, как книга» without backs, or on a calendar / block. */
  | "postcard_pack_head_up"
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
  if (pack.assembly && pack.cards.some((c) => packCopies(c.copies) !== packCopies(pack.cards[0]!.copies))) return "postcard_pack_assembly_copies";
  if (pack.headUpBacks && (pack.assembly || pack.cards.every((c) => c.back == null))) return "postcard_pack_head_up";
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

/** Files of a pack shown in order lists before «Показать все». */
export const POSTCARD_PACK_LISTED_FILES = 6;

/** True for a stored sheet line that is a «Пакет файлов» (raw `businessCardLineData`). */
export function isPostcardPackLine(raw: unknown): boolean {
  return packOfLine(raw) != null;
}

function packOfLine(raw: unknown): PostcardPackData | null {
  const pack = (raw as { postcard?: { pack?: PostcardPackData } | null } | null | undefined)?.postcard?.pack;
  return pack && Array.isArray(pack.cards) ? pack : null;
}

/**
 * Files of one line in the order of its pack: set by set (as they print), the
 * fronts of the set by name («2.jpg» before «10.jpg»), then its backs. The
 * database returns rows in any order. A line without a pack keeps its files as
 * they are.
 */
export function sortPostcardPackFiles<F extends { fileUrl: string; fileName: string; paperType?: string | null }>(files: readonly F[], raw: unknown): F[] {
  const pack = packOfLine(raw);
  if (!pack) return [...files];
  const place = new Map<string, number>();
  const put = (side: "front" | "back", url: string, at: number): void => {
    const k = `${side}:${url}`;
    // A back of several sets stands with the first one.
    if (!place.has(k)) place.set(k, at);
  };
  const groups = new Map(postcardPackGroups(pack.cards).map((g, i) => [g, i]));
  for (const c of pack.cards) {
    const set = 2 * groups.get(c.group)!;
    put("front", c.front, set);
    if (c.back != null) put("back", c.back, set + 1);
  }
  const at = (f: F): number => place.get(`${f.paperType === BUSINESS_CARD_BACK_PAPER_TYPE ? "back" : "front"}:${f.fileUrl}`) ?? 2 * groups.size;
  return [...files].sort((a, b) => at(a) - at(b) || fileNameNaturalCompare(a.fileName, b.fileName) || (a.fileUrl < b.fileUrl ? -1 : 1));
}

/** All files of an order, those of its pack lines in pack order; the places of the others do not change. */
export function sortOrderPackFiles<F extends { fileUrl: string; fileName: string; paperType?: string | null; orderLineId?: string | null }>(
  files: readonly F[],
  lines: readonly { id: string; businessCardLineData?: unknown }[],
): F[] {
  const out = [...files];
  for (const line of lines) {
    if (!isPostcardPackLine(line.businessCardLineData)) continue;
    const places = out.flatMap((f, i) => (f.orderLineId === line.id ? [i] : []));
    const sorted = sortPostcardPackFiles(places.map((i) => out[i]!), line.businessCardLineData);
    places.forEach((at, i) => (out[at] = sorted[i]!));
  }
  return out;
}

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
