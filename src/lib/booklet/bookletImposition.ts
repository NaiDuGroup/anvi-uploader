/**
 * A5 booklet on a wire spiral («Книжка A5 на спирали»): which uploaded page
 * goes where on the A4+ sheets the Ricoh prints, so that after printing,
 * one guillotine pass and stacking the pages come out in order.
 *
 * Book: A5 portrait 148 × 210, spiral on the LEFT long edge — or A5
 * landscape 210 × 148, spiral on the LEFT short edge (`BookletOrientation`).
 * Both use the same sheet, slots, PDF page and duplex; only the turn of the
 * page in its slot differs, and it is derived, not special-cased (see
 * «Orientation on the sheet» below). Files P1…PN in
 * the operator's order. P1 = front cover (one-sided, thick paper, own PDF);
 * optionally PN = back cover (one-sided, printed side outward, same PDF).
 * Every other page is the inner block, two-sided: leaf i front = next page,
 * back = the page after (odd count → the last back is blank).
 *
 * Sheet geometry is the A5 flyer's (same bleed, frame and scale): A4+
 * 225 × 320 portrait, trim + 2 mm bleed per side, gap 0, the two A5s turned
 * 90° one above the other, the block centred (`computeBusinessCardSheetLayout`).
 * The PDF page is that sheet laid landscape (`landscapeTurnMatrix`), so the
 * operator sees the two A5s upright side by side: slot 0 right, slot 1 left.
 *
 * Duplex: unlike flyers (backs drawn upside down for a long-edge flip), the
 * booklet has NO upside-down page. Every back is drawn exactly as the reader
 * sees it after turning the sheet over like a book page, about the vertical
 * axis of the landscape page (short-edge flip; the workshop often feeds the
 * 300 g paper by hand: fronts, then the stack turned over left to right, then
 * backs). On the landscape page (W = 320) a point (x, y) of the back lies
 * behind the point (W − x, y) of the front, so the back of the right-hand
 * front slot is the left-hand slot of the back page and vice versa; the
 * content stays upright (head up) and the spine, on the left of the fronts,
 * is on the right of the backs. `bookletImposition.test.ts` checks it by
 * simulating the turn on the landscape page.
 *
 * Landscape booklet: a 210 × 148 page fits the 210 × 148 slot unturned, so
 * it stands head up on the portrait sheet = head RIGHT on the landscape PDF
 * page, its spine (left short edge) at the top of the PDF page. Turning a
 * leaf over the spiral is still a flip about an axis parallel to the page's
 * head, and on the PDF page that axis is now horizontal while the duplex
 * turn is about the vertical one: so the back, to keep the head on the same
 * physical edge, is drawn head LEFT on its PDF page (half a turn from the
 * front on the sheet), spine again at the top. The tests simulate it too.
 */

import { computeBusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import {
  BUSINESS_CARD_SHEET_HEIGHT_CM,
  BUSINESS_CARD_SHEET_WIDTH_CM,
} from "@/lib/businessCard/businessCardConstants";
import type { BookletOrientation } from "./bookletSource";
import {
  findSheetProductPreset,
  sheetFootprintFromTrim,
  sheetProductConfig,
} from "@/lib/sheetProduct/sheetProductConfig";

export const BOOKLET_MAX_PAGES = 200;
export const BOOKLET_MAX_COPIES = 500;
/** Spiral holes zone along the spine (mm): keep text out of it. */
export const BOOKLET_SPINE_ZONE_MM = 8;

export interface RectMm {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export interface BookletGeometry {
  /** Booklet orientation the trim below belongs to. */
  orientation: BookletOrientation;
  /** A4+ portrait, as the printer is fed. */
  sheetWidthMm: number;
  sheetHeightMm: number;
  /** One page's trim, upright (as the reader holds it): portrait 148 × 210, landscape 210 × 148. */
  trimWidthMm: number;
  trimHeightMm: number;
  /** Bleed per side, as A5 flyers. */
  bleedMm: number;
  /** Trim + bleed of each A5 on the portrait sheet (mm, top-left origin), flyer order: top, bottom. */
  slots: readonly [RectMm, RectMm];
  /** The whole printed block: the grey guillotine frame is drawn around it, as for flyers. */
  block: RectMm;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * The A5 flyer sheet: the same numbers the flyer «Скачать макет» uses. The
 * sheet and slots are the same for both orientations; only the page trim
 * (upright) is swapped for a landscape booklet.
 */
export function bookletGeometry(orientation: BookletOrientation = "portrait"): BookletGeometry {
  const preset = findSheetProductPreset("flyer", "flyer_a5");
  if (!preset) throw new Error("flyer_a5 preset missing");
  const bleedCm = sheetProductConfig("flyer").bleedCm;
  const layout = computeBusinessCardSheetLayout({
    sheetWidthCm: BUSINESS_CARD_SHEET_WIDTH_CM,
    sheetHeightCm: BUSINESS_CARD_SHEET_HEIGHT_CM,
    ...sheetFootprintFromTrim(preset.trimWidthCm, preset.trimHeightCm, bleedCm),
  });
  if (layout.cardsPerSheet !== 2 || !layout.rotated || layout.columns !== 1) {
    throw new Error("A5 flyer grid is no longer 2 turned A5 one above the other");
  }
  const slots = layout.placements.map((p) => ({
    xMm: round3(p.xCm * 10),
    yMm: round3(p.yCm * 10),
    widthMm: round3(p.widthCm * 10),
    heightMm: round3(p.heightCm * 10),
  })) as unknown as [RectMm, RectMm];
  const first = slots[0];
  const last = slots[1];
  const portraitW = round3(Math.min(preset.trimWidthCm, preset.trimHeightCm) * 10);
  const portraitH = round3(Math.max(preset.trimWidthCm, preset.trimHeightCm) * 10);
  return {
    orientation,
    sheetWidthMm: round3(layout.sheetWidthCm * 10),
    sheetHeightMm: round3(layout.sheetHeightCm * 10),
    trimWidthMm: orientation === "landscape" ? portraitH : portraitW,
    trimHeightMm: orientation === "landscape" ? portraitW : portraitH,
    bleedMm: round3(bleedCm * 10),
    slots,
    block: {
      xMm: first.xMm,
      yMm: first.yMm,
      widthMm: first.widthMm,
      heightMm: round3(last.yMm + last.heightMm - first.yMm),
    },
  };
}

// ─── Orientation on the sheet ──────────────────────────────────────────────
//
// Vectors in PORTRAIT sheet coordinates (mm, x right, y DOWN), as the slots.
// A page is drawn into a slot turned: 0 = as it is (head up on the portrait
// sheet = right on the landscape PDF page), -1 = a quarter counter-clockwise
// (head left on the sheet = up on the PDF page), +1 = a quarter clockwise
// (head right on the sheet = down on the PDF page), 2 = half a turn (head
// down on the sheet = left on the PDF page).

export type QuarterTurn = -1 | 0 | 1 | 2;
export const QUARTER_TURNS: readonly QuarterTurn[] = [0, -1, 1, 2];
export interface Vec {
  x: number;
  y: number;
}

/** Where an upright page's direction `v` points after the turn. */
export function turnVector(turn: QuarterTurn, v: Vec): Vec {
  // y-down: clockwise (x, y) → (−y, x); counter-clockwise (x, y) → (y, −x); half (x, y) → (−x, −y).
  switch (turn) {
    case 1:
      return { x: -v.y || 0, y: v.x };
    case -1:
      return { x: v.y, y: -v.x || 0 };
    case 2:
      return { x: -v.x || 0, y: -v.y || 0 };
    default:
      return { x: v.x, y: v.y };
  }
}

export const UP: Vec = { x: 0, y: -1 };
export const LEFT: Vec = { x: -1, y: 0 };
export const RIGHT: Vec = { x: 1, y: 0 };

const sameVec = (a: Vec, b: Vec): boolean => a.x === b.x && a.y === b.y;

/**
 * Portrait sheet → landscape PDF page (both y down): the sheet turned 90°
 * clockwise, top of the sheet → right edge of the page (`landscapeTurnMatrix`).
 */
export function toLandscapeVector(v: Vec): Vec {
  return turnVector(1, v);
}

/** Rect of the portrait sheet on the landscape page (mm, top-left origin, y down). */
export function toLandscapeRect(r: RectMm, sheetHeightMm: number): RectMm {
  return {
    xMm: round3(sheetHeightMm - r.yMm - r.heightMm),
    yMm: r.xMm,
    widthMm: r.heightMm,
    heightMm: r.widthMm,
  };
}

/**
 * Landscape page: a back-page direction seen through the paper from the front
 * (the sheet turned over about the page's vertical axis: x → −x).
 */
export function throughPaper(v: Vec): Vec {
  return { x: -v.x || 0, y: v.y };
}

/** Landscape page: the rect of the back page that lies behind `front` (x → W − x). */
export function rectBehind(front: RectMm, pageWidthMm: number): RectMm {
  return { ...front, xMm: round3(pageWidthMm - front.xMm - front.widthMm) };
}

/** The turns that lay the upright page trim exactly onto a slot's trim. */
function fittingTurns(geometry: BookletGeometry): QuarterTurn[] {
  const slot = geometry.slots[0];
  const slotW = slot.widthMm - 2 * geometry.bleedMm;
  const slotH = slot.heightMm - 2 * geometry.bleedMm;
  return QUARTER_TURNS.filter((turn) => {
    const quarter = turn === 1 || turn === -1;
    const w = quarter ? geometry.trimHeightMm : geometry.trimWidthMm;
    const h = quarter ? geometry.trimWidthMm : geometry.trimHeightMm;
    return Math.abs(w - slotW) < 0.01 && Math.abs(h - slotH) < 0.01;
  });
}

const PAGE_UP: Vec = { x: 0, y: -1 };

interface OrientationTurns {
  front: QuarterTurn;
  back: QuarterTurn;
}

const turnsCache = new Map<BookletOrientation, OrientationTurns>();

/**
 * Fronts (inner pages and covers): of the turns that fit the slot, the one
 * that stands the page head up on the PDF page if its shape allows (portrait:
 * the flyer's own turn, −1), otherwise the page as it is, head up on the
 * sheet the printer is fed (landscape: 0, head right on the PDF page).
 *
 * Backs: the fitting turn whose head, seen through the paper, points where
 * the front's head points (a leaf turned like a book page keeps its head;
 * the duplex turn is about the PDF page's vertical axis). Portrait: the
 * front's turn (backs upright too); landscape: half a turn from it.
 */
export function bookletTurns(orientation: BookletOrientation = "portrait"): OrientationTurns {
  const cached = turnsCache.get(orientation);
  if (cached) return cached;
  const fitting = fittingTurns(bookletGeometry(orientation));
  const front =
    fitting.find((turn) => sameVec(toLandscapeVector(turnVector(turn, UP)), PAGE_UP)) ??
    fitting.find((turn) => turn === 0);
  if (front == null) throw new Error(`booklet: no front turn for ${orientation}`);
  const want = toLandscapeVector(turnVector(front, UP));
  const back = fitting.find((turn) => sameVec(throughPaper(toLandscapeVector(turnVector(turn, UP))), want));
  if (back == null) throw new Error(`booklet: no back turn for ${orientation}`);
  const turns = { front, back };
  turnsCache.set(orientation, turns);
  return turns;
}

/** Portrait fronts: head left on the sheet, up on the PDF page — the flyer's own turn. */
export const FRONT_TURN: QuarterTurn = bookletTurns("portrait").front;

/** Portrait backs: the front's turn — upright on the PDF page too. */
export const BACK_TURN: QuarterTurn = bookletTurns("portrait").back;

/** Back-page slot behind each front slot, derived from the turn (left ↔ right on the PDF page). */
export function backSlotsBehind(geometry: BookletGeometry): [number, number] {
  const onPage = geometry.slots.map((r) => toLandscapeRect(r, geometry.sheetHeightMm));
  return onPage.map((front) => {
    const behind = rectBehind(front, geometry.sheetHeightMm);
    const index = onPage.findIndex(
      (r) => Math.abs(r.xMm - behind.xMm) < 0.01 && Math.abs(r.yMm - behind.yMm) < 0.01,
    );
    if (index < 0) throw new Error("slot grid is not symmetric");
    return index;
  }) as [number, number];
}

// ─── Pages, leaves, sheets ─────────────────────────────────────────────────

export type BookletPageRole =
  | { kind: "cover" }
  | { kind: "backCover" }
  | { kind: "inner"; leaf: number; side: "front" | "back" };

/** Role of each uploaded page (0-based list). Leaves are numbered from 1. */
export function bookletPageRoles(pageCount: number, backCover: boolean): BookletPageRole[] {
  const roles: BookletPageRole[] = [];
  const hasBack = backCover && pageCount >= 2;
  for (let i = 0; i < pageCount; i++) {
    if (i === 0) roles.push({ kind: "cover" });
    else if (hasBack && i === pageCount - 1) roles.push({ kind: "backCover" });
    else {
      const inner = i - 1;
      roles.push({ kind: "inner", leaf: Math.floor(inner / 2) + 1, side: inner % 2 === 0 ? "front" : "back" });
    }
  }
  return roles;
}

export interface BookletLeaf {
  /** 1-based. */
  leaf: number;
  /** 0-based page indexes; back null = blank. */
  front: number;
  back: number | null;
}

export type BookletPile = "A" | "B";

export interface BookletSlotContent {
  kind: "inner" | "cover" | "backCover";
  /** 0-based page index; null = the blank back of the last leaf. */
  page: number | null;
  /** Inner leaf (1-based); 0 for covers. */
  leaf: number;
  side: "front" | "back";
  /** Cut-and-stack piles: A goes on top of B. */
  pile?: BookletPile;
}

/** One printed side: content per slot in THAT page's own coordinates (null = empty slot). */
export type BookletSide = [BookletSlotContent | null, BookletSlotContent | null];

export interface BookletSheet {
  front: BookletSide;
  /** null = one-sided (covers). */
  back: BookletSide | null;
}

export type BookletBlockMode = "stack" | "pairs";

export interface BookletPlan {
  pageCount: number;
  copies: number;
  /** Back cover in effect (asked and there are at least 2 pages). */
  backCover: boolean;
  roles: BookletPageRole[];
  leaves: BookletLeaf[];
  /** null when there is no inner page. */
  block: {
    mode: BookletBlockMode;
    sheets: BookletSheet[];
    /** Times the block PDF is printed (collated). */
    runs: number;
    /** Book blocks that come out (pairs: one more than asked for odd copies). */
    booksMade: number;
  } | null;
  cover: {
    sheets: BookletSheet[];
    runs: number;
    /** Front covers that come out. */
    coversMade: number;
  };
  /** Extra books (pairs + odd copies): «получится N+1, один лишний». */
  extraBooks: number;
}

function innerContent(leaf: BookletLeaf, side: "front" | "back", pile?: BookletPile): BookletSlotContent {
  return {
    kind: "inner",
    page: side === "front" ? leaf.front : leaf.back,
    leaf: leaf.leaf,
    side,
    ...(pile ? { pile } : {}),
  };
}

/** Put front contents in their slots and each back behind its own front. */
function duplexSheet(
  fronts: readonly [BookletSlotContent | null, BookletSlotContent | null],
  backs: readonly [BookletSlotContent | null, BookletSlotContent | null],
  behind: readonly [number, number],
): BookletSheet {
  const back: BookletSide = [null, null];
  backs.forEach((content, frontSlot) => {
    back[behind[frontSlot]!] = content;
  });
  return { front: [fronts[0], fronts[1]], back };
}

export function planBooklet(input: { pageCount: number; backCover: boolean; copies: number }): BookletPlan {
  const pageCount = Math.max(0, Math.floor(input.pageCount));
  const copies = Math.max(1, Math.floor(input.copies) || 1);
  const roles = bookletPageRoles(pageCount, input.backCover);
  const backCover = roles.some((r) => r.kind === "backCover");
  const geometry = bookletGeometry();
  const behind = backSlotsBehind(geometry);

  const leaves: BookletLeaf[] = [];
  roles.forEach((role, page) => {
    if (role.kind !== "inner") return;
    if (role.side === "front") leaves.push({ leaf: role.leaf, front: page, back: null });
    else leaves[role.leaf - 1]!.back = page;
  });

  let block: BookletPlan["block"] = null;
  let extraBooks = 0;
  const L = leaves.length;
  if (L > 0) {
    const sheets: BookletSheet[] = [];
    if (copies === 1) {
      // Cut and stack: slot 1 holds leaves 1…S, slot 2 leaves S+1…L.
      const S = Math.ceil(L / 2);
      for (let s = 0; s < S; s++) {
        const a = leaves[s]!;
        const b = leaves[s + S];
        sheets.push(
          duplexSheet(
            [innerContent(a, "front", "A"), b ? innerContent(b, "front", "B") : null],
            [innerContent(a, "back", "A"), b ? innerContent(b, "back", "B") : null],
            behind,
          ),
        );
      }
      block = { mode: "stack", sheets, runs: 1, booksMade: 1 };
    } else {
      // Pairs: the same leaf twice; every cut gives two whole blocks.
      for (const leaf of leaves) {
        sheets.push(
          duplexSheet(
            [innerContent(leaf, "front"), innerContent(leaf, "front")],
            [innerContent(leaf, "back"), innerContent(leaf, "back")],
            behind,
          ),
        );
      }
      const runs = Math.ceil(copies / 2);
      block = { mode: "pairs", sheets, runs, booksMade: runs * 2 };
      extraBooks = runs * 2 - copies;
    }
  }

  const front: BookletSlotContent = { kind: "cover", page: 0, leaf: 0, side: "front" };
  let cover: BookletPlan["cover"];
  if (pageCount === 0) {
    cover = { sheets: [], runs: 0, coversMade: 0 };
  } else if (backCover) {
    const back: BookletSlotContent = { kind: "backCover", page: pageCount - 1, leaf: 0, side: "front" };
    cover = { sheets: [{ front: [front, back], back: null }], runs: copies, coversMade: copies };
  } else if (copies === 1) {
    cover = { sheets: [{ front: [front, null], back: null }], runs: 1, coversMade: 1 };
  } else {
    const runs = Math.ceil(copies / 2);
    cover = { sheets: [{ front: [front, front], back: null }], runs, coversMade: runs * 2 };
  }

  return { pageCount, copies, backCover, roles, leaves, block, cover, extraBooks };
}

/**
 * Turn of a page drawn into a slot ({@link bookletTurns}). Portrait: fronts
 * and backs alike stand upright on the PDF page (head up; see the file
 * comment). Landscape: fronts head right, backs head left on the PDF page.
 * The back cover is one-sided: it is drawn like every other picture on the
 * cover sheet, and turned over top-to-bottom when the book is assembled.
 */
export function contentTurn(side: "front" | "back", orientation: BookletOrientation = "portrait"): QuarterTurn {
  const turns = bookletTurns(orientation);
  return side === "back" ? turns.back : turns.front;
}

/**
 * Direction (portrait sheet coordinates) of the spine edge of the drawn page.
 * Portrait: fronts at the bottom of their slot (left on the PDF page), backs
 * at the top (right on the PDF page). Landscape: fronts and backs at the left
 * of the slot (top of the PDF page). After the turn about the PDF page's
 * vertical axis that is the same physical edge of the leaf.
 */
export function spineDirection(
  content: Pick<BookletSlotContent, "kind" | "side">,
  orientation: BookletOrientation = "portrait",
): Vec {
  const turn = contentTurn(content.side, orientation);
  // Reading a page: fronts and the front cover have the spine on the left,
  // backs and the back cover (seen from outside) on the right.
  const upright = content.kind === "backCover" || content.side === "back" ? RIGHT : LEFT;
  return turnVector(turn, upright);
}

// ─── Slug (outside the trim and the bleed) ─────────────────────────────────

/** Nearest the printer may print to the sheet edge (mm). */
export const BOOKLET_SLUG_MIN_EDGE_MM = 4.5;
export const BOOKLET_SLUG_SIZE_PT = 5;
/** Helvetica: ascender above, descender below the baseline (em). */
const SLUG_ASCENT_EM = 0.718;
const SLUG_DESCENT_EM = 0.207;
/** Air between the slug and the bleed edge. */
const SLUG_CLEARANCE_MM = 0.3;
const PT_TO_MM = 25.4 / 72;

export interface BookletSlugPlacement {
  /** Baseline start (mm, portrait sheet, top-left origin). */
  xMm: number;
  yMm: number;
  sizePt: number;
}

/**
 * Slug of a slot in the sheet margin next to it (above the top slot, below
 * the bottom one; on the landscape PDF page: right of the right-hand slot,
 * left of the left-hand one, reading top to bottom on every page), only if
 * it stays at least {@link BOOKLET_SLUG_MIN_EDGE_MM} from the sheet edge and
 * clear of the bleed; otherwise null. It names what the slot holds on that
 * side, so on a back it names the leaf behind the opposite front slot.
 */
export function bookletSlugPlacement(geometry: BookletGeometry, slot: number): BookletSlugPlacement | null {
  const rect = geometry.slots[slot];
  if (!rect) return null;
  const size = BOOKLET_SLUG_SIZE_PT;
  const ascent = SLUG_ASCENT_EM * size * PT_TO_MM;
  const descent = SLUG_DESCENT_EM * size * PT_TO_MM;
  const above = rect.yMm < geometry.sheetHeightMm - rect.yMm - rect.heightMm;
  const margin = above ? rect.yMm : geometry.sheetHeightMm - rect.yMm - rect.heightMm;
  if (margin - SLUG_CLEARANCE_MM - ascent - descent < BOOKLET_SLUG_MIN_EDGE_MM) return null;
  const yMm = above
    ? rect.yMm - SLUG_CLEARANCE_MM - descent
    : rect.yMm + rect.heightMm + SLUG_CLEARANCE_MM + ascent;
  return { xMm: round3(rect.xMm + 6), yMm: round3(yMm), sizePt: size };
}

/** ASCII slug text, e.g. «p.4 | leaf 2 back | sheet 2/6 | pile A | booklet 12p». */
export function bookletSlugText(
  content: BookletSlotContent,
  ctx: { sheet: number; sheets: number; pageCount: number; orientation?: BookletOrientation },
): string {
  const parts: string[] = [];
  if (content.kind === "cover") {
    parts.push("p.1 front cover", "one-sided, thick paper");
  } else if (content.kind === "backCover") {
    parts.push(`p.${(content.page ?? 0) + 1} back cover`, "one-sided, print side OUT");
  } else {
    parts.push(content.page == null ? "blank" : `p.${content.page + 1}`, `leaf ${content.leaf} ${content.side}`);
  }
  parts.push(`sheet ${ctx.sheet + 1}/${ctx.sheets}`);
  if (content.pile) parts.push(`pile ${content.pile}`);
  parts.push(ctx.orientation === "landscape" ? `landscape booklet ${ctx.pageCount}p, spiral on short edge` : `booklet ${ctx.pageCount}p`);
  return parts.join(" | ");
}

// ─── Download names ────────────────────────────────────────────────────────

/** ASCII download name; a landscape booklet says so (the history keeps only the name). */
export function bookletFileName(input: {
  pageCount: number;
  copies: number;
  part: "block" | "cover";
  sheets: number;
  orientation?: BookletOrientation;
}): string {
  const kind = input.orientation === "landscape" ? "booklet-a5-landscape" : "booklet-a5";
  return `${kind}-${input.pageCount}p-${input.copies}pcs-${input.part}-${input.sheets}sheets.pdf`;
}
