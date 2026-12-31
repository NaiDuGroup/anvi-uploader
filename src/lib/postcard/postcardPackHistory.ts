/**
 * What an order edit changed inside a postcard «Пакет файлов», for the order
 * history: totals may stay the same while the backs, copies or sets move, and
 * a pack of 300 designs must read as one short sentence. Pure; stored in
 * `OrderLog.metadata.changes` (`orderEditDiff.ts`).
 */

import { postcardAssemblyFacts, type PostcardAssemblyFacts, type PostcardPackData } from "./postcardPack";

/** A pack as the history compares it: the cards with the name of their front file (of the back, when several cards share the front). */
export interface PostcardPackSnapshot {
  separateSets: boolean;
  assembly?: PostcardPackData["assembly"];
  exactSize?: true;
  headUpBacks?: true;
  cards: { front: string; back: string | null; copies: number; group: string; name: string }[];
}

/** Names listed one by one; more are only counted. */
const NAMED = 3;

export interface PostcardPackChange {
  /** The line became a pack of so many designs / is no longer one. */
  became?: number;
  ended?: true;
  /** `names` only when there are few. */
  added?: { count: number; names?: string[] };
  removed?: { count: number; names?: string[] };
  /** Designs with another back (or now without one). */
  backs?: number;
  /** Copies per design: `set` null = every design of the pack. */
  setCopies?: { set: string | null; from: number; to: number }[];
  copies?: { name: string; from: number; to: number }[];
  /** Further designs with other copies, only counted. */
  moreCopies?: number;
  renamed?: { from: string; to: string }[];
  /** Designs moved to another set. */
  regrouped?: number;
  /** Sets together on the sheets (true) / each on its own. */
  mixed?: boolean;
  reordered?: true;
  /** «Собрать в календарь / блок»: what it is now (books, leaves, spiral); null = loose cards again. */
  assembly?: PostcardAssemblyFacts | null;
  /** «Точный размер, не ужимать» switched on / off. */
  exactSize?: boolean;
  /** Backs head up as in a book (true) / turned over the top (false). */
  headUpBacks?: boolean;
}

export function postcardPackSnapshot(
  pack: PostcardPackData,
  files: readonly { fileUrl: string; fileName: string }[],
): PostcardPackSnapshot {
  const names = new Map(files.map((f) => [f.fileUrl, f.fileName]));
  const times = new Map<string, number>();
  for (const c of pack.cards) times.set(c.front, (times.get(c.front) ?? 0) + 1);
  const designOf = (c: PostcardPackData["cards"][number]): string => (times.get(c.front)! > 1 && c.back != null ? c.back : c.front);
  return {
    separateSets: pack.separateSets,
    ...(pack.assembly ? { assembly: pack.assembly } : {}),
    ...(pack.exactSize ? { exactSize: true as const } : {}),
    ...(pack.headUpBacks ? { headUpBacks: true as const } : {}),
    cards: pack.cards.map((c) => ({ ...c, name: names.get(designOf(c)) ?? "" })),
  };
}

type Card = PostcardPackSnapshot["cards"][number];

/** Cards of both packs paired by their front file (one front may print on several cards: the closest one). */
function pairCards(before: readonly Card[], after: readonly Card[]): { pairs: [Card, Card][]; removed: Card[]; added: Card[] } {
  const left = after.map((card, index) => ({ card, index }));
  const partner = new Map<Card, { card: Card; index: number }>();
  const like: ((b: Card, a: Card) => boolean)[] = [
    (b, a) => b.back === a.back && b.group === a.group,
    (b, a) => b.group === a.group,
    (b, a) => b.back === a.back,
    () => true,
  ];
  for (const same of like) {
    for (const b of before) {
      if (partner.has(b)) continue;
      const i = left.findIndex((x) => x.card.front === b.front && same(b, x.card));
      if (i >= 0) partner.set(b, left.splice(i, 1)[0]!);
    }
  }
  return {
    pairs: before.flatMap((b): [Card, Card][] => (partner.has(b) ? [[b, partner.get(b)!.card]] : [])),
    removed: before.filter((b) => !partner.has(b)),
    added: left.map((x) => x.card),
  };
}

const counted = (cards: readonly Card[]): { count: number; names?: string[] } => ({
  count: cards.length,
  ...(cards.length <= NAMED && cards.every((c) => c.name) ? { names: cards.map((c) => c.name) } : {}),
});

/** The one from → to all these cards share; null when they differ or nothing changed. */
function sharedCopies(pairs: readonly [Card, Card][]): { from: number; to: number } | null {
  const first = pairs[0];
  if (!first || first[0].copies === first[1].copies) return null;
  const [from, to] = [first[0].copies, first[1].copies];
  return pairs.every(([b, a]) => b.copies === from && a.copies === to) ? { from, to } : null;
}

function copiesChange(pairs: readonly [Card, Card][]): Pick<PostcardPackChange, "setCopies" | "copies" | "moreCopies"> {
  if (pairs.length > 1) {
    const all = sharedCopies(pairs);
    if (all) return { setCopies: [{ set: null, ...all }] };
  }
  const setCopies: NonNullable<PostcardPackChange["setCopies"]> = [];
  const single: { name: string; from: number; to: number }[] = [];
  for (const group of new Set(pairs.map(([, a]) => a.group))) {
    const own = pairs.filter(([, a]) => a.group === group);
    const shared = group && own.length > 1 ? sharedCopies(own) : null;
    if (shared) setCopies.push({ set: group, ...shared });
    else for (const [b, a] of own) if (b.copies !== a.copies) single.push({ name: a.name, from: b.copies, to: a.copies });
  }
  const named = single.length <= NAMED ? single : [];
  return {
    ...(setCopies.length ? { setCopies } : {}),
    ...(named.length ? { copies: named } : {}),
    ...(single.length > named.length ? { moreCopies: single.length } : {}),
  };
}

/** Null when the pack is the same (or neither side is a pack). */
export function diffPostcardPack(
  before: PostcardPackSnapshot | null | undefined,
  after: PostcardPackSnapshot | null | undefined,
): PostcardPackChange | null {
  if (!before && !after) return null;
  const book = after ? postcardAssemblyFacts(after) : null;
  if (!before) {
    return {
      became: after!.cards.length,
      ...(book ? { assembly: book } : {}),
      ...(after!.exactSize ? { exactSize: true } : {}),
      ...(after!.headUpBacks ? { headUpBacks: true } : {}),
    };
  }
  if (!after) return { ended: true };
  const rebuilt = JSON.stringify(postcardAssemblyFacts(before)) !== JSON.stringify(book);
  const { pairs, removed, added } = pairCards(before.cards, after.cards);
  const backs = pairs.filter(([b, a]) => b.back !== a.back).length;

  // A set whose every design went to one name that did not exist before was renamed, not regrouped.
  const oldNames = new Set(before.cards.map((c) => c.group));
  const newNames = new Set(after.cards.map((c) => c.group));
  const renamed: { from: string; to: string }[] = [];
  for (const from of oldNames) {
    const to = new Set(pairs.filter(([b]) => b.group === from).map(([, a]) => a.group));
    const only = [...to][0];
    if (to.size === 1 && only !== from && !newNames.has(from) && !oldNames.has(only!) && !renamed.some((r) => r.to === only)) renamed.push({ from, to: only! });
  }
  const regrouped = pairs.filter(([b, a]) => b.group !== a.group && !renamed.some((r) => r.from === b.group && r.to === a.group)).length;

  const order = new Map(after.cards.map((c, i) => [c, i]));
  const reordered = pairs.some(([, a], i) => i > 0 && order.get(a)! < order.get(pairs[i - 1]![1])!);
  const change: PostcardPackChange = {
    ...(added.length ? { added: counted(added) } : {}),
    ...(removed.length ? { removed: counted(removed) } : {}),
    ...(backs ? { backs } : {}),
    // Copies of a calendar are the calendars themselves: told by `assembly`.
    ...(book ? {} : copiesChange(pairs)),
    ...(renamed.length ? { renamed } : {}),
    ...(regrouped ? { regrouped } : {}),
    // One set on the sheets either way: the switch changes nothing anyone would see.
    ...(before.separateSets !== after.separateSets && newNames.size > 1 && !book ? { mixed: !after.separateSets } : {}),
    ...(rebuilt ? { assembly: book } : {}),
    ...((before.exactSize ?? false) !== (after.exactSize ?? false) ? { exactSize: after.exactSize ?? false } : {}),
    // Without backs, or in a calendar, there is nothing to turn.
    ...((before.headUpBacks ?? false) !== (after.headUpBacks ?? false) && !book && after.cards.some((c) => c.back != null)
      ? { headUpBacks: after.headUpBacks ?? false }
      : {}),
  };
  if (Object.keys(change).length > 0) return change;
  return reordered ? { reordered: true } : null;
}
