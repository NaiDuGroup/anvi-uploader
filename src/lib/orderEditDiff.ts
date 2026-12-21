/**
 * What an order edit changed, for the order history («Istoric»). Pure: the
 * caller reads the order before and after the save, this compares them and
 * returns a short structured list stored in `OrderLog.metadata.changes`.
 *
 * Only data every history reader (staff) already sees: line names, quantities,
 * file names, the order price, client, phone, the order notes. Never costs or
 * purchase prices.
 *
 * Everything added after 2026-11 is optional: entries saved before lack it.
 */

import type { LfCanvasEdge } from "@/lib/largeFormat/canvasEdge";
import { diffPostcardPack, type PostcardPackChange, type PostcardPackSnapshot } from "@/lib/postcard/postcardPackHistory";

/** Print side a file's tag names (two-sided notebook / pillow). */
export type FileSide = "front" | "back";

/**
 * A print option of a line that reads as words in the history («размер: 9×5 → 8,5×5,5 см»).
 * Values come from the board facts: sizes and names, never raw option keys.
 */
export type LineParamKey = "size" | "printSize" | "garmentSizes" | "finishing" | "sticker" | "colorMode" | "itemColor" | "item" | "comment";

const PARAM_KEYS: readonly LineParamKey[] = [
  "size",
  "printSize",
  "garmentSizes",
  "finishing",
  "sticker",
  "colorMode",
  "itemColor",
  "item",
  "comment",
];

/** A line as the history shows it. `name` null = legacy line the board cannot read. */
export interface OrderLineHistorySnapshot {
  id: string;
  productType: string;
  name: string | null;
  qty: number | null;
  /** Sorted file keys (url · color · paper); copies count as quantity, not as a file change. */
  filesKey: string;
  /**
   * The line's files (key as in `filesKey`, name, copies) — for «added A.png, removed B.png».
   * `identity` = the stored upload + colour (same upload ⇒ same file even when its tag changed or it moved
   * to another line); `side` = the print side its tag names (two-sided notebook / pillow), if any.
   */
  files?: { key: string; name: string; copies: number; identity?: string; side?: FileSide | null }[];
  optionsKey: string | null;
  /** Options with readable values, and a key of the other ones (placement, white layers…). */
  params?: Partial<Record<LineParamKey, string>>;
  otherOptionsKey?: string;
  /** Sublimation: printed sides (a file's side tag is not part of `files[].key` there). */
  sides?: 1 | 2;
  /** Canvas line: what fills the folded sides. */
  canvasEdge?: LfCanvasEdge;
  /** Postcard «Пакет файлов»: told as a pack (`line_pack`), never file by file. */
  pack?: PostcardPackSnapshot;
}

export interface OrderHistorySnapshot {
  lines: OrderLineHistorySnapshot[];
  price: number | null;
  phone: string | null;
  clientId: string | null;
  clientName: string | null;
  notes: string | null;
}

interface LineRef {
  /** Product name as the staff see it; null → the UI shows the product type. */
  name: string | null;
  type: string;
  /** Position of the line in the saved order (1 = first); absent on removed lines and in one-line orders. */
  pos?: number;
}

/** File names of an added / removed line, at most {@link MAX_LINE_FILE_NAMES}; `filesMore` = how many were left out. */
interface LineFileNames {
  files?: string[];
  filesMore?: number;
}

export type OrderEditChange =
  | ({ kind: "line_added"; qty: number | null } & LineRef & LineFileNames)
  | ({ kind: "line_removed"; qty: number | null } & LineRef & LineFileNames)
  | ({ kind: "line_qty"; from: number; to: number } & LineRef)
  | ({ kind: "line_product"; fromName: string | null; /** Only when the type changed too. */ fromType?: string } & LineRef)
  | ({
      kind: "line_files";
      /** File names added / removed (absent on entries saved before 2026-12). */
      added?: string[];
      removed?: string[];
      /** A line with several files: copies of a kept file changed (A.png 60 → 70). */
      copies?: { name: string; from: number; to: number }[];
      /** Kept files whose print side changed (the same upload re-tagged, e.g. → back cover). */
      sides?: { name: string; to: FileSide }[];
      /** Files moved in from another line of the order (`from` = that line), `side` = where they print now. */
      moved?: ({ name: string; side: FileSide | null } & { from: LineRef })[];
    } & LineRef)
  | ({ kind: "line_sides"; to: 1 | 2 } & LineRef)
  | ({ kind: "line_canvas_edge"; to: LfCanvasEdge } & LineRef)
  /** Postcard «Пакет файлов»: designs, backs, copies, sets. */
  | ({ kind: "line_pack"; pack: PostcardPackChange } & LineRef)
  | ({
      kind: "line_options";
      /** What changed, when it reads as words; null = the option was / is not there. */
      params?: { key: LineParamKey; from: string | null; to: string | null }[];
      /** Besides `params`, options without readable values changed too. */
      more?: true;
    } & LineRef)
  | { kind: "price"; from: number | null; to: number | null }
  | { kind: "client"; from: string | null; to: string | null }
  | { kind: "phone"; from: string | null; to: string | null }
  | { kind: "notes"; added?: string; removed?: string };

export type OrderEditChangeKind = OrderEditChange["kind"];

const KNOWN_KINDS = new Set<string>([
  "line_added",
  "line_removed",
  "line_qty",
  "line_product",
  "line_files",
  "line_sides",
  "line_canvas_edge",
  "line_pack",
  "line_options",
  "price",
  "client",
  "phone",
  "notes",
]);

/** File names kept per added / removed line. */
export const MAX_LINE_FILE_NAMES = 20;
/** Characters of notes text kept per side. */
export const MAX_NOTES_CHARS = 400;

const norm = (s: string | null | undefined): string | null => {
  const v = s?.trim();
  return v ? v : null;
};

const money = (n: number | null | undefined): number | null =>
  n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100;

const cut = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** Lines of the notes that appeared / disappeared; {} when only spacing or the order of lines changed. */
export function notesDelta(before: string | null, after: string | null): { added?: string; removed?: string } {
  const lines = (s: string | null) => (s ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const without = (list: string[], other: string[]) => {
    const left = [...other];
    return list.filter((l) => {
      const i = left.indexOf(l);
      if (i < 0) return true;
      left.splice(i, 1);
      return false;
    });
  };
  const b = lines(before);
  const a = lines(after);
  const added = without(a, b).join("\n");
  const removed = without(b, a).join("\n");
  return {
    ...(added ? { added: cut(added, MAX_NOTES_CHARS) } : {}),
    ...(removed ? { removed: cut(removed, MAX_NOTES_CHARS) } : {}),
  };
}

function lineFileNames(files: readonly { name: string }[] | undefined): LineFileNames {
  if (!files || files.length === 0) return {};
  const names = files.slice(0, MAX_LINE_FILE_NAMES).map((f) => f.name);
  return { files: names, ...(files.length > names.length ? { filesMore: files.length - names.length } : {}) };
}

/** Readable option changes of a line that kept its product type; null when none can be named. */
function lineParamsDelta(
  b: OrderLineHistorySnapshot,
  a: OrderLineHistorySnapshot,
): { params: { key: LineParamKey; from: string | null; to: string | null }[]; more?: true } | null {
  if (!b.params || !a.params || a.productType !== b.productType) return null;
  const params = PARAM_KEYS.flatMap((key) => {
    const from = b.params![key] ?? null;
    const to = a.params![key] ?? null;
    return from === to ? [] : [{ key, from, to }];
  });
  if (params.length === 0) return null;
  return { params, ...(a.otherOptionsKey !== b.otherOptionsKey ? { more: true as const } : {}) };
}

type SnapFile = NonNullable<OrderLineHistorySnapshot["files"]>[number];

interface FilesDelta {
  added: SnapFile[];
  removed: SnapFile[];
  copies: { name: string; from: number; to: number }[];
  sides: { name: string; to: FileSide }[];
}

/**
 * Files of a kept line: files added / removed, and — on a line with several
 * files — copies of a kept file (a single file's copies are the line quantity,
 * covered by `line_qty`). A file whose key changed but whose upload (`identity`)
 * stayed on the line is the same file re-tagged: never «removed + added»; only
 * a change of its print side is told. Null when nothing changed.
 */
function lineFilesDelta(b: OrderLineHistorySnapshot, a: OrderLineHistorySnapshot): FilesDelta | null {
  if (!b.files || !a.files) return null;
  const count = (list: { key: string }[]) => {
    const m = new Map<string, number>();
    for (const f of list) m.set(f.key, (m.get(f.key) ?? 0) + 1);
    return m;
  };
  const left = count(b.files);
  let added: SnapFile[] = [];
  for (const f of a.files) {
    const n = left.get(f.key) ?? 0;
    if (n > 0) left.set(f.key, n - 1);
    else added.push(f);
  }
  const right = count(a.files);
  const removed: SnapFile[] = [];
  for (const f of b.files) {
    const n = right.get(f.key) ?? 0;
    if (n > 0) right.set(f.key, n - 1);
    else removed.push(f);
  }
  // Same upload on both sides of the save = re-tagged, not replaced.
  const sides: { name: string; to: FileSide }[] = [];
  const keptRemoved: SnapFile[] = [];
  for (const r of removed) {
    const i = r.identity ? added.findIndex((x) => x.identity === r.identity) : -1;
    if (i < 0) {
      keptRemoved.push(r);
      continue;
    }
    const now = added[i]!;
    added = [...added.slice(0, i), ...added.slice(i + 1)];
    // «Front» of a line that got a back is where the file already printed: only a real move is told.
    const from = r.side ?? "front";
    if (now.side && now.side !== from) sides.push({ name: now.name, to: now.side });
  }
  const copies: { name: string; from: number; to: number }[] = [];
  // Zone files (DTF/UV front/back) each print the line qty: their copies just
  // follow `line_qty`, so only list copies when the files differ from each other.
  const differs = (list: { copies: number }[]) => list.some((f) => f.copies !== list[0]?.copies);
  if ((a.files.length > 1 || b.files.length > 1) && (differs(a.files) || differs(b.files))) {
    const beforeByKey = new Map(b.files.map((f) => [f.key, f]));
    for (const f of a.files) {
      const prev = beforeByKey.get(f.key);
      if (prev && prev.copies !== f.copies) copies.push({ name: f.name, from: prev.copies, to: f.copies });
    }
  }
  if (added.length === 0 && keptRemoved.length === 0 && copies.length === 0 && sides.length === 0) return null;
  return { added, removed: keptRemoved, copies, sides };
}

type LineFilesFields = Omit<Extract<OrderEditChange, { kind: "line_files" }>, "kind" | "name" | "type">;

/** The stored `line_files` fields of a kept line, or null when its files did not change. */
function lineFilesChangeOf(
  b: OrderLineHistorySnapshot,
  a: OrderLineHistorySnapshot,
  d: FilesDelta | null,
  moved: { name: string; side: FileSide | null; from: LineRef }[],
  movedOut: ReadonlySet<SnapFile>,
): LineFilesFields | null {
  if (!b.files || !a.files) return a.filesKey !== b.filesKey ? {} : null;
  const added = (d?.added ?? []).map((f) => f.name);
  const removed = (d?.removed ?? []).filter((f) => !movedOut.has(f)).map((f) => f.name);
  const copies = d?.copies ?? [];
  const sides = d?.sides ?? [];
  if (added.length === 0 && removed.length === 0 && copies.length === 0 && sides.length === 0 && moved.length === 0) {
    // Only a moved-out file left (told on the line it went to), or an internal tag changed.
    return null;
  }
  return {
    ...(added.length ? { added } : {}),
    ...(removed.length ? { removed } : {}),
    ...(copies.length ? { copies } : {}),
    ...(sides.length ? { sides } : {}),
    ...(moved.length ? { moved } : {}),
  };
}

/** Changes between two snapshots of one order; [] when nothing a person would notice changed. */
export function diffOrderEdit(before: OrderHistorySnapshot, after: OrderHistorySnapshot): OrderEditChange[] {
  const changes: OrderEditChange[] = [];
  const afterById = new Map(after.lines.map((l) => [l.id, l]));
  const beforeIds = new Set(before.lines.map((l) => l.id));
  const ref = (l: OrderLineHistorySnapshot): LineRef => ({ name: l.name, type: l.productType });
  // «позиция 3» helps only when there are several.
  const posById = new Map(after.lines.length > 1 ? after.lines.map((l, i) => [l.id, i + 1] as const) : []);
  const savedRef = (l: OrderLineHistorySnapshot): LineRef => {
    const pos = posById.get(l.id);
    return { ...ref(l), ...(pos ? { pos } : {}) };
  };

  // Pass 1: per kept line, what happened to its files (moves across lines are matched below).
  const deltas = new Map<string, FilesDelta | null>();
  for (const b of before.lines) {
    const a = afterById.get(b.id);
    if (a) deltas.set(b.id, lineFilesDelta(b, a));
  }
  // Uploads that left a line (removed line, or removed from a kept one) → where they came from.
  const leftFrom = new Map<string, { line: OrderLineHistorySnapshot; file: SnapFile }>();
  for (const b of before.lines) {
    const gone = afterById.has(b.id) ? (deltas.get(b.id)?.removed ?? []) : (b.files ?? []);
    for (const f of gone) if (f.identity && !leftFrom.has(f.identity)) leftFrom.set(f.identity, { line: b, file: f });
  }
  const movedIn = new Map<string, { name: string; side: FileSide | null; from: LineRef }[]>();
  const movedOut = new Set<SnapFile>();
  for (const b of before.lines) {
    const d = deltas.get(b.id);
    // A pack does not name the files that came into it: they stay told where they left.
    if (!d || afterById.get(b.id)?.pack) continue;
    d.added = d.added.filter((f) => {
      const src = f.identity ? leftFrom.get(f.identity) : undefined;
      if (!src || src.line.id === b.id) return true;
      leftFrom.delete(f.identity!);
      movedOut.add(src.file);
      movedIn.set(b.id, [...(movedIn.get(b.id) ?? []), { name: f.name, side: f.side ?? null, from: ref(src.line) }]);
      return false;
    });
  }

  for (const b of before.lines) {
    const a = afterById.get(b.id);
    if (!a) {
      // A file that moved to another line is told there, not as gone.
      changes.push({ kind: "line_removed", ...ref(b), qty: b.qty, ...lineFileNames(b.files?.filter((f) => !movedOut.has(f))) });
      continue;
    }
    const productChanged = a.productType !== b.productType || (a.name !== b.name && b.name != null);
    const qtyChanged = a.qty != null && b.qty != null && a.qty !== b.qty;
    if (productChanged) {
      const fromType = a.productType !== b.productType ? { fromType: b.productType } : {};
      changes.push({ kind: "line_product", ...savedRef(a), fromName: b.name, ...fromType });
    }
    if (qtyChanged) changes.push({ kind: "line_qty", ...savedRef(a), from: b.qty!, to: a.qty! });
    const sidesChanged = a.sides != null && b.sides != null && a.sides !== b.sides;
    if (sidesChanged) changes.push({ kind: "line_sides", ...savedRef(a), to: a.sides! });
    // A line that became canvas (another material) only names its edge when it is white.
    if (a.canvasEdge != null && a.canvasEdge !== (b.canvasEdge ?? "mirror")) {
      changes.push({ kind: "line_canvas_edge", ...savedRef(a), to: a.canvasEdge });
    }
    // The files of a pack are its designs and backs: the pack says what changed.
    const isPack = a.pack != null || b.pack != null;
    const pack = isPack ? diffPostcardPack(b.pack, a.pack) : null;
    const files = isPack ? null : lineFilesChangeOf(b, a, deltas.get(b.id) ?? null, movedIn.get(b.id) ?? [], movedOut);
    const options = lineParamsDelta(b, a);
    if (files) changes.push({ kind: "line_files", ...savedRef(a), ...files });
    if (pack) changes.push({ kind: "line_pack", ...savedRef(a), pack });
    if (options) {
      changes.push({ kind: "line_options", ...savedRef(a), ...options });
    } else if (!files && !pack && !productChanged && !qtyChanged && !sidesChanged && a.optionsKey !== b.optionsKey) {
      // Options derived from the quantity (sheets, metres) are covered by the qty change.
      changes.push({ kind: "line_options", ...savedRef(a) });
    }
  }
  for (const a of after.lines) {
    if (!beforeIds.has(a.id)) changes.push({ kind: "line_added", ...savedRef(a), qty: a.qty, ...lineFileNames(a.files) });
  }

  const pFrom = money(before.price);
  const pTo = money(after.price);
  if (pFrom !== pTo) changes.push({ kind: "price", from: pFrom, to: pTo });

  if (before.clientId !== after.clientId || norm(before.clientName) !== norm(after.clientName)) {
    changes.push({ kind: "client", from: norm(before.clientName), to: norm(after.clientName) });
  }
  if (norm(before.phone) !== norm(after.phone)) {
    changes.push({ kind: "phone", from: norm(before.phone), to: norm(after.phone) });
  }
  if (norm(before.notes) !== norm(after.notes)) changes.push({ kind: "notes", ...notesDelta(before.notes, after.notes) });
  return changes;
}

/** `metadata.changes` of a history entry, keeping only well-formed known kinds (old rows → []). */
export function parseOrderEditChanges(metadata: unknown): OrderEditChange[] {
  if (!metadata || typeof metadata !== "object") return [];
  const raw = (metadata as { changes?: unknown }).changes;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (c): c is OrderEditChange =>
      c != null && typeof c === "object" && KNOWN_KINDS.has(String((c as { kind?: unknown }).kind)),
  );
}
