/**
 * The workshop board queue (owner, 2026-12-17, variant «Б»): a tree on the left
 * — «Все», then sections (later: printers), under a section its items (UV →
 * «Плёнка UV-DTF», Блокноты, Термосы, Ручки, Кружки, Прочие; Сублимация →
 * Кружки, Прочие) — and on the right only what is picked, with one level of
 * light headers. On phones the same tree is a row of chips.
 *
 * Pure: built from the board sections the server sent (already filtered by the
 * search / dates), so every count follows the search and empty items vanish.
 */
import type { OrderStatus } from "@/lib/validations";
import { ORDER_STATUSES } from "@/lib/validations";
import { boardLineStatus } from "@/lib/orderStatusFromLines";
import { boardSubcategoryKey, isUvDtfFacts } from "./groupLines";
import {
  isBoardSectionKey,
  isUvDtfSubcategory,
  type BoardSectionKey,
  type BoardSubcategoryKey,
  type WorkshopBoardAggregate,
  type WorkshopBoardGroup,
  type WorkshopBoardLine,
  type WorkshopBoardSection,
} from "./types";

// ─── Keys ─────────────────────────────────────────────────────────────────────

/** An item of a section in the queue: every UV-DTF subcategory is the one film item «uv_dtf». */
export type QueueItemKey = "uv_dtf" | "notebook" | "thermos" | "pen" | "mug" | "other";

export const QUEUE_ITEM_ORDER: readonly QueueItemKey[] = ["uv_dtf", "notebook", "thermos", "pen", "mug", "other"];

/** `s:<section>` — a whole section; `i:<section>:<item>` — one item of it. No key = «Все». */
export type QueueKey = `s:${BoardSectionKey}` | `i:${BoardSectionKey}:${QueueItemKey}`;

export function sectionQueueKey(section: BoardSectionKey): QueueKey {
  return `s:${section}`;
}

export function itemQueueKey(section: BoardSectionKey, item: QueueItemKey): QueueKey {
  return `i:${section}:${item}`;
}

function isQueueItemKey(value: string): value is QueueItemKey {
  return (QUEUE_ITEM_ORDER as readonly string[]).includes(value);
}

export type ParsedQueueKey =
  | { kind: "section"; section: BoardSectionKey }
  | { kind: "item"; section: BoardSectionKey; item: QueueItemKey };

export function parseQueueKey(raw: string): ParsedQueueKey | null {
  const parts = raw.split(":");
  if (parts[0] === "s" && parts.length === 2 && isBoardSectionKey(parts[1]!)) {
    return { kind: "section", section: parts[1] };
  }
  if (parts[0] === "i" && parts.length === 3 && isBoardSectionKey(parts[1]!) && isQueueItemKey(parts[2]!)) {
    return { kind: "item", section: parts[1], item: parts[2] };
  }
  return null;
}

/** The queue item a subcategory belongs to (UV-DTF ones share the film item). */
export function queueItemOfSubcategory(sub: BoardSubcategoryKey): QueueItemKey {
  return isUvDtfSubcategory(sub) ? "uv_dtf" : (sub as Exclude<BoardSubcategoryKey, `uv_dtf_${string}`>);
}

// ─── Tree ─────────────────────────────────────────────────────────────────────

export type StatusCounts = Partial<Record<OrderStatus, number>>;

export interface QueueItemNode {
  key: QueueKey;
  section: BoardSectionKey;
  item: QueueItemKey;
  /** Subcategories drawn under this item, in board order. */
  subcategories: BoardSubcategoryKey[];
  groups: WorkshopBoardGroup[];
  totals: WorkshopBoardAggregate;
  byStatus: StatusCounts;
}

export interface QueueSectionNode {
  key: QueueKey;
  section: WorkshopBoardSection;
  /** Empty when the section is not split (no subcategories). */
  items: QueueItemNode[];
  byStatus: StatusCounts;
}

export interface QueueTree {
  lineCount: number;
  byStatus: StatusCounts;
  sections: QueueSectionNode[];
}

const KNOWN_STATUSES: ReadonlySet<string> = new Set(ORDER_STATUSES);

function countStatuses(groups: readonly WorkshopBoardGroup[], into: StatusCounts = {}): StatusCounts {
  for (const g of groups) {
    for (const l of g.lines) {
      // Each line under its own status (a waiting mug of an order whose banner prints is «Ожидает»).
      const st = boardLineStatus(l.status, l.lineStatus);
      if (KNOWN_STATUSES.has(st)) into[st as OrderStatus] = (into[st as OrderStatus] ?? 0) + 1;
    }
  }
  return into;
}

function sumAggregates(list: readonly WorkshopBoardAggregate[]): WorkshopBoardAggregate {
  const out: WorkshopBoardAggregate = { lineCount: 0, orderCount: 0, totalQty: 0 };
  for (const a of list) {
    out.lineCount += a.lineCount;
    out.orderCount += a.orderCount;
    out.totalQty += a.totalQty;
    if (a.totalLinearMeters !== undefined) {
      out.totalLinearMeters = Math.round(((out.totalLinearMeters ?? 0) + a.totalLinearMeters) * 1000) / 1000;
    }
  }
  return out;
}

export function buildQueueTree(sections: readonly WorkshopBoardSection[]): QueueTree {
  const nodes: QueueSectionNode[] = [];
  const byStatus: StatusCounts = {};
  let lineCount = 0;
  for (const section of sections) {
    const items: QueueItemNode[] = [];
    if (section.subcategories && section.subcategories.length > 0) {
      for (const item of QUEUE_ITEM_ORDER) {
        const subs = section.subcategories.filter((c) => queueItemOfSubcategory(c.key) === item);
        const groups = subs.flatMap((c) => c.groups);
        if (groups.length === 0) continue; // empty items are hidden
        // The film item: the section's UV-DTF totals count each order once.
        const totals =
          item === "uv_dtf" && section.uvDtf ? section.uvDtf.totals : sumAggregates(subs.map((c) => c.totals));
        items.push({
          key: itemQueueKey(section.key, item),
          section: section.key,
          item,
          subcategories: subs.map((c) => c.key),
          groups,
          totals,
          byStatus: countStatuses(groups),
        });
      }
    }
    const sectionStatus = countStatuses(section.groups);
    countStatuses(section.groups, byStatus);
    lineCount += section.totals.lineCount;
    nodes.push({ key: sectionQueueKey(section.key), section, items, byStatus: sectionStatus });
  }
  return { lineCount, byStatus, sections: nodes };
}

/**
 * Statuses that are still work for the workshop, in the order the queue card
 * names them — the order of its progress bar after the green «готово» part:
 * «Печатается», «Проблема», «Ждёт» (owner, 2026-12-20).
 */
export const QUEUE_ACTIVE_STATUSES: readonly OrderStatus[] = ["WORKSHOP_PRINTING", "ISSUE", "SENT_TO_WORKSHOP"];

/** «Готово» for the queue: the workshop finished the line — ready and every later status. */
export const QUEUE_DONE_STATUSES: readonly OrderStatus[] = ["WORKSHOP_READY", "RETURNED_TO_STUDIO", "DELIVERED"];

/** A card's active work, in queue order, only the statuses it has: `[{WORKSHOP_PRINTING, 1}, {SENT_TO_WORKSHOP, 3}]`. */
export function queueActiveCounts(byStatus: StatusCounts): { status: OrderStatus; count: number }[] {
  return QUEUE_ACTIVE_STATUSES.flatMap((status) => {
    const count = byStatus[status] ?? 0;
    return count > 0 ? [{ status, count }] : [];
  });
}

/**
 * A queue card's progress bar (owner, 2026-12-20): filled from the left —
 * done (green), printing (orange), issue (red) — and the empty rest of the
 * track is waiting: «Ждёт» and anything else not started yet.
 */
export interface QueueProgress {
  total: number;
  done: number;
  printing: number;
  issue: number;
  /** Not started: «Ждёт» (SENT_TO_WORKSHOP) and every other status that is neither done nor printing nor an issue. */
  waiting: number;
  /** Shares of the bar, 0…1 each, summing to 1 (all 0 when there are no lines). */
  fractions: { done: number; printing: number; issue: number; waiting: number };
  /** Done percent for the text: 100 only when every line is done, 0 only when none is. */
  donePercent: number;
}

export function queueProgress(byStatus: StatusCounts): QueueProgress {
  let total = 0;
  let done = 0;
  for (const status of ORDER_STATUSES) {
    const n = byStatus[status] ?? 0;
    if (!(n > 0)) continue;
    total += n;
    if (QUEUE_DONE_STATUSES.includes(status)) done += n;
  }
  const printing = byStatus.WORKSHOP_PRINTING ?? 0;
  const issue = byStatus.ISSUE ?? 0;
  const waiting = total - done - printing - issue;
  const share = (n: number) => (total > 0 ? n / total : 0);
  const donePercent =
    total === 0 || done === 0 ? 0 : done === total ? 100 : Math.min(99, Math.max(1, Math.round((done / total) * 100)));
  return {
    total,
    done,
    printing,
    issue,
    waiting,
    fractions: { done: share(done), printing: share(printing), issue: share(issue), waiting: share(waiting) },
    donePercent,
  };
}

// ─── Selection ────────────────────────────────────────────────────────────────

/** Keys the board has now (a picked item that emptied, e.g. by the search, no longer filters). */
export function presentQueueKeys(tree: QueueTree): Set<QueueKey> {
  const out = new Set<QueueKey>();
  for (const s of tree.sections) {
    out.add(s.key);
    for (const i of s.items) out.add(i.key);
  }
  return out;
}

/** The saved selection reduced to what is on the board; empty = «Все». */
export function effectiveSelection(tree: QueueTree, saved: readonly QueueKey[]): QueueKey[] {
  const present = presentQueueKeys(tree);
  return saved.filter((k) => present.has(k));
}

/**
 * A click on a queue row. A plain click picks only that row; Ctrl/⌘ + click
 * adds or removes it. A whole section and its own items are never picked
 * together: picking the section drops its items; removing one item of a picked
 * section keeps its other items.
 */
export function clickQueueKey(tree: QueueTree, current: readonly QueueKey[], key: QueueKey | null, additive: boolean): QueueKey[] {
  if (key === null) return [];
  if (!additive) return [key];
  const sel = effectiveSelection(tree, current);
  const parsed = parseQueueKey(key);
  if (!parsed) return sel;
  if (parsed.kind === "section") {
    const ownItems = (k: QueueKey) => {
      const p = parseQueueKey(k);
      return p?.kind === "item" && p.section === parsed.section;
    };
    if (sel.includes(key)) return sel.filter((k) => k !== key);
    return [...sel.filter((k) => !ownItems(k)), key];
  }
  const sectionKey = sectionQueueKey(parsed.section);
  if (sel.includes(sectionKey)) {
    // Remove this item from the whole section: its other items stay picked.
    const node = tree.sections.find((s) => s.key === sectionKey);
    const others = (node?.items ?? []).map((i) => i.key).filter((k) => k !== key);
    return [...sel.filter((k) => k !== sectionKey), ...others];
  }
  if (sel.includes(key)) return sel.filter((k) => k !== key);
  return [...sel, key];
}

/**
 * «Показать все» under a search is temporary (owner, 2026-12-17): while the
 * search is on, the board shows every queue; the saved pick (`wb-queue`) is
 * left as it was and comes back once the search is cleared.
 */
export interface SearchShowAll {
  /** A search is on (the server already filtered the board). */
  searching: boolean;
  /** «Показать все» was pressed during this search. */
  showAll: boolean;
}

/** What the board shows: the saved pick, cut to what is on the board, or everything during a «Показать все» search. */
export function boardSelection(tree: QueueTree, saved: readonly QueueKey[], search: SearchShowAll): QueueKey[] {
  if (search.searching && search.showAll) return [];
  return effectiveSelection(tree, saved);
}

/**
 * The saved pick to write back once the board shows that some of it emptied
 * (e.g. the last pen was handed over): otherwise «Ручки» would come back by
 * itself when a new pen arrives. Null = nothing to write. Never during a
 * search (the search hides rows only for a while) or before the board loaded.
 */
export function selectionToPersist(
  tree: QueueTree,
  saved: readonly QueueKey[],
  board: { searching: boolean; loaded: boolean },
): QueueKey[] | null {
  if (board.searching || !board.loaded) return null;
  const trimmed = effectiveSelection(tree, saved);
  return trimmed.length === saved.length ? null : trimmed;
}

/** The «Показать все» flag after the search box changed: clearing the search ends it. */
export function showAllAfterSearchInput(showAll: boolean, searchText: string): boolean {
  return searchText.trim() === "" ? false : showAll;
}

/**
 * What a phone chip row scrolls to: the first row (sections) follows the
 * picked sections, the second (items) the exact pick. The row scrolls only
 * when this changes — never on a board refresh or a keystroke.
 */
export function chipRowActiveKey(selection: readonly QueueKey[], row: 0 | 1): string {
  if (row === 1) return selection.join(",");
  if (selection.length === 0) return "all";
  const sections = new Set(selection.map((k) => parseQueueKey(k)?.section ?? k));
  return [...sections].join(",");
}

/** Is the row picked (directly, or as an item of a picked section)? `selection` must be effective. */
export function isQueueKeySelected(selection: readonly QueueKey[], key: QueueKey): boolean {
  if (selection.includes(key)) return true;
  const p = parseQueueKey(key);
  return p?.kind === "item" && selection.includes(sectionQueueKey(p.section));
}

// ─── What the right side shows ────────────────────────────────────────────────

export interface QueueViewSection {
  node: QueueSectionNode;
  /** The whole section is shown (all its items). */
  whole: boolean;
  /** Items shown (all of them for a whole section); empty for a section without items. */
  items: QueueItemNode[];
  /**
   * The section cut to what is shown: its groups / subcategories / totals.
   * Section-wide tools (pillow / puzzle sheets) take this, so they appear only
   * when their lines are on screen.
   */
  section: WorkshopBoardSection;
}

function viewSection(node: QueueSectionNode, items: QueueItemNode[], whole: boolean): WorkshopBoardSection {
  if (whole || items.length === 0) return node.section;
  const keys = new Set(items.flatMap((i) => i.subcategories));
  const subcategories = (node.section.subcategories ?? []).filter((c) => keys.has(c.key));
  const groups = subcategories.flatMap((c) => c.groups);
  const film = items.find((i) => i.item === "uv_dtf");
  // Orders: each once, even when its lines sit in two shown items.
  const orderCount = new Set(groups.flatMap((g) => g.lines.map((l) => l.orderId))).size;
  return {
    ...node.section,
    groups,
    subcategories,
    totals: { ...sumAggregates(items.map((i) => i.totals)), orderCount },
    ...(film && node.section.uvDtf ? { uvDtf: node.section.uvDtf } : { uvDtf: undefined }),
  };
}

/** The sections (whole or some items) the right side draws for an effective selection; empty selection = all. */
export function selectQueueView(tree: QueueTree, selection: readonly QueueKey[]): QueueViewSection[] {
  const out: QueueViewSection[] = [];
  for (const node of tree.sections) {
    const whole = selection.length === 0 || selection.includes(node.key);
    const items = whole ? node.items : node.items.filter((i) => selection.includes(i.key));
    if (!whole && items.length === 0) continue;
    out.push({ node, whole, items, section: viewSection(node, items, whole) });
  }
  return out;
}

/** Lines the selection hides (e.g. found by the search in another queue item). */
export function hiddenLineCount(tree: QueueTree, view: readonly QueueViewSection[]): number {
  const shown = view.reduce((n, v) => n + v.section.totals.lineCount, 0);
  return Math.max(0, tree.lineCount - shown);
}

// ─── Desktop column height ───────────────────────────────────────────────────

/**
 * Max height of the pinned queue column (desktop): from below the admin
 * header to the screen bottom, or to the end of the board when the page
 * footer is already on screen — so the end of the board never pushes the
 * column up under the header; the column scrolls inside instead.
 */
export function queueColumnMaxHeight(m: {
  viewportHeight: number;
  /** Where the column is pinned: under the admin header (its resolved sticky `top`, px). */
  stickyTop: number;
  /** Bottom of the board grid (the sticky column's container). */
  containerBottom: number;
  /** Space kept at the screen bottom (px). */
  gap: number;
}): number {
  const bottom = Math.min(m.viewportHeight - m.gap, m.containerBottom);
  return Math.max(160, Math.floor(bottom - m.stickyTop));
}

// ─── Saved selection ─────────────────────────────────────────────────────────

/**
 * Old section keys saved by the overview tiles → queue keys. Notebooks, pens
 * and UV-DTF became items of «UV», mugs (sublimation mugs) an item of
 * «Сублимация» (2026-12-17).
 */
const LEGACY_SECTION_TO_QUEUE: Partial<Record<BoardSectionKey, QueueKey>> = {
  notebook: itemQueueKey("uv_print", "notebook"),
  pen: itemQueueKey("uv_print", "pen"),
  uv_dtf: itemQueueKey("uv_print", "uv_dtf"),
  mug: itemQueueKey("sublimation_print", "mug"),
};

function legacyToQueue(list: string): QueueKey[] {
  const out: QueueKey[] = [];
  for (const raw of list.split(",")) {
    if (!isBoardSectionKey(raw)) continue;
    const key: QueueKey = LEGACY_SECTION_TO_QUEUE[raw] ?? sectionQueueKey(raw);
    if (!out.includes(key)) out.push(key);
  }
  return dropItemsOfPickedSections(out);
}

function dropItemsOfPickedSections(keys: QueueKey[]): QueueKey[] {
  return keys.filter((k) => {
    const p = parseQueueKey(k);
    return !(p?.kind === "item" && keys.includes(sectionQueueKey(p.section)));
  });
}

/**
 * Reads the saved queue selection. `queue` is the comma list under the queue
 * key; when it was never saved, the overview tiles' filter (`sections`, then
 * the older `types`) is moved over.
 */
export function parseSavedQueue(queue: string | null, sections: string | null, types: string | null): QueueKey[] {
  if (queue !== null) {
    const out: QueueKey[] = [];
    for (const raw of queue.split(",")) {
      const p = parseQueueKey(raw);
      if (!p) continue;
      const key = p.kind === "section" ? sectionQueueKey(p.section) : itemQueueKey(p.section, p.item);
      if (!out.includes(key)) out.push(key);
    }
    return dropItemsOfPickedSections(out);
  }
  if (sections !== null) return legacyToQueue(sections);
  if (types) return legacyToQueue(types);
  return [];
}

// ─── «Показать на доске» ─────────────────────────────────────────────────────

export interface ShowOnBoardTarget {
  /** Selection to apply (unchanged when the line is already shown). */
  selection: QueueKey[];
  /** The exact line to scroll to and highlight. */
  orderLineId: string;
}

function linesOf(groups: readonly WorkshopBoardGroup[]): WorkshopBoardLine[] {
  return groups.flatMap((g) => g.lines);
}

/**
 * Where «Показать на доске» goes: the line opened in «Весь заказ» (or, when it
 * left the board, the order's first line on the board). If the current
 * selection hides it, the queue switches to the item holding it (the section
 * when it has no items). Null when nothing of the order is on the board.
 */
export function showOnBoardTarget(
  tree: QueueTree,
  selection: readonly QueueKey[],
  orderId: string,
  orderLineId: string | null,
): ShowOnBoardTarget | null {
  type Place = { line: WorkshopBoardLine; key: QueueKey };
  const places: Place[] = [];
  for (const s of tree.sections) {
    if (s.items.length > 0) {
      for (const i of s.items) for (const line of linesOf(i.groups)) places.push({ line, key: i.key });
    } else {
      for (const line of linesOf(s.section.groups)) places.push({ line, key: s.key });
    }
  }
  const ofOrder = places.filter((p) => p.line.orderId === orderId);
  if (ofOrder.length === 0) return null;
  const target = ofOrder.find((p) => p.line.orderLineId === orderLineId) ?? ofOrder[0]!;
  const sel = effectiveSelection(tree, selection);
  const shown = sel.length === 0 || isQueueKeySelected(sel, target.key);
  return { selection: shown ? [...sel] : [target.key], orderLineId: target.line.orderLineId };
}

// ─── UV-DTF: what the film goes on ───────────────────────────────────────────

export type UvDtfTarget =
  | { kind: "notebook" | "mug" | "sticker" }
  /** Another item: its stock name or the client's description (null = unknown). */
  | { kind: "other"; name: string | null };

/** For a UV-DTF line card: «→ блокнот», «→ кружка», «→ наклейки», «→ <изделие>»; null for other lines. */
export function uvDtfTarget(line: Pick<WorkshopBoardLine, "facts">): UvDtfTarget | null {
  if (!isUvDtfFacts(line.facts)) return null;
  switch (boardSubcategoryKey(line.facts)) {
    case "uv_dtf_notebook":
      return { kind: "notebook" };
    case "uv_dtf_mug":
      return { kind: "mug" };
    case "uv_dtf_sticker":
      return { kind: "sticker" };
    case "uv_dtf_other": {
      const f = line.facts;
      const name = f.kind === "uv" ? (f.data.itemName ?? f.data.clientItemDescription ?? null) : null;
      return { kind: "other", name: name?.trim() ? name.trim() : null };
    }
    default:
      return null;
  }
}
