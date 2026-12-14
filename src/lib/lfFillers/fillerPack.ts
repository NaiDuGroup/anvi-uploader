/**
 * Places the studio's own pieces («Для остатков») into the empty spots of a
 * finished roll layout. Pure and deterministic.
 *
 * Client pieces never move and the roll never gets longer: the free area is
 * what their slots leave of the strip, and fillers only go there. Slots follow
 * `packGroupTiles`: a piece takes its size plus half a gap on every side,
 * clipped to the printable width when it is as wide as the roll.
 *
 * A long layout is printed as parts; every filler belongs to one part and stays
 * inside it.
 */
import { slotCross, type GroupTilePackPlacement } from "@/lib/largeFormat/groupTilePack";
import { ROLL_LAYOUT_MAX_PAGE_CM, type LayoutPdfPage } from "@/lib/largeFormat/rollLayoutParts";

const EPS = 1e-6;
/** More fillers than this on one layout is not a leftover any more. */
export const LF_FILLER_MAX_PIECES = 300;
/** From this share of its limit a design counts as well stocked: it no longer goes first for its size. */
const WELL_STOCKED = 0.8;
/** Designs at least this share of the largest one that fits compete with it on equal terms. */
const SAME_SIZE_CLASS = 0.5;
/** Every copy already on this layout weighs like this share of the limit: other designs get their turn. */
const REPEAT_WEIGHT = 0.25;

export const LF_FILLER_TILE_PREFIX = "filler::";

export interface FillerDesignCandidate {
  id: string;
  title: string;
  /** Footprint on the roll: finished size plus the canvas margin. */
  widthCm: number;
  heightCm: number;
  stockLimit: number;
  onShelf: number;
}

/** A filler on the roll, in the coordinates of the whole layout. */
export interface FillerPiece extends GroupTilePackPlacement {
  designId: string;
  partIndex: number;
}

/** A part of the layout on the roll (cm along it). */
export interface FillerPart {
  startCm: number;
  endCm: number;
  /** A part longer than a PDF page takes no fillers: its pages would be split again. */
  usable: boolean;
}

export interface FillerLayout {
  placements: readonly GroupTilePackPlacement[];
  printableWidthCm: number;
  totalAlongCm: number;
  gapCm: number;
  parts: readonly FillerPart[];
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface Orientation {
  rotated: boolean;
  w: number;
  h: number;
  /** Slot (with gap). */
  iw: number;
  ih: number;
}

/** Where each part of {@link splitRollLayoutParts} lies on the whole layout. */
export function fillerParts(
  placements: readonly GroupTilePackPlacement[],
  parts: readonly LayoutPdfPage[],
  totalAlongCm: number,
  maxPartCm: number = ROLL_LAYOUT_MAX_PAGE_CM,
): FillerPart[] {
  const yById = new Map(placements.map((p) => [p.tileId, p.yCm]));
  return parts.map((part) => {
    const anchor = part.placements[0];
    const startCm = anchor ? (yById.get(anchor.tileId) ?? anchor.yCm) - anchor.yCm : 0;
    return {
      startCm,
      endCm: Math.min(startCm + part.heightCm, totalAlongCm),
      usable: part.heightCm <= maxPartCm + EPS,
    };
  });
}

function slotOf(p: GroupTilePackPlacement, gapCm: number, printableWidthCm: number): Rect {
  const half = gapCm / 2;
  return {
    x0: Math.max(0, p.xCm - half),
    y0: p.yCm - half,
    x1: Math.min(printableWidthCm, p.xCm + p.widthCm + half),
    y1: p.yCm + p.heightCm + half,
  };
}

function orientationsOf(d: FillerDesignCandidate, gapCm: number, printableWidthCm: number): Orientation[] {
  const list: Orientation[] = [];
  const natural = slotCross(d.widthCm, gapCm, printableWidthCm);
  if (natural != null) list.push({ rotated: false, w: d.widthCm, h: d.heightCm, iw: natural, ih: d.heightCm + gapCm });
  if (Math.abs(d.widthCm - d.heightCm) > EPS) {
    const turned = slotCross(d.heightCm, gapCm, printableWidthCm);
    if (turned != null) list.push({ rotated: true, w: d.heightCm, h: d.widthCm, iw: turned, ih: d.widthCm + gapCm });
  }
  return list;
}

const intersects = (a: Rect, b: Rect) =>
  a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.y0 < b.y1 - EPS && b.y0 < a.y1 - EPS;
const contains = (a: Rect, b: Rect) =>
  a.x0 <= b.x0 + EPS && a.y0 <= b.y0 + EPS && a.x1 >= b.x1 - EPS && a.y1 >= b.y1 - EPS;
const fitsIn = (o: Orientation, r: Rect) => o.iw <= r.x1 - r.x0 + EPS && o.ih <= r.y1 - r.y0 + EPS;

/** Maximal free rectangles after `slot` is taken; pieces too small for `useful` are dropped. */
function subtract(free: readonly Rect[], slot: Rect, useful: (r: Rect) => boolean): Rect[] {
  const kept: Rect[] = [];
  const cut: Rect[] = [];
  for (const r of free) {
    if (!intersects(r, slot)) {
      kept.push(r);
      continue;
    }
    if (slot.x0 > r.x0 + EPS) cut.push({ ...r, x1: slot.x0 });
    if (slot.x1 < r.x1 - EPS) cut.push({ ...r, x0: slot.x1 });
    if (slot.y0 > r.y0 + EPS) cut.push({ ...r, y1: slot.y0 });
    if (slot.y1 < r.y1 - EPS) cut.push({ ...r, y0: slot.y1 });
  }
  // Only the new pieces can lie inside another rectangle.
  const fresh = cut.filter(useful);
  for (let i = 0; i < fresh.length; i++) {
    const r = fresh[i]!;
    const covered =
      kept.some((k) => contains(k, r)) ||
      fresh.some((o, j) => j !== i && contains(o, r) && (!contains(r, o) || j < i));
    if (!covered) kept.push(r);
  }
  return kept;
}

type FreeByPart = Rect[][];

function freeAreas(layout: FillerLayout, pieces: readonly FillerPiece[], useful: (r: Rect) => boolean): FreeByPart {
  const { printableWidthCm, gapCm } = layout;
  // Every piece blocks every part: parts of offset columns may share a stretch of the roll.
  const slots = [...layout.placements, ...pieces].map((p) => slotOf(p, gapCm, printableWidthCm));
  return layout.parts.map((part) => {
    if (!part.usable) return [];
    const whole: Rect = { x0: 0, y0: part.startCm, x1: printableWidthCm, y1: part.endCm };
    let free = useful(whole) ? [whole] : [];
    for (const slot of slots) {
      if (free.length === 0) break;
      free = subtract(free, slot, useful);
    }
    return free;
  });
}

interface Spot {
  partIndex: number;
  x: number;
  y: number;
  o: Orientation;
}

/** How a spot is chosen among the free rectangles; every one is tried, the fullest layout wins. */
type SpotScore = (r: Rect, o: Orientation) => [number, number];
const SPOT_SCORES: readonly SpotScore[] = [
  // Tightest short side, then long side.
  (r, o) => {
    const dx = r.x1 - r.x0 - o.iw;
    const dy = r.y1 - r.y0 - o.ih;
    return [Math.min(dx, dy), Math.max(dx, dy)];
  },
  // Smallest rectangle that takes the piece.
  (r, o) => [(r.x1 - r.x0) * (r.y1 - r.y0) - o.iw * o.ih, Math.min(r.x1 - r.x0 - o.iw, r.y1 - r.y0 - o.ih)],
  // Top of the roll first.
  (r, o) => [r.y0 + o.ih, r.x0],
];

function bestSpot(free: FreeByPart, orientations: readonly Orientation[], score: SpotScore): Spot | null {
  let best: Spot | null = null;
  let bestKey: number[] = [];
  free.forEach((rects, partIndex) => {
    for (const r of rects) {
      for (const o of orientations) {
        if (!fitsIn(o, r)) continue;
        const key = [...score(r, o), r.y0, r.x0, o.rotated ? 1 : 0];
        if (best === null || isLess(key, bestKey)) {
          best = { partIndex, x: r.x0, y: r.y0, o };
          bestKey = key;
        }
      }
    }
  });
  return best;
}

function isLess(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) {
    if (a[i]! < b[i]! - EPS) return true;
    if (a[i]! > b[i]! + EPS) return false;
  }
  return false;
}

function countByDesign(pieces: readonly FillerPiece[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const p of pieces) counts.set(p.designId, (counts.get(p.designId) ?? 0) + 1);
  return counts;
}

/** Copies of a design that may still be laid out: limit − shelf − already on this layout. */
export function fillerCapacity(design: FillerDesignCandidate, onLayout: number): number {
  return Math.max(0, Math.floor(design.stockLimit) - Math.max(0, design.onShelf) - onLayout);
}

/** Share of the limit a design has (shelf + this layout). */
function stockShare(d: FillerDesignCandidate, onLayout: number): number {
  return d.stockLimit > 0 ? (d.onShelf + onLayout) / d.stockLimit : 1;
}

/** Lower goes first: the emptiest shelf, with other designs before another copy. */
function turn(d: FillerDesignCandidate, onLayout: number): number {
  return stockShare(d, onLayout) + REPEAT_WEIGHT * onLayout;
}

function nextTileNumber(pieces: readonly FillerPiece[]): number {
  let max = 0;
  for (const p of pieces) max = Math.max(max, Number(p.tileId.slice(LF_FILLER_TILE_PREFIX.length)) || 0);
  return max + 1;
}

function pieceAt(layout: FillerLayout, design: FillerDesignCandidate, spot: Spot, n: number): FillerPiece {
  return {
    tileId: `${LF_FILLER_TILE_PREFIX}${n}`,
    label: design.title,
    designId: design.id,
    partIndex: spot.partIndex,
    xCm: spot.x + (spot.o.iw - spot.o.w) / 2,
    yCm: spot.y + layout.gapCm / 2,
    widthCm: spot.o.w,
    heightCm: spot.o.h,
    rotated: spot.o.rotated,
  };
}

export type FillResult = {
  /** All fillers of the layout: the ones that were there plus the new ones. */
  pieces: FillerPiece[];
  added: number;
  /** Why nothing was added. */
  reason: null | "no_designs" | "limits_reached" | "nothing_fits";
};

/**
 * Fills the free spots. Larger designs go first while they fit, unless they are
 * well stocked already; among designs of a similar size the emptiest shelf
 * wins, and a design already on the layout waits for the others.
 */
export function fillLeftovers(
  layout: FillerLayout,
  designs: readonly FillerDesignCandidate[],
  existing: readonly FillerPiece[] = [],
): FillResult {
  if (designs.length === 0) return { pieces: [...existing], added: 0, reason: "no_designs" };
  const { gapCm, printableWidthCm } = layout;
  const onLayout = countByDesign(existing);
  const open = [...designs]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .filter((d) => d.widthCm > 0 && d.heightCm > 0 && fillerCapacity(d, onLayout.get(d.id) ?? 0) > 0)
    .map((design) => ({
      design,
      area: design.widthCm * design.heightCm,
      orientations: orientationsOf(design, gapCm, printableWidthCm),
    }));
  if (open.length === 0) return { pieces: [...existing], added: 0, reason: "limits_reached" };

  const useful = (r: Rect) => open.some((c) => c.orientations.some((o) => fitsIn(o, r)));
  const start = freeAreas(layout, existing, useful);

  let best: { pieces: FillerPiece[]; area: number } | null = null;
  for (const score of SPOT_SCORES) {
    let free = start;
    const counts = new Map(onLayout);
    const pieces = [...existing];
    let area = 0;
    let n = nextTileNumber(existing);
    while (pieces.length < LF_FILLER_MAX_PIECES) {
      const fitting = open.filter(
        (c) =>
          fillerCapacity(c.design, counts.get(c.design.id) ?? 0) > 0 &&
          free.some((rects) => rects.some((r) => c.orientations.some((o) => fitsIn(o, r)))),
      );
      if (fitting.length === 0) break;
      const wanted = fitting.filter((c) => stockShare(c.design, counts.get(c.design.id) ?? 0) < WELL_STOCKED);
      const reference = Math.max(...(wanted.length > 0 ? wanted : fitting).map((c) => c.area));
      const pick = fitting
        .filter((c) => c.area >= reference * SAME_SIZE_CLASS - EPS)
        .map((c) => ({ c, key: [turn(c.design, counts.get(c.design.id) ?? 0), -c.area] }))
        .reduce((a, b) => (isLess(b.key, a.key) ? b : a)).c;
      const spot = bestSpot(free, pick.orientations, score)!;
      const piece = pieceAt(layout, pick.design, spot, n++);
      pieces.push(piece);
      area += pick.area;
      counts.set(pick.design.id, (counts.get(pick.design.id) ?? 0) + 1);
      const slot: Rect = { x0: spot.x, y0: spot.y, x1: spot.x + spot.o.iw, y1: spot.y + spot.o.ih };
      free = free.map((rects) => subtract(rects, slot, useful));
    }
    if (best === null || area > best.area + EPS) best = { pieces, area };
  }
  const added = best!.pieces.length - existing.length;
  return { pieces: best!.pieces, added, reason: added > 0 ? null : "nothing_fits" };
}

/**
 * What can stand in the place of one filler: every other design with copies
 * left that fits the spot (the filler's place plus the free room around it),
 * each with the piece it would become.
 */
export function fillerReplacements(
  layout: FillerLayout,
  designs: readonly FillerDesignCandidate[],
  pieces: readonly FillerPiece[],
  tileId: string,
): Array<{ design: FillerDesignCandidate; piece: FillerPiece }> {
  const old = pieces.find((p) => p.tileId === tileId);
  if (!old) return [];
  const others = pieces.filter((p) => p.tileId !== tileId);
  const counts = countByDesign(others);
  const oldSlot = slotOf(old, layout.gapCm, layout.printableWidthCm);
  const spots = (freeAreas(layout, others, () => true)[old.partIndex] ?? []).filter((r) => intersects(r, oldSlot));
  const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

  const out: Array<{ design: FillerDesignCandidate; piece: FillerPiece; order: number[] }> = [];
  for (const design of designs) {
    const onLayout = counts.get(design.id) ?? 0;
    if (design.id === old.designId || fillerCapacity(design, onLayout) <= 0) continue;
    let best: { spot: Spot; key: number[] } | null = null;
    for (const r of spots) {
      for (const o of orientationsOf(design, layout.gapCm, layout.printableWidthCm)) {
        if (!fitsIn(o, r)) continue;
        // As close to the old place as the free room allows.
        const x = clamp(oldSlot.x0, r.x0, r.x1 - o.iw);
        const y = clamp(oldSlot.y0, r.y0, r.y1 - o.ih);
        const key = [Math.abs(x - oldSlot.x0) + Math.abs(y - oldSlot.y0), o.rotated ? 1 : 0, y, x];
        if (best === null || isLess(key, best.key)) best = { spot: { partIndex: old.partIndex, x, y, o }, key };
      }
    }
    if (!best) continue;
    out.push({
      design,
      piece: { ...pieceAt(layout, design, best.spot, 0), tileId },
      order: [turn(design, onLayout), -design.widthCm * design.heightCm],
    });
  }
  return out
    .sort((a, b) => (isLess(a.order, b.order) ? -1 : isLess(b.order, a.order) ? 1 : a.design.id < b.design.id ? -1 : 1))
    .map(({ design, piece }) => ({ design, piece }));
}

/** Why fillers cannot be printed on a page: off the page, or over another piece. */
export function fillerPlacementProblem(
  page: { widthCm: number; heightCm: number },
  clientPlacements: readonly GroupTilePackPlacement[],
  fillers: readonly GroupTilePackPlacement[],
  toleranceCm = 0.01,
): "outside" | "overlap" | null {
  const rect = (p: GroupTilePackPlacement): Rect => ({
    x0: p.xCm + toleranceCm,
    y0: p.yCm + toleranceCm,
    x1: p.xCm + p.widthCm - toleranceCm,
    y1: p.yCm + p.heightCm - toleranceCm,
  });
  const taken = clientPlacements.map(rect);
  for (const f of fillers) {
    const r = rect(f);
    if (r.x0 < 0 || r.y0 < 0 || r.x1 > page.widthCm || r.y1 > page.heightCm) return "outside";
    if (taken.some((o) => intersects(o, r))) return "overlap";
    taken.push(r);
  }
  return null;
}

/** Roll area of the layout (m²): free of client pieces, and what fillers take of it. */
export function fillerAreas(
  layout: Pick<FillerLayout, "placements" | "printableWidthCm" | "totalAlongCm">,
  pieces: readonly FillerPiece[],
): { freeM2: number; freePct: number; filledM2: number; filledPct: number } {
  const sum = (list: readonly GroupTilePackPlacement[]) => list.reduce((s, p) => s + p.widthCm * p.heightCm, 0);
  const total = layout.printableWidthCm * layout.totalAlongCm;
  const free = Math.max(0, total - sum(layout.placements));
  const filled = sum(pieces);
  return {
    freeM2: free / 10_000,
    freePct: total > 0 ? (free / total) * 100 : 0,
    filledM2: filled / 10_000,
    filledPct: free > 0 ? (filled / free) * 100 : 0,
  };
}

/** Changes whenever the client part of the layout does: fillers placed for another one are stale. */
export function fillerLayoutSignature(layout: FillerLayout, materialKind: string): string {
  const n = (v: number) => Math.round(v * 1000) / 1000;
  return JSON.stringify([
    materialKind,
    n(layout.printableWidthCm),
    n(layout.totalAlongCm),
    layout.placements.map((p) => [p.tileId, n(p.xCm), n(p.yCm), n(p.widthCm), n(p.heightCm)]),
  ]);
}

/** Fillers of one part in that part's own coordinates (its PDF page). */
export function fillersOnPart(pieces: readonly FillerPiece[], part: FillerPart, partIndex: number): FillerPiece[] {
  return pieces.filter((p) => p.partIndex === partIndex).map((p) => ({ ...p, yCm: p.yCm - part.startCm }));
}
