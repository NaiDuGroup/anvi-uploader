/**
 * Threads of the staff discussion of one order (pure helpers, no DB).
 *
 * - «Весь заказ» = messages without a line (`orderLineId = null`); it shows
 *   every message of the order and has no «Решено».
 * - one thread per order line; its state comes from the latest resolve /
 *   reopen event of that line (`comment_thread_events`).
 */

import { parseStockItemLineData, stockItemDisplayNames } from "@/lib/stockItem/stockItem";

export type ThreadEventKind = "resolved" | "reopened";

export type ThreadEvent = {
  /** Row id (stable React key). */
  id?: string;
  orderLineId: string;
  kind: ThreadEventKind;
  auto: boolean;
  /** Who pressed / wrote (read receipts count them as people of the thread). */
  byUserId?: string | null;
  byName: string | null;
  createdAt: string;
};

/** One order line as the panel needs it for chips, labels and the picker. */
export type ThreadLine = {
  id: string;
  /** 1-based, by the line order of the order (the app's `#14950.2/3`). */
  position: number;
  total: number;
  /** `lineTypeKey()` of the line, computed on the server (the panel maps it to «Визитки», «Кружка»…). */
  typeKey: string | null;
  /** Product name in each language when the line has one (stock card, snapshot, custom item). */
  name: { ru: string; ro: string; en: string } | null;
};

export type ThreadSummary = {
  orderLineId: string;
  count: number;
  resolved: boolean;
};

/** Is the line's thread resolved now? (latest event wins; events in any order). */
export function isThreadResolved(events: readonly Pick<ThreadEvent, "kind" | "createdAt">[]): boolean {
  let last: Pick<ThreadEvent, "kind" | "createdAt"> | null = null;
  for (const e of events) {
    if (!last || e.createdAt >= last.createdAt) last = e;
  }
  return last?.kind === "resolved";
}

/** Resolved state per line id. */
export function resolvedLineIds(events: readonly Pick<ThreadEvent, "orderLineId" | "kind" | "createdAt">[]): Set<string> {
  const byLine = new Map<string, Pick<ThreadEvent, "kind" | "createdAt">[]>();
  for (const e of events) {
    const list = byLine.get(e.orderLineId);
    if (list) list.push(e);
    else byLine.set(e.orderLineId, [e]);
  }
  const out = new Set<string>();
  for (const [lineId, list] of byLine) if (isThreadResolved(list)) out.add(lineId);
  return out;
}

/**
 * What a new message in a line thread must log: a message in a resolved
 * thread reopens it (`auto`), otherwise nothing.
 */
export function reopenOnNewMessage(resolvedNow: boolean): { kind: "reopened"; auto: true } | null {
  return resolvedNow ? { kind: "reopened", auto: true } : null;
}

/**
 * The event a «Ветка решена» / «Открыть снова» press adds, or null when the
 * thread is already in that state (the press is then a no-op).
 */
export function eventForAction(action: "resolve" | "reopen", resolvedNow: boolean): ThreadEventKind | null {
  if (action === "resolve") return resolvedNow ? null : "resolved";
  return resolvedNow ? "reopened" : null;
}

/** Chip summaries: lines that have messages, in line order, with count and state. */
export function threadSummaries(
  lines: readonly Pick<ThreadLine, "id" | "position">[],
  messageLineIds: readonly (string | null)[],
  resolved: ReadonlySet<string>,
): ThreadSummary[] {
  const counts = new Map<string, number>();
  for (const id of messageLineIds) if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...lines]
    .sort((a, b) => a.position - b.position)
    .filter((l) => (counts.get(l.id) ?? 0) > 0)
    .map((l) => ({ orderLineId: l.id, count: counts.get(l.id) ?? 0, resolved: resolved.has(l.id) }));
}

const MAX_NAME = 22;

/** Short product name (cut with «…»). */
export function shortLineName(name: string, max = MAX_NAME): string {
  const flat = name.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/**
 * «Строка 2 · Кружка MC001»: the line position + the short product name
 * (or the product type when the line has no name of its own). `max` cuts the
 * name (chips use a shorter one with the short line word «Стр. 2»).
 */
export function threadLineLabel(
  line: Pick<ThreadLine, "position" | "name">,
  lang: "ru" | "ro" | "en",
  typeLabel: string,
  lineWord: (n: number) => string,
  max = MAX_NAME,
): string {
  const name = line.name?.[lang]?.trim() || typeLabel;
  return `${lineWord(line.position)} · ${shortLineName(name, max)}`;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** A name stored in a JSON snapshot (`name` / `title` / `label`). */
export function snapshotName(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  return str(o.name) ?? str(o.title) ?? str(o.label) ?? str(o.nameRu);
}

/**
 * The line's own product name, from the richest source it has: the stock card
 * (all three languages), else a snapshot / custom item name. Never the paper
 * or roll material («Menaj Lux 300 g» is not the product): those lines show
 * their type («Визитки», «Широкоформатная печать»).
 */
export function lineProductName(line: {
  stockItem?: { nameRu: string; nameRo: string; nameEn: string } | null;
  mugProductSnapshot?: unknown;
  notebookProductSnapshot?: unknown;
  penProductSnapshot?: unknown;
  customItemData?: unknown;
  stockItemData?: unknown;
}): ThreadLine["name"] {
  // «Товар со склада»: the goods as they were sold, variant included.
  const goods = parseStockItemLineData(line.stockItemData);
  if (goods) return stockItemDisplayNames(goods);
  const s = line.stockItem;
  if (s && (s.nameRu || s.nameRo || s.nameEn)) {
    const any = s.nameRu || s.nameRo || s.nameEn;
    return { ru: s.nameRu || any, ro: s.nameRo || any, en: s.nameEn || any };
  }
  const one =
    snapshotName(line.mugProductSnapshot) ??
    snapshotName(line.notebookProductSnapshot) ??
    snapshotName(line.penProductSnapshot) ??
    snapshotName(line.customItemData);
  return one ? { ru: one, ro: one, en: one } : null;
}
