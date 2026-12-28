/**
 * «What changed» of one order edit for the history drawer: the stored
 * `OrderEditChange[]` as labelled blocks «Добавлено / Удалено / Изменено», one
 * row per change, in whole words. Pure, client-safe.
 *
 * Entries saved before 2026-12-21 lack positions, file names, option values and
 * notes text: what is missing is left out, never guessed.
 */
import type { PostcardAssemblyFacts } from "@/lib/postcard/postcardPack";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { lineTypeKey, lineTypeLabel } from "@/lib/productTypeIcons";
import type { FileSide, LineParamKey, OrderEditChange, OrderEditChangeKind } from "@/lib/orderEditDiff";

type T = TranslationDictionary;

export interface HistoryChangeSub {
  text: string;
  /** Secondary (file names): smaller and paler. */
  minor?: true;
}

export interface HistoryChangeRow {
  /** «Открытки и карточки», «Цена». */
  title: string;
  /** Pale text after the title: which product / position. */
  note: string | null;
  /** Said on the title's own line: «4 позиции по 4 шт», «была 340 лей → стала 380 лей». */
  value: string | null;
  subs: HistoryChangeSub[];
}

export interface HistoryChangeBlock {
  kind: "added" | "removed" | "changed";
  label: string;
  rows: HistoryChangeRow[];
}

type LineChange = Extract<OrderEditChange, { type: string }>;
type LineListChange = Extract<OrderEditChange, { kind: "line_added" | "line_removed" }>;
type Of<K extends OrderEditChangeKind> = Extract<OrderEditChange, { kind: K }>;

/** Rows shown before «и ещё N». */
const MAX_FILES = 6;
const MAX_POSITIONS = 6;
/** Renamed sets of a pack told one by one; more are counted. */
const MAX_RENAMED_SETS = 3;

const CYRILLIC = /[\u0400-\u04FF]/;

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : []);
const records = <R>(v: readonly R[] | undefined): R[] =>
  Array.isArray(v) ? (v as R[]).filter((x) => x != null && typeof x === "object") : [];

// ─── Line names ───────────────────────────────────────────────────────────────

/** Method words at the start of a board name that the type label already says. */
const TYPE_PREFIX: Record<string, string> = { dtf_apparel: "DTF", uv_print: "UV", sublimation_print: "Сублимация" };

/** Parts of a stored board name («A4+ 105gr · 2 стороны»), without what the type label repeats. */
function nameParts(name: unknown, type: string): string[] {
  // «mixed» = files of several formats: no word for it, the files tell.
  const parts = (text(name) ?? "").split(" · ").map((p) => p.trim()).filter((p) => p && p !== "—" && p !== "mixed");
  return parts[0] === TYPE_PREFIX[type] ? parts.slice(1) : parts;
}

/** A board text in this language; null when it exists only in Russian. */
function localized(part: string, t: T): string | null {
  const known = t.orderHistory.change.nameParts[part];
  if (known) return known;
  // «10×15 см»: a size reads in every language.
  if (/^[\d.,×]+ см$/.test(part) && !t.orderHistory.cyrillicLineNames) return part.replace(" см", " cm");
  return t.orderHistory.cyrillicLineNames || !CYRILLIC.test(part) ? part : null;
}

function joinParts(parts: readonly string[], t: T): string | null {
  const shown = parts.map((p) => localized(p, t)).filter((p): p is string => p != null);
  return shown.length > 0 ? shown.join(" · ") : null;
}

/** «Фотомагниты · 10×15 см · мат»: a paper line that is a product of its own. */
const MAGNET_PREFIX = "Фотомагниты";
const isMagnetName = (name: unknown): boolean => text(name)?.startsWith(`${MAGNET_PREFIX} · `) === true;

function typeTitle(name: unknown, type: unknown, t: T): string {
  const raw = typeof type === "string" ? type : "";
  if (raw === "uv_print" && text(name) === "UV-DTF · наклейки") return lineTypeLabel("uv_dtf", t);
  if (raw === "paper_print" && isMagnetName(name)) return t.photoMagnet.title;
  const key = lineTypeKey(raw);
  return key ? lineTypeLabel(key, t) : t.orderHistory.change.otherLine;
}

/** What the type title does not say about the line, null when nothing. */
function lineDetail(c: { name: string | null; type: string }, t: T): string | null {
  if (text(c.name) === "UV-DTF · наклейки") return null;
  const parts = nameParts(c.name, c.type);
  return joinParts(isMagnetName(c.name) ? parts.slice(1) : parts, t);
}

/** «Печать на бумаге, A4». */
export function lineInWords(c: { name: string | null; type: string }, t: T): string {
  return [typeTitle(c.name, c.type, t), lineDetail(c, t)].filter(Boolean).join(", ");
}

// ─── Added / removed lines ────────────────────────────────────────────────────

function fileList(names: readonly string[], more: number, t: T): string {
  const shown = names.slice(0, MAX_FILES);
  const left = names.length - shown.length + more;
  return [...shown, ...(left > 0 ? [t.orderHistory.nameHintMore(left)] : [])].join(", ");
}

const filesOf = (c: LineListChange) => ({ names: texts(c.files), more: num(c.filesMore) ?? 0 });

function lineListRows(list: readonly LineListChange[], t: T): HistoryChangeRow[] {
  const h = t.orderHistory;
  const groups = new Map<string, LineListChange[]>();
  for (const c of list) {
    const key = JSON.stringify([c.type, c.name, num(c.qty)]);
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return [...groups.values()].map((lines) => {
    const first = lines[0]!;
    const qtyNum = num(first.qty);
    const qty = qtyNum == null ? null : h.pcs(qtyNum);
    const positions = lines.map((c) => num(c.pos)).filter((p): p is number => p != null);
    const allPlaced = positions.length === lines.length;
    // Several alike with their own files: say which position got which.
    const perPosition = lines.length > 1 && allPlaced && lines.every((c) => filesOf(c).names.length > 0);
    const detail = lineDetail(first, t);
    const subs: HistoryChangeSub[] = detail ? [{ text: detail }] : [];
    if (perPosition) {
      for (const c of lines.slice(0, MAX_POSITIONS)) {
        const f = filesOf(c);
        subs.push({ text: h.change.positionFiles(num(c.pos)!, fileList(f.names, f.more, t)), minor: true });
      }
      if (lines.length > MAX_POSITIONS) subs.push({ text: h.nameHintMore(lines.length - MAX_POSITIONS), minor: true });
    } else {
      const names = lines.flatMap((c) => filesOf(c).names);
      const more = lines.reduce((s, c) => s + filesOf(c).more, 0);
      if (names.length > 0) subs.push({ text: h.change.files(fileList(names, more, t)), minor: true });
    }
    return {
      title: typeTitle(first.name, first.type, t),
      note: allPlaced && !perPosition ? h.change.positions(positions) : null,
      value: lines.length > 1 ? h.change.lineCount(lines.length, qty) : qty,
      subs,
    };
  });
}

// ─── Changes of a kept line ───────────────────────────────────────────────────

/** The order `diffOrderEdit` writes the changes of one line in. */
const LINE_KIND_ORDER: readonly OrderEditChangeKind[] = [
  "line_product",
  "line_qty",
  "line_sides",
  "line_canvas_edge",
  "line_files",
  "line_pack",
  "line_options",
];

/**
 * Changes of one line under one title. New entries say the position. Older ones
 * only have the name: neighbours are put together unless the same name shows up
 * as two different lines in this entry — then every change stands on its own.
 */
function groupByLine(list: readonly LineChange[]): LineChange[][] {
  const rank = (c: LineChange) => LINE_KIND_ORDER.indexOf(c.kind);
  const key = (c: LineChange) => JSON.stringify([c.type, c.name, num(c.pos)]);
  const continues = (prev: LineChange | undefined, c: LineChange) =>
    prev != null && key(prev) === key(c) && rank(c) > rank(prev);
  const starts = new Map<string, number>();
  list.forEach((c, i) => {
    if (!continues(list[i - 1], c)) starts.set(key(c), (starts.get(key(c)) ?? 0) + 1);
  });
  const groups: LineChange[][] = [];
  list.forEach((c, i) => {
    if (continues(list[i - 1], c) && starts.get(key(c)) === 1) groups[groups.length - 1]!.push(c);
    else groups.push([c]);
  });
  return groups;
}

function productText(c: Of<"line_product">, t: T): string {
  const h = t.orderHistory.change;
  const fromType = text(c.fromType);
  if (fromType && fromType !== c.type) {
    return h.was(lineInWords({ name: c.fromName, type: fromType }, t), lineInWords(c, t));
  }
  const from = nameParts(c.fromName, c.type);
  const to = nameParts(c.name, c.type);
  if (from.length === 0 || to.length === 0) return h.productChanged;
  // «A4+ 105gr · 2 стороны → A4+ 150gr · 2 стороны»: only the paper changed, say only the paper.
  const alike = from.length === to.length ? from.filter((p) => to.includes(p)) : [];
  const own = (parts: string[]) => parts.filter((p) => !alike.includes(p));
  const [a, b] = [own(from), own(to)];
  // Same words on both sides, or a name this language cannot show.
  if (a.length === 0 || b.length === 0 || [...a, ...b].some((p) => localized(p, t) == null)) return h.productChanged;
  return h.was(joinParts(a, t)!, joinParts(b, t)!);
}

function filesTexts(c: Of<"line_files">, t: T): string[] {
  const h = t.orderHistory.change;
  const side = (s: FileSide | null | undefined) => (s === "front" || s === "back" ? t.sublimation.editor.sides[s] : null);
  // Entries saved before 2026-12-16 told a re-tagged file (same name) as removed + added: drop such pairs.
  const removed = texts(c.removed);
  const added = texts(c.added).filter((n) => {
    const i = removed.indexOf(n);
    if (i < 0) return true;
    removed.splice(i, 1);
    return false;
  });
  const out = [
    ...(added.length ? [h.filesAdded(added.length, fileList(added, 0, t))] : []),
    ...(removed.length ? [h.filesRemoved(removed.length, fileList(removed, 0, t))] : []),
    ...records(c.sides).flatMap((x) => (side(x.to) ? [h.fileSide(x.name, side(x.to)!)] : [])),
    ...records(c.moved).flatMap((x) => (x.from ? [h.fileMoved(x.name, lineInWords(x.from, t), side(x.side))] : [])),
    ...records(c.copies).flatMap((x) =>
      num(x.from) == null || num(x.to) == null ? [] : [h.fileCopies(x.name, String(x.from), t.orderHistory.pcs(num(x.to)!))],
    ),
  ];
  if (out.length > 0) return out;
  // Only a same-name pair of an old entry: the files stayed, nothing to tell.
  return texts(c.added).length > 0 ? [] : [h.filesChanged];
}

function isAssemblyFacts(v: unknown): v is PostcardAssemblyFacts {
  const a = v as Partial<PostcardAssemblyFacts> | null | undefined;
  return a != null && [a.books, a.titles, a.leaves?.[0], a.leaves?.[1]].every((n) => num(n) != null);
}

/** A postcard «Пакет файлов»: every kind of change is one short line, however many designs it has. */
function packTexts(c: Of<"line_pack">, t: T): string[] {
  const h = t.orderHistory.change.pack;
  const d = c.pack != null && typeof c.pack === "object" ? c.pack : {};
  const count = (v: unknown): number => Math.max(0, num(v) ?? 0);
  const named = (x: typeof d.added) => {
    const names = texts(x?.names);
    return names.length > 0 ? names.join(", ") : null;
  };
  const renamed = records(d.renamed).flatMap((r) => (typeof r.from === "string" && typeof r.to === "string" ? [r] : []));
  const copies = (x: { from: number; to: number }): [string, string] | null =>
    num(x.from) == null || num(x.to) == null ? null : [String(x.from), t.orderHistory.pcs(num(x.to)!)];
  return [
    ...(count(d.became) ? [h.became(count(d.became))] : []),
    ...(d.assembly === null ? [h.apart] : isAssemblyFacts(d.assembly) ? [t.postcardPackBoard.assembly(d.assembly)] : []),
    ...(d.ended === true ? [h.ended] : []),
    ...(count(d.added?.count) ? [h.added(count(d.added!.count), named(d.added))] : []),
    ...(count(d.removed?.count) ? [h.removed(count(d.removed!.count), named(d.removed))] : []),
    ...(count(d.backs) ? [h.backs(count(d.backs))] : []),
    ...records(d.setCopies).flatMap((x) => {
      const n = copies(x);
      return n ? [h.setCopies(text(x.set), n[0], n[1])] : [];
    }),
    ...records(d.copies).flatMap((x) => {
      const n = copies(x);
      return n ? [t.orderHistory.change.fileCopies(x.name, n[0], n[1])] : [];
    }),
    ...(count(d.moreCopies) ? [h.moreCopies(count(d.moreCopies))] : []),
    ...(renamed.length > MAX_RENAMED_SETS ? [h.renamedMany(renamed.length)] : renamed.map((r) => h.renamed(text(r.from), text(r.to)))),
    ...(count(d.regrouped) ? [h.regrouped(count(d.regrouped))] : []),
    ...(typeof d.mixed === "boolean" ? [h.mixed(d.mixed)] : []),
    ...(typeof d.exactSize === "boolean" ? [h.exactSize(d.exactSize)] : []),
    ...(typeof d.headUpBacks === "boolean" ? [h.headUpBacks(d.headUpBacks)] : []),
    ...(d.reordered === true ? [h.reordered] : []),
  ];
}

function paramValue(key: LineParamKey, v: string | null, t: T): string | null {
  if (v == null) return null;
  const h = t.orderHistory.change;
  if (key === "colorMode") return h.colorMode[v] ?? null;
  if (key === "size" || key === "printSize") return h.cm(v);
  // What the client wrote (item, comment) is shown as written; board texts only when readable here.
  return key === "item" || key === "comment" ? v : localized(v, t);
}

function optionsTexts(c: Of<"line_options">, t: T): string[] {
  const h = t.orderHistory.change;
  const out = records(c.params).flatMap((p) => {
    const label = h.param[p.key] as string | undefined;
    if (!label) return [];
    const from = paramValue(p.key, text(p.from), t);
    const to = paramValue(p.key, text(p.to), t);
    if ((p.from && !from) || (p.to && !to)) return [h.paramChanged(label)];
    if (from && to) return [`${label}: ${h.was(from, to)}`];
    if (to) return [`${label}: ${h.paramSet(to)}`];
    return from ? [`${label}: ${h.paramCleared(from)}`] : [];
  });
  if (out.length === 0) return [h.options];
  return c.more === true ? [...out, h.optionsMore] : out;
}

function lineChangeTexts(c: LineChange, t: T): string[] {
  const h = t.orderHistory;
  switch (c.kind) {
    case "line_product":
      return [productText(c, t)];
    case "line_qty":
      return num(c.from) == null || num(c.to) == null ? [] : [h.change.quantity(String(c.from), h.pcs(num(c.to)!))];
    case "line_sides":
      return [h.change.sides(c.to)];
    case "line_canvas_edge":
      return [h.change.canvasEdge(c.to === "white")];
    case "line_files":
      return filesTexts(c, t);
    case "line_pack":
      return packTexts(c, t);
    case "line_options":
      return optionsTexts(c, t);
    default:
      return [];
  }
}

function keptLineRow(line: readonly LineChange[], t: T): HistoryChangeRow | null {
  const lines = line.flatMap((c) => lineChangeTexts(c, t));
  if (lines.length === 0) return null;
  const c = line[0]!;
  // «Флаеры: размер: было…» has one colon too many: such a text goes on its own line.
  const inline = lines.length === 1 && !lines[0]!.includes(": ");
  const pos = num(c.pos);
  // «было … → стало …» already names the product.
  const detail = c.kind === "line_product" ? null : lineDetail(c, t);
  const note = [detail, pos == null ? null : t.orderHistory.change.positions([pos])].filter(Boolean).join(", ");
  return {
    title: typeTitle(c.name, c.type, t),
    note: note || null,
    value: inline ? lines[0]! : null,
    subs: inline ? [] : lines.map((s) => ({ text: s })),
  };
}

// ─── The order itself ─────────────────────────────────────────────────────────

function orderRow(c: OrderEditChange, t: T): HistoryChangeRow | null {
  const h = t.orderHistory;
  const row = (title: string, value: string | null, subs: string[] = []): HistoryChangeRow => ({
    title,
    note: null,
    value,
    subs: subs.map((s) => ({ text: s })),
  });
  switch (c.kind) {
    case "price": {
      const amount = (v: unknown) => (num(v) == null ? null : h.money(num(v)!));
      return row(h.change.price.label, h.change.price.was(amount(c.from), amount(c.to)));
    }
    case "client":
      return row(h.change.client.label, h.change.client.was(text(c.from), text(c.to)));
    case "phone":
      return row(h.change.phone.label, h.change.phone.was(text(c.from), text(c.to)));
    case "notes": {
      const subs = notesTexts(c, t);
      return subs.length > 0 ? row(h.change.notes.label, null, subs) : row(h.change.notes.changed, null);
    }
    default:
      return null;
  }
}

/** «добавлено: «…»», «убрано: «…»» for a notes change; [] when the text was not stored. */
export function notesTexts(d: { added?: string; removed?: string }, t: T): string[] {
  const h = t.orderHistory.change.notes;
  const added = text(d.added);
  const removed = text(d.removed);
  return [...(added ? [h.added(added)] : []), ...(removed ? [h.removed(removed)] : [])];
}

/** The change list of an edit as blocks; [] when there is nothing to tell. */
export function describeOrderChanges(changes: readonly OrderEditChange[], t: T): HistoryChangeBlock[] {
  const h = t.orderHistory.change;
  const added = changes.filter((c): c is Of<"line_added"> => c.kind === "line_added");
  const removed = changes.filter((c): c is Of<"line_removed"> => c.kind === "line_removed");
  const kept = changes.filter((c): c is LineChange => LINE_KIND_ORDER.includes(c.kind));
  const present = (rows: (HistoryChangeRow | null)[]) => rows.filter((r): r is HistoryChangeRow => r != null);
  const blocks: HistoryChangeBlock[] = [
    { kind: "added", label: h.blocks.added, rows: lineListRows(added, t) },
    { kind: "removed", label: h.blocks.removed, rows: lineListRows(removed, t) },
    {
      kind: "changed",
      label: h.blocks.changed,
      rows: present([...groupByLine(kept).map((line) => keptLineRow(line, t)), ...changes.map((c) => orderRow(c, t))]),
    },
  ];
  return blocks.filter((b) => b.rows.length > 0);
}
