/**
 * What an order edit changed, for the order history («Istoric»). Pure: the
 * caller reads the order before and after the save, this compares them and
 * returns a short structured list stored in `OrderLog.metadata.changes`.
 *
 * Only data every history reader (staff) already sees: line names, quantities,
 * the order price, client, phone. Never costs or purchase prices.
 */

import type { LfCanvasEdge } from "@/lib/largeFormat/canvasEdge";

/** A line as the history shows it. `name` null = legacy line the board cannot read. */
export interface OrderLineHistorySnapshot {
  id: string;
  productType: string;
  name: string | null;
  qty: number | null;
  /** Sorted file keys (url · color · paper); copies count as quantity, not as a file change. */
  filesKey: string;
  /** The line's files (key as in `filesKey`, name, copies) — for «added A.png, removed B.png». */
  files?: { key: string; name: string; copies: number }[];
  optionsKey: string | null;
  /** Sublimation: printed sides (a file's side tag is not part of `files[].key` there). */
  sides?: 1 | 2;
  /** Canvas line: what fills the folded sides. */
  canvasEdge?: LfCanvasEdge;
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
    } & LineRef)
  | ({ kind: "line_sides"; to: 1 | 2 } & LineRef)
  | ({ kind: "line_canvas_edge"; to: LfCanvasEdge } & LineRef)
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

/**
 * Files of a kept line: names added / removed, and — on a line with several
 * files — copies of a kept file (a single file's copies are the line quantity,
 * covered by `line_qty`). Null when nothing changed.
 */
function lineFilesChange(
  b: OrderLineHistorySnapshot,
  a: OrderLineHistorySnapshot,
): { added?: string[]; removed?: string[]; copies?: { name: string; from: number; to: number }[] } | null {
  if (!b.files || !a.files) return a.filesKey !== b.filesKey ? {} : null;
  const count = (list: { key: string }[]) => {
    const m = new Map<string, number>();
    for (const f of list) m.set(f.key, (m.get(f.key) ?? 0) + 1);
    return m;
  };
  const left = count(b.files);
  const added: string[] = [];
  for (const f of a.files) {
    const n = left.get(f.key) ?? 0;
    if (n > 0) left.set(f.key, n - 1);
    else added.push(f.name);
  }
  const right = count(a.files);
  const removed: string[] = [];
  for (const f of b.files) {
    const n = right.get(f.key) ?? 0;
    if (n > 0) right.set(f.key, n - 1);
    else removed.push(f.name);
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
  if (added.length === 0 && removed.length === 0 && copies.length === 0) {
    return a.filesKey !== b.filesKey ? {} : null;
  }
  return {
    ...(added.length ? { added } : {}),
    ...(removed.length ? { removed } : {}),
    ...(copies.length ? { copies } : {}),
  };
}

/** Changes between two snapshots of one order; [] when nothing a person would notice changed. */
export function diffOrderEdit(before: OrderHistorySnapshot, after: OrderHistorySnapshot): OrderEditChange[] {
  const changes: OrderEditChange[] = [];
  const afterById = new Map(after.lines.map((l) => [l.id, l]));
  const beforeIds = new Set(before.lines.map((l) => l.id));
  const ref = (l: OrderLineHistorySnapshot): LineRef => ({ name: l.name, type: l.productType });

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
    const files = lineFilesChange(b, a);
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
