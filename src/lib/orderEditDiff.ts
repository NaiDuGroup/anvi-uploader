/**
 * What an order edit changed, for the order history («Istoric»). Pure: the
 * caller reads the order before and after the save, this compares them and
 * returns a short structured list stored in `OrderLog.metadata.changes`.
 *
 * Only data every history reader (staff) already sees: line names, quantities,
 * the order price, client, phone. Never costs or purchase prices.
 */

import type { LfCanvasEdge } from "@/lib/largeFormat/canvasEdge";
import { diffPostcardPack, type PostcardPackChange, type PostcardPackSnapshot } from "@/lib/postcard/postcardPackHistory";

/** Print side a file's tag names (two-sided notebook / pillow). */
export type FileSide = "front" | "back";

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
  /** Sublimation: printed sides (a file's side tag is not part of `files[].key` there). */
  sides?: 1 | 2;
  /** Canvas line: what fills the folded sides. */
  canvasEdge?: LfCanvasEdge;
  /** Postcard «Пакет файлов»: told by its own sentence (`line_pack`), never file by file. */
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
}

export type OrderEditChange =
  | ({ kind: "line_added"; qty: number | null } & LineRef)
  | ({ kind: "line_removed"; qty: number | null } & LineRef)
  | ({ kind: "line_qty"; from: number; to: number } & LineRef)
  | ({ kind: "line_product"; fromName: string | null } & LineRef)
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
  | ({ kind: "line_options" } & LineRef)
  | { kind: "price"; from: number | null; to: number | null }
  | { kind: "client"; from: string | null; to: string | null }
  | { kind: "phone"; from: string | null; to: string | null }
  | { kind: "notes" };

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

const norm = (s: string | null | undefined): string | null => {
  const v = s?.trim();
  return v ? v : null;
};

const money = (n: number | null | undefined): number | null =>
  n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100;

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
    if (!d) continue;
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
      changes.push({ kind: "line_removed", ...ref(b), qty: b.qty });
      continue;
    }
    const productChanged = a.productType !== b.productType || (a.name !== b.name && b.name != null);
    const qtyChanged = a.qty != null && b.qty != null && a.qty !== b.qty;
    if (productChanged) changes.push({ kind: "line_product", ...ref(a), fromName: b.name });
    if (qtyChanged) changes.push({ kind: "line_qty", ...ref(a), from: b.qty!, to: a.qty! });
    const sidesChanged = a.sides != null && b.sides != null && a.sides !== b.sides;
    if (sidesChanged) changes.push({ kind: "line_sides", ...ref(a), to: a.sides! });
    // A line that became canvas (another material) only names its edge when it is white.
    if (a.canvasEdge != null && a.canvasEdge !== (b.canvasEdge ?? "mirror")) {
      changes.push({ kind: "line_canvas_edge", ...ref(a), to: a.canvasEdge });
    }
    if (a.pack || b.pack) {
      // Its files are its designs and backs: the pack says what changed, in one sentence.
      const pack = diffPostcardPack(b.pack, a.pack);
      if (pack) changes.push({ kind: "line_pack", ...ref(a), pack });
      if (a.pack && b.pack && !productChanged && a.optionsKey !== b.optionsKey) changes.push({ kind: "line_options", ...ref(a) });
      continue;
    }
    const files = lineFilesChangeOf(b, a, deltas.get(b.id) ?? null, movedIn.get(b.id) ?? [], movedOut);
    if (files) {
      changes.push({ kind: "line_files", ...ref(a), ...files });
    } else if (!productChanged && !qtyChanged && !sidesChanged && a.optionsKey !== b.optionsKey) {
      // Options derived from the quantity (sheets, metres) are covered by the qty change.
      changes.push({ kind: "line_options", ...ref(a) });
    }
  }
  for (const a of after.lines) {
    if (!beforeIds.has(a.id)) changes.push({ kind: "line_added", ...ref(a), qty: a.qty });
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
  if (norm(before.notes) !== norm(after.notes)) changes.push({ kind: "notes" });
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
