/**
 * Wizard state of a «Открытки и карточки» row with a «Пакет файлов»: the picked
 * (or stored) files, the cards made of them and every correction the manager
 * can make. The proposal comes from the names (`postcardPackNames.ts`), the
 * sheets and the price from the one plan (`postcardPack.ts`, `postcard.ts`).
 *
 * A file is a back when no card has it as its front. Pure: no React, no uploads.
 */
import { BUSINESS_CARD_BACK_PAPER_TYPE, BUSINESS_CARD_FRONT_PAPER_TYPE } from "@/lib/businessCard/businessCardConstants";
import { packCopies, postcardPackGroups, postcardPackPieces, type PostcardPackAssembly, type PostcardPackData } from "./postcardPack";
import { POSTCARD_PACK_MAX_COPIES, postcardPackFileCopies } from "./postcardPackFiles";
import { packStoredFileNames, readPostcardPackNames, type PackNamesFallback, type PackNamesSize, type PostcardPackNames } from "./postcardPackNames";

/** A file of the pack: picked now, already on the order, or reused from storage. */
export interface CardPackFile {
  /** Stable inside the row; cards point at files by it. */
  key: string;
  /** Own name, without the set. */
  name: string;
  /** Set (folder); "" without folders. */
  group: string;
  file?: File;
  /** Edit: the file on the order (`fileUrl` is what the stored pack names it by). */
  existing?: { id: string; fileName: string; fileUrl: string };
  /** «Повторить заказ»: stored file taken as is; `fileId` = the file of the repeated order it comes from. */
  reuse?: { fileName: string; fileUrl: string; fileId: string };
}

export interface CardPackCard {
  front: string;
  back: string | null;
  copies: number;
  group: string;
  /** Copies not read plainly from a name: shown to be checked. */
  copiesGuessed?: boolean;
  /** The back was proposed from the names: shown to be checked. */
  backGuessed?: boolean;
}

/** What the names said, for the line «Из названий: …» and its warnings. */
export type CardPackNamesInfo = Pick<
  PostcardPackNames,
  "size" | "sizesDiffer" | "gsm" | "twoSidedNamed" | "totalPieces" | "sheetsOfEach" | "fromNotes"
> & {
  /** Crease lines read from the names (0 = none). */
  creaseLines?: number;
  /** The archive was split by size: every size it holds, this row's among them. */
  splitSizes?: PackNamesSize[];
  /** A CD inlay with its front is in the archive: why `exactSize` / `headUpBacks` were switched on. */
  inlay?: true;
};

export interface CardPackDraft {
  /** Print order: set by set, natural name order. */
  files: CardPackFile[];
  cards: CardPackCard[];
  separateSets: boolean;
  /** «Собрать в календарь / блок»: the cards are the leaves, in order, all with the same copies (the number of books). */
  assembly?: PostcardPackAssembly;
  /** «Точный размер, не ужимать». */
  exactSize?: true;
  /** «Головой вверх, как книга»; sent only while the pack is two-sided and not a calendar / block. */
  headUpBacks?: true;
  /** Fresh picks only. */
  names?: CardPackNamesInfo;
  /** The paper was chosen by hand: nothing more to say about its weight. */
  paperChosen?: boolean;
  /** Where the backs still to be checked came from. */
  backsFrom?: "names" | "order";
  /** «Все файлы — лица»: the row as it was before, for «Вернуть обороты». */
  beforeAllFronts?: CardPackDraft;
  /** «Повторить заказ»: files gone from storage (their designs are not in the row). */
  missingFiles?: string[];
}

export interface CardPackPick {
  file: File;
  /** Path inside the archive / picked folder. */
  path: string;
  archive: string | null;
}

/** Picked files → the row, as the names propose it. `part`: they are one size of the split pick `all`. */
export function cardPackFromPicks(
  picks: readonly CardPackPick[],
  fallback: PackNamesFallback = {},
  part: { size: PackNamesSize; all: readonly CardPackPick[] } | null = null,
): { draft: CardPackDraft; names: PostcardPackNames } {
  const names = readPostcardPackNames(picks, fallback, part);
  const keyOf = (i: number) => `f${i}`;
  return {
    names,
    draft: {
      files: names.order.map((i) => ({ key: keyOf(i), name: picks[i]!.file.name, group: names.groups[i]!, file: picks[i]!.file })),
      cards: names.cards.map((c) => ({
        front: keyOf(c.front),
        back: c.back == null ? null : keyOf(c.back),
        copies: c.copies,
        group: c.group,
        ...(c.copiesGuessed ? { copiesGuessed: true } : {}),
        ...(c.back != null ? { backGuessed: true } : {}),
      })),
      separateSets: true,
      ...(names.backMode !== "none" ? { backsFrom: "names" as const } : {}),
      names: {
        size: names.size,
        sizesDiffer: names.sizesDiffer,
        gsm: names.gsm,
        twoSidedNamed: names.twoSidedNamed,
        totalPieces: names.totalPieces,
        sheetsOfEach: names.sheetsOfEach,
        fromNotes: names.fromNotes,
      },
    },
  };
}

/** «001 - 1.jpg» of set «001» → «1.jpg» (the set is shown on its own). */
function ownName(fileName: string, group: string): string {
  const prefix = `${group.replace(/[/\\]+/g, " - ").replace(/\s+/g, " ").trim()} - `;
  return group && fileName.startsWith(prefix) && fileName.length > prefix.length ? fileName.slice(prefix.length) : fileName;
}

/**
 * A stored pack back into the row: edit (`reuse` absent) or «Повторить заказ»
 * (`reuse[fileId]` = what is still in storage, null = gone). A design whose
 * front is gone leaves the row and is named in `missingFiles`; a gone back too.
 */
export function cardPackFromStored(
  pack: PostcardPackData,
  files: readonly { id: string; fileName: string; fileUrl?: string }[],
  reuse?: Readonly<Record<string, { fileName: string; fileUrl: string } | null>> | null,
): CardPackDraft {
  const byUrl = new Map(files.flatMap((f) => (f.fileUrl ? [[f.fileUrl, f] as const] : [])));
  const out: CardPackFile[] = [];
  const known = new Map<string, string | null>();
  const missing: string[] = [];
  const keyFor = (url: string, group: string): string | null => {
    const seen = known.get(url);
    if (seen !== undefined) return seen;
    const f = byUrl.get(url);
    const stored = f && reuse ? (reuse[f.id] ?? null) : null;
    if (!f || (reuse && !stored)) {
      known.set(url, null);
      missing.push(f ? ownName(f.fileName, group) : (url.split("/").pop() ?? url));
      return null;
    }
    out.push({
      key: f.id,
      name: ownName(f.fileName, group),
      group,
      ...(stored ? { reuse: { fileName: stored.fileName, fileUrl: stored.fileUrl, fileId: f.id } } : { existing: { id: f.id, fileName: f.fileName, fileUrl: url } }),
    });
    known.set(url, f.id);
    return f.id;
  };
  const cards = pack.cards.flatMap((c): CardPackCard[] => {
    const back = c.back == null ? null : keyFor(c.back, c.group);
    const front = keyFor(c.front, c.group);
    return front ? [{ front, back, copies: packCopies(c.copies), group: c.group }] : [];
  });
  return {
    files: out,
    cards,
    separateSets: pack.separateSets,
    ...(pack.assembly ? { assembly: pack.assembly } : {}),
    ...(pack.exactSize ? { exactSize: true } : {}),
    ...(pack.headUpBacks ? { headUpBacks: true } : {}),
    ...(missing.length > 0 ? { missingFiles: missing } : {}),
  };
}

// ── What the row holds ──────────────────────────────────────────────────────

const dataCache = new WeakMap<CardPackDraft, PostcardPackData>();

/** The pack with file keys in place of URLs: enough for the sheet plan and the price. */
export function cardPackData(d: CardPackDraft): PostcardPackData {
  let data = dataCache.get(d);
  if (!data) {
    data = packDataWith(d, (key) => key);
    dataCache.set(d, data);
  }
  return data;
}

function packDataWith(d: CardPackDraft, urlOf: (key: string) => string): PostcardPackData {
  return {
    separateSets: d.separateSets,
    cards: d.cards.map((c) => ({
      front: urlOf(c.front),
      back: c.back == null ? null : urlOf(c.back),
      copies: packCopies(c.copies),
      group: c.group,
    })),
    ...(d.assembly ? { assembly: d.assembly } : {}),
    ...(d.exactSize ? { exactSize: true as const } : {}),
    ...(d.headUpBacks && canTurnCardPackBacks(d) ? { headUpBacks: true as const } : {}),
  };
}

/** Loose cards with backs: which way the back turns is a choice (a calendar / block has its own way). */
export function canTurnCardPackBacks(d: CardPackDraft): boolean {
  return !d.assembly && cardPackSides(d) === "two";
}

export function cardPackPieces(d: CardPackDraft): number {
  return postcardPackPieces(d.cards);
}

export function cardPackSides(d: CardPackDraft): "one" | "two" {
  return d.cards.some((c) => c.back != null) ? "two" : "one";
}

export function cardPackGroups(d: CardPackDraft): string[] {
  return postcardPackGroups(d.cards);
}

/** Files no card has as its front. */
export function cardPackBackFiles(d: CardPackDraft): CardPackFile[] {
  const fronts = new Set(d.cards.map((c) => c.front));
  return d.files.filter((f) => !fronts.has(f.key));
}

/** Backs no card uses: they are not sent with the order. */
export function cardPackUnusedFiles(d: CardPackDraft): CardPackFile[] {
  const used = new Set(d.cards.map((c) => c.back));
  return cardPackBackFiles(d).filter((f) => !used.has(f.key));
}

/**
 * More than half of the files would be left out of the order: the names were
 * misread (prod #12543: 1 card of 201 files), so the row is not let through.
 * 0 = fine, else how many files.
 */
export function cardPackMostlyUnused(d: CardPackDraft): number {
  const n = cardPackUnusedFiles(d).length;
  return n * 2 > d.files.length ? n : 0;
}

/** «Убрать неиспользуемые»: the backs no card uses leave the row. */
export function removeUnusedCardPackFiles(d: CardPackDraft): CardPackDraft {
  const unused = new Set(cardPackUnusedFiles(d).map((f) => f.key));
  return unused.size === 0 ? d : { ...d, files: d.files.filter((f) => !unused.has(f.key)), beforeAllFronts: undefined };
}

/** Every set can be split into front, back, front, back… */
export function canSplitCardPack(d: CardPackDraft): boolean {
  if (d.cards.length < 2 || d.cards.some((c) => c.back != null)) return false;
  return cardPackGroups(d).every((g) => d.cards.filter((c) => c.group === g).length % 2 === 0);
}

// ── Corrections ─────────────────────────────────────────────────────────────

function mapCards(d: CardPackDraft, fn: (c: CardPackCard, i: number) => CardPackCard): CardPackDraft {
  return { ...d, cards: d.cards.map(fn) };
}

/**
 * Cards whose back is in `keys` lose it. Where one front is on several cards
 * the back IS the design (numbered cards): such a card goes with its back, and
 * one of them stays with a blank back only when nothing else has that front.
 */
function cardsWithoutBacks(cards: readonly CardPackCard[], keys: ReadonlySet<string>): CardPackCard[] {
  const loses = (c: CardPackCard): boolean => c.back != null && keys.has(c.back);
  const kept = new Set(cards.filter((c) => !loses(c)).map((c) => c.front));
  return cards.flatMap((c) => {
    if (!loses(c)) return [c];
    if (kept.has(c.front)) return [];
    kept.add(c.front);
    return [{ ...c, back: null, backGuessed: undefined }];
  });
}

/** Which cards an action is for: one by index, a whole set, or all. */
export type CardPackScope = { index: number } | { group: string } | "all";

function inScope(scope: CardPackScope, c: CardPackCard, i: number): boolean {
  return scope === "all" || ("index" in scope ? scope.index === i : scope.group === c.group);
}

/** A calendar / block has one number for all its leaves, whatever the scope. */
export function setCardPackCopies(d: CardPackDraft, where: CardPackScope, copies: number): CardPackDraft {
  if (!Number.isInteger(copies) || copies < 1) return d;
  const scope = d.assembly ? "all" : where;
  const n = Math.min(copies, POSTCARD_PACK_MAX_COPIES);
  return mapCards(d, (c, i) => (inScope(scope, c, i) ? { ...c, copies: n, copiesGuessed: undefined } : c));
}

/**
 * «Собрать в календарь / блок» on (or changed) / off (null). Turned on, every
 * leaf gets the copies of the first; when they were not all the same, or only
 * guessed, the number is shown to be checked.
 */
export function setCardPackAssembly(d: CardPackDraft, assembly: PostcardPackAssembly | null): CardPackDraft {
  if (!assembly) {
    const { assembly: _off, ...rest } = d;
    void _off;
    return rest;
  }
  const first = d.cards[0];
  if (d.assembly || !first) return { ...d, assembly };
  const checked = d.cards.every((c) => c.copies === first.copies && !c.copiesGuessed);
  return mapCards({ ...d, assembly, separateSets: true }, (c) => ({ ...c, copies: first.copies, copiesGuessed: checked ? undefined : true }));
}

/** «Точный размер, не ужимать» on / off. */
export function setCardPackExactSize(d: CardPackDraft, on: boolean): CardPackDraft {
  return { ...d, exactSize: on ? true : undefined };
}

/** «Головой вверх, как книга» / «Через верх». */
export function setCardPackHeadUpBacks(d: CardPackDraft, on: boolean): CardPackDraft {
  return { ...d, headUpBacks: on ? true : undefined };
}

/** A CD inlay in the archive: its rows print at the exact size, the two-sided ones head up; the row says so. */
export function presetCardPackForInlay(d: CardPackDraft): CardPackDraft {
  const next = setCardPackExactSize({ ...d, names: d.names && { ...d.names, inlay: true } }, true);
  return canTurnCardPackBacks(next) ? setCardPackHeadUpBacks(next, true) : next;
}

/** `back` null = blank back; a file that is a front is refused. */
export function setCardPackBack(d: CardPackDraft, scope: CardPackScope, back: string | null): CardPackDraft {
  if (back != null && !cardPackBackFiles(d).some((f) => f.key === back)) return d;
  return { ...mapCards(d, (c, i) => (inScope(scope, c, i) ? { ...c, back, backGuessed: undefined } : c)), beforeAllFronts: undefined };
}

/** «Этот файл — оборот»: the design leaves the cards and becomes the back of the cards of its set that have none. */
export function cardPackFrontToBack(d: CardPackDraft, index: number): CardPackDraft {
  const card = d.cards[index];
  if (!card || d.cards.length < 2) return d;
  const cards = d.cards.filter((c) => c.front !== card.front);
  if (cards.length === 0) return d;
  return {
    ...d,
    beforeAllFronts: undefined,
    cards: cards.map((c) => (c.group === card.group && c.back == null ? { ...c, back: card.front } : c)),
  };
}

/** «Это лицо»: a back becomes a design of its set; cards that had it lose their back. */
export function cardPackBackToFront(d: CardPackDraft, key: string): CardPackDraft {
  const file = cardPackBackFiles(d).find((f) => f.key === key);
  if (!file) return d;
  const cards = cardsWithoutBacks(d.cards, new Set([key]));
  const at = new Map(d.files.map((f, i) => [f.key, i]));
  const mates = cards.filter((c) => c.group === file.group);
  // The back of one card of a common front is that design: its own copies.
  const own = d.cards.filter((c) => c.back === key);
  const design = own.length === 1 && d.cards.some((c) => c !== own[0] && c.front === own[0]!.front) ? own[0] : undefined;
  const copies = (d.assembly ? cards[0] : (design ?? mates[0]))?.copies ?? 1;
  const card: CardPackCard = { front: key, back: null, copies, group: file.group, copiesGuessed: true };
  // In the set, before the first card of a later file.
  let pos = cards.findIndex((c) => c.group === file.group && at.get(c.front)! > at.get(key)!);
  if (pos === -1) pos = cards.reduce((last, c, i) => (c.group === file.group ? i + 1 : last), cards.length);
  return { ...d, cards: [...cards.slice(0, pos), card, ...cards.slice(pos)] };
}

/** «Разбить по порядку»: in every set front, back, front, back… Sets with an odd count stay as they are. */
export function splitCardPackByOrder(d: CardPackDraft): CardPackDraft {
  const cards = cardPackGroups(d).flatMap((g) => {
    const list = d.cards.filter((c) => c.group === g);
    if (list.length % 2 !== 0 || list.some((c) => c.back != null)) return list;
    return list.flatMap((c, i) => (i % 2 === 0 ? [{ ...c, back: list[i + 1]!.front, backGuessed: true }] : []));
  });
  return { ...d, cards, backsFrom: "order", beforeAllFronts: undefined };
}

/** «Всё верно»: the proposed copies and backs are checked. */
export function confirmCardPack(d: CardPackDraft): CardPackDraft {
  return mapCards(d, (c) => (c.copiesGuessed || c.backGuessed ? { ...c, copiesGuessed: undefined, backGuessed: undefined } : c));
}

/** «Убрать обороты: все файлы — лица» ({@link restoreCardPackBacks} is the way back). */
export function cardPackAllFronts(d: CardPackDraft): CardPackDraft {
  const next = cardPackBackFiles(d).reduce((acc, f) => cardPackBackToFront(acc, f.key), d);
  return next === d ? d : { ...next, beforeAllFronts: { ...d, beforeAllFronts: undefined } };
}

/** «Вернуть обороты»: the backs of before «все файлы — лица»; copies typed and files removed since then stay so. */
export function restoreCardPackBacks(d: CardPackDraft): CardPackDraft {
  const before = d.beforeAllFronts;
  if (!before) return d;
  const now = new Map(d.cards.map((c) => [c.front, c]));
  const times = new Map<string, number>();
  for (const c of before.cards) times.set(c.front, (times.get(c.front) ?? 0) + 1);
  const cards = before.cards.flatMap((c): CardPackCard[] => {
    // One front on several cards: the back is the design, its copies were typed on it.
    const design = times.get(c.front)! > 1 && c.back != null;
    const same = now.has(c.front) ? now.get(design ? c.back! : c.front) : undefined;
    if (!same) return [];
    return [{ ...c, back: c.back != null && now.has(c.back) ? c.back : null, copies: same.copies, copiesGuessed: same.copiesGuessed }];
  });
  if (cards.length === 0) return d;
  return { ...d, cards, backsFrom: before.backsFrom, beforeAllFronts: undefined };
}

/** The design leaves the row; its back stays in the list of backs (goes too when the front is common: there the back is the design). */
export function removeCardPackCard(d: CardPackDraft, index: number): CardPackDraft {
  const card = d.cards[index];
  if (!card || d.cards.length < 2) return d;
  const cards = d.cards.filter((_, i) => i !== index);
  const stillUsed = cards.some((c) => c.front === card.front || c.back === card.front);
  const commonFront = cards.some((c) => c.front === card.front);
  const gone = !stillUsed ? card.front : commonFront && !cards.some((c) => c.back === card.back || c.front === card.back) ? card.back : null;
  return { ...d, cards, files: gone == null ? d.files : d.files.filter((f) => f.key !== gone) };
}

/**
 * «Убрать эти файлы»: designs with a bad front leave, bad backs leave their
 * cards; a back only the removed designs had goes with them. Unchanged when no
 * design would be left.
 */
export function removeCardPackFiles(d: CardPackDraft, keys: ReadonlySet<string>): CardPackDraft {
  const cards = cardsWithoutBacks(d.cards.filter((c) => !keys.has(c.front)), keys);
  if (cards.length === 0) return d;
  const had = new Set(d.cards.flatMap((c) => (c.back == null ? [] : [c.back])));
  const kept = new Set(cards.flatMap((c) => (c.back == null ? [c.front] : [c.front, c.back])));
  return { ...d, cards, files: d.files.filter((f) => !keys.has(f.key) && (kept.has(f.key) || !had.has(f.key))), beforeAllFronts: undefined };
}

/** An unused back is thrown out of the row. */
export function removeCardPackBack(d: CardPackDraft, key: string): CardPackDraft {
  if (!cardPackBackFiles(d).some((f) => f.key === key)) return d;
  return {
    ...d,
    files: d.files.filter((f) => f.key !== key),
    cards: cardsWithoutBacks(d.cards, new Set([key])),
  };
}

// ── Order line ──────────────────────────────────────────────────────────────

export type CardPackLineFile =
  | { fileName: string; fileUrl: string; copies: number; color: "color"; paperType: string }
  | { fileId: string; copies: number; paperType: string };

/** Files that must be uploaded before the line is sent (only those the cards use). */
export function cardPackUploads(d: CardPackDraft): { key: string; file: File }[] {
  const used = new Set(d.cards.flatMap((c) => (c.back == null ? [c.front] : [c.front, c.back])));
  return d.files.flatMap((f) => (used.has(f.key) && f.file ? [{ key: f.key, file: f.file }] : []));
}

/**
 * The line's files and its pack: every distinct front and back once, with the
 * copies of the cards it is printed on; `uploaded` = key → stored URL.
 */
export function cardPackLine(
  d: CardPackDraft,
  uploaded: ReadonlyMap<string, string>,
): { pack: PostcardPackData; files: CardPackLineFile[] } {
  const byKey = new Map(d.files.map((f) => [f.key, f]));
  const urlOf = (key: string): string => {
    const f = byKey.get(key);
    const url = f?.existing?.fileUrl ?? f?.reuse?.fileUrl ?? uploaded.get(key);
    if (!url) throw new Error("Missing file");
    return url;
  };
  const storedName = new Map(packStoredFileNames(d.files).map((n, i) => [d.files[i]!.key, n]));
  const { fronts, backs } = postcardPackFileCopies(cardPackData(d));
  const lineFile = (key: string, copies: number, paperType: string): CardPackLineFile => {
    const f = byKey.get(key)!;
    if (f.existing) return { fileId: f.existing.id, copies, paperType };
    return { fileName: storedName.get(key) ?? f.name, fileUrl: urlOf(key), copies, color: "color", paperType };
  };
  return {
    pack: packDataWith(d, urlOf),
    files: [
      ...[...fronts].map(([key, copies]) => lineFile(key, copies, BUSINESS_CARD_FRONT_PAPER_TYPE)),
      ...[...backs].map(([key, copies]) => lineFile(key, copies, BUSINESS_CARD_BACK_PAPER_TYPE)),
    ],
  };
}
