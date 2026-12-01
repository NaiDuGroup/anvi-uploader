/**
 * «Резка по контуру»: stickers laid out on cut frames for the Purcell cutter
 * (Illustrator + CameraCut). Pure and deterministic — the board modal (SVG
 * preview), the PDF route and the line pricing all call it with the same
 * pieces and get the same frames.
 *
 * Frame page = 370 mm wide × frame length (default 1000 mm, the last frame
 * shorter — see {@link planCutFrames}). Nothing may sit within 20 mm of any
 * edge (registration marks + cutter keep-out); pieces are 3 mm apart. All
 * selected lines of all orders are planned as ONE stream: orders follow each
 * other on a frame and continue on the next one; inside an order: line order,
 * then file name (natural sort). Every block gets a grey box + «#order».
 *
 * Coordinates are millimetres, origin at the top-left corner of the frame
 * page, y down. Reference: order 10898, 100×35 → 3 columns × 25 rows = 75
 * per frame, the grid centred (proven on the real cutter).
 */
import { LF_CUT_FRAME_DEFAULT_LENGTH_MM, LF_CUT_FRAME_WIDTH_MM } from "./lfContourCutTypes";

export const LF_CUT_KEEP_OUT_MM = 20;
export const LF_CUT_GAP_MM = 3;
/** Grey box around an order's block, this far from its pieces. */
export const LF_CUT_GROUP_BOX_PAD_MM = 2;
/** Vertical space between two order blocks on one frame (box + label + box). */
export const LF_CUT_GROUP_SPACING_MM = 8;
/** Horizontal space between the pieces of two blocks side by side (box 2 mm + 2 mm + box 2 mm). */
export const LF_CUT_BLOCK_SIDE_SPACING_MM = 6;
/** A grid + turned strip replaces a plain grid only when it holds this much more (10 %). */
export const LF_CUT_MIXED_MIN_GAIN = 0.1;
/** Frames per plan (safety cap). */
export const LF_CUT_MAX_FRAMES = 500;
/** Shortest (last) frame, mm. */
export const LF_CUT_MIN_FRAME_LENGTH_MM = 150;
/** The last frame keeps the full length unless cutting it short saves at least this much (mm). */
export const LF_CUT_SHORTEN_MIN_SAVING_MM = 50;
/** Short frame lengths are whole 10 mm. */
export const LF_CUT_FRAME_LENGTH_STEP_MM = 10;
/** «Печать на рулон одним файлом»: frames turned 90° and stacked with this gap (mm). */
export const LF_CUT_ROLL_GAP_MM = 10;
/** Longest roll PDF (mm); PDF pages stop at 200 in = 5080 mm. */
export const LF_CUT_ROLL_MAX_LENGTH_MM = 5000;

const EPS = 1e-6;

export interface CutFrameTile {
  /** Unique piece id, e.g. `${fileId}::${copy}`. */
  id: string;
  fileId: string;
  fileName: string;
  orderLineId: string;
  orderNumber: number;
  /** Line position inside its order (sort key). */
  lineIndex: number;
  /** Piece size as ordered (artwork orientation), mm. */
  widthMm: number;
  heightMm: number;
}

export interface CutFramePlacement {
  tileId: string;
  fileId: string;
  orderLineId: string;
  orderNumber: number;
  /** Top-left of the piece on the page, mm. */
  xMm: number;
  yMm: number;
  /** Size on the page (after rotation), mm. */
  widthMm: number;
  heightMm: number;
  /** Turned 90° clockwise: artwork width runs down the page. */
  rotated: boolean;
}

export interface CutFrameGroupBox {
  orderNumber: number;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export interface CutFrame {
  /** 0-based. */
  index: number;
  /** Page length of this frame (mm): the plan's length, the last frame shorter. */
  lengthMm: number;
  placements: CutFramePlacement[];
  groups: CutFrameGroupBox[];
  /** Distinct file ids on this frame (first-seen order). */
  fileIds: string[];
}

export interface CutFramePlan {
  frameWidthMm: number;
  /** Nominal frame length (every frame but the last). */
  frameLengthMm: number;
  keepOutMm: number;
  gapMm: number;
  frames: CutFrame[];
  /** Pieces larger than the usable area of a frame. */
  unplacedTileIds: string[];
}

export interface PlanCutFramesOptions {
  frameLengthMm?: number;
  frameWidthMm?: number;
  keepOutMm?: number;
  gapMm?: number;
}

/** Natural compare: «2.png» before «10.png». */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true, sensitivity: "base" }) || (a < b ? -1 : a > b ? 1 : 0);
}

interface Grid {
  w: number;
  h: number;
  rotated: boolean;
  cols: number;
}

function fitCount(length: number, size: number, gap: number): number {
  if (size <= 0) return 0;
  return Math.max(0, Math.floor((length + gap + EPS) / (size + gap)));
}

/** Best orientation for a uniform block: most pieces per full frame; ties → not rotated. */
function chooseGrid(w: number, h: number, usableW: number, usableH: number, gap: number): Grid | null {
  const opts: Grid[] = [];
  for (const [ow, oh, rotated] of [
    [w, h, false],
    [h, w, true],
  ] as const) {
    if (rotated && Math.abs(w - h) < EPS) continue;
    const cols = fitCount(usableW, ow, gap);
    const rows = fitCount(usableH, oh, gap);
    if (cols > 0 && rows > 0) opts.push({ w: ow, h: oh, rotated, cols });
  }
  let best: Grid | null = null;
  let bestCap = -1;
  for (const o of opts) {
    const cap = o.cols * fitCount(usableH, o.h, gap);
    if (cap > bestCap) {
      best = o;
      bestCap = cap;
    }
  }
  return best;
}

/** A run of the stream: consecutive pieces of one order with one size (a line, or same-size lines). */
interface Run {
  orderNumber: number;
  tiles: CutFrameTile[];
  w: number;
  h: number;
  /** Orientation with the most pieces per full frame (the 10898 grid). */
  preferRotated: boolean;
}

interface SkySeg {
  x0: number;
  x1: number;
  h: number;
}

/** Bottom-left skyline over the usable width (usable-area coordinates, y down). */
class Skyline {
  segs: SkySeg[];
  constructor(readonly width: number) {
    this.segs = [{ x0: 0, x1: width, h: 0 }];
  }
  heightOver(x: number, w: number): number {
    let h = 0;
    for (const s of this.segs) if (s.x1 > x + EPS && s.x0 < x + w - EPS) h = Math.max(h, s.h);
    return h;
  }
  raise(x0: number, x1: number, h: number): void {
    const out: SkySeg[] = [];
    for (const s of this.segs) {
      if (s.x1 <= x0 + EPS || s.x0 >= x1 - EPS) {
        out.push(s);
        continue;
      }
      if (s.x0 < x0 - EPS) out.push({ x0: s.x0, x1: x0, h: s.h });
      out.push({ x0: Math.max(s.x0, x0), x1: Math.min(s.x1, x1), h: Math.max(s.h, h) });
      if (s.x1 > x1 + EPS) out.push({ x0: x1, x1: s.x1, h: s.h });
    }
    // Merge equal neighbours so candidate positions stay few.
    const merged: SkySeg[] = [];
    for (const s of out) {
      const last = merged[merged.length - 1];
      if (last && Math.abs(last.h - s.h) < EPS && Math.abs(last.x1 - s.x0) < EPS) last.x1 = s.x1;
      else merged.push({ ...s });
    }
    this.segs = merged;
  }
}

/** One grid of a block: `count` pieces row-major, `cols` per row, offset from the block corner. */
interface BlockPart {
  dx: number;
  dy: number;
  cols: number;
  count: number;
  pw: number;
  ph: number;
  rotated: boolean;
}

interface BlockChoice {
  x: number;
  y: number;
  parts: BlockPart[];
  count: number;
  blockW: number;
  blockH: number;
  complete: boolean;
  /** Pieces in both orientations (grid + a strip of turned pieces). */
  mixed: boolean;
  rotated: boolean;
  score: number;
}

/** Block of one run on a frame, usable-area coordinates. */
interface PlacedBlock extends BlockChoice {
  orderNumber: number;
  tiles: CutFrameTile[];
}

function partSize(p: BlockPart, gap: number): { w: number; h: number } {
  if (p.count <= 0) return { w: 0, h: 0 };
  const cols = Math.min(p.cols, p.count);
  const rows = Math.ceil(p.count / p.cols);
  return { w: p.dx + cols * p.pw + (cols - 1) * gap, h: p.dy + rows * p.ph + (rows - 1) * gap };
}

/** Width from `x` on which the skyline is at most `y`. */
function freeWidthAt(sky: Skyline, x: number, y: number): number {
  let end = x;
  for (const s of sky.segs) {
    if (s.x1 <= x + EPS) continue;
    if (s.h > y + EPS) break;
    end = s.x1;
  }
  return end - x;
}

/**
 * Best block for the next `n` pieces of a run on the open frame: the whole
 * rest when it fits somewhere (lowest bottom, then narrowest — leaves room
 * beside it for the next run), else as many pieces as fit. Plain grids
 * first; a grid plus a strip of turned pieces (as the sheet packer does,
 * e.g. 250×60: 15 lying + 3 standing beside) only when it holds more.
 */
function chooseBlock(run: Run, n: number, sky: Skyline, usableW: number, usableH: number, gap: number): BlockChoice | null {
  const orientations: Array<[number, number, boolean]> = [[run.w, run.h, false]];
  if (Math.abs(run.w - run.h) > EPS) orientations.push([run.h, run.w, true]);
  // Turning against the preferred grid must save more than one of its rows.
  const penalty = (run.preferRotated ? run.w : run.h) + gap;
  let best: BlockChoice | null = null;
  const better = (a: BlockChoice, b: BlockChoice | null): boolean => {
    if (!b) return true;
    if (a.complete !== b.complete) return a.complete;
    if (a.complete) {
      if (Math.abs(a.score - b.score) > EPS) return a.score < b.score;
      if (Math.abs(a.blockW - b.blockW) > EPS) return a.blockW < b.blockW;
    } else {
      if (a.mixed !== b.mixed) {
        // Turned strips only for a real gain: 100×35 stays the proven 3 × 25 = 75
        // (a strip would give 79), 250×60 gets 15 + 3 = 18 instead of 15.
        const [m, g] = a.mixed ? [a, b] : [b, a];
        const mixedWins = m.count >= Math.max(g.count + 2, Math.ceil(g.count * (1 + LF_CUT_MIXED_MIN_GAIN) - EPS));
        if (mixedWins || m.count <= g.count) return a.mixed === mixedWins;
        return !a.mixed;
      }
      if (a.count !== b.count) return a.count > b.count;
      const ap = a.rotated === run.preferRotated;
      const bp = b.rotated === run.preferRotated;
      if (ap !== bp) return ap;
    }
    if (Math.abs(a.y - b.y) > EPS) return a.y < b.y;
    if (Math.abs(a.x - b.x) > EPS) return a.x < b.x;
    return !a.rotated && b.rotated;
  };
  const consider = (x: number, y: number, parts: BlockPart[], cap: number, rotated: boolean, mixed: boolean) => {
    const count = Math.min(n, cap);
    if (count < 1) return;
    // Fill the parts in order.
    let left = count;
    const used = parts.map((p) => {
      const c = Math.min(left, p.count);
      left -= c;
      return { ...p, count: c };
    }).filter((p) => p.count > 0);
    if (mixed && used.length < 2) return; // same as a plain grid
    let blockW = 0;
    let blockH = 0;
    for (const p of used) {
      const sz = partSize(p, gap);
      blockW = Math.max(blockW, sz.w);
      blockH = Math.max(blockH, sz.h);
    }
    const complete = cap >= n;
    const c: BlockChoice = {
      x,
      y,
      parts: used,
      count,
      blockW,
      blockH,
      complete,
      mixed,
      rotated,
      score: y + blockH + (rotated !== run.preferRotated || mixed ? penalty : 0),
    };
    if (better(c, best)) best = c;
  };

  for (const seg of sky.segs) {
    const x = seg.x0;
    // Plain grids, `cols` wide, wherever the skyline lets them sit.
    for (const [pw, ph, rotated] of orientations) {
      const maxCols = Math.min(n, fitCount(usableW - x, pw, gap));
      for (let cols = 1; cols <= maxCols; cols++) {
        const blockW = cols * pw + (cols - 1) * gap;
        const y = sky.heightOver(x, blockW);
        const rowsFit = fitCount(usableH - y, ph, gap);
        if (rowsFit < 1) continue;
        consider(x, y, [{ dx: 0, dy: 0, cols, count: rowsFit * cols, pw, ph, rotated }], rowsFit * cols, rotated, false);
      }
    }
    // Grid + strip of turned pieces in the free rectangle at this corner.
    if (orientations.length < 2) continue;
    const y = seg.h;
    const W = freeWidthAt(sky, x, y);
    const H = usableH - y;
    for (const [aw, ah, aRot] of orientations) {
      const [bw, bh] = [ah, aw];
      const colsA = fitCount(W, aw, gap);
      const rowsA = fitCount(H, ah, gap);
      if (colsA < 1 || rowsA < 1) continue;
      // k columns of A on the left, B in the rest of the width.
      for (let k = 1; k < colsA; k++) {
        const usedW = k * (aw + gap);
        const colsB = fitCount(W - usedW, bw, gap);
        const rowsB = fitCount(H, bh, gap);
        if (colsB < 1 || rowsB < 1) continue;
        consider(
          x,
          y,
          [
            { dx: 0, dy: 0, cols: k, count: k * rowsA, pw: aw, ph: ah, rotated: aRot },
            { dx: usedW, dy: 0, cols: colsB, count: colsB * rowsB, pw: bw, ph: bh, rotated: !aRot },
          ],
          k * rowsA + colsB * rowsB,
          aRot,
          true,
        );
      }
      // All columns of A + B beside them (the strip left over at the right).
      {
        const usedW = colsA * (aw + gap);
        const colsB = fitCount(W - usedW, bw, gap);
        const rowsB = fitCount(H, bh, gap);
        if (colsB >= 1 && rowsB >= 1) {
          consider(
            x,
            y,
            [
              { dx: 0, dy: 0, cols: colsA, count: colsA * rowsA, pw: aw, ph: ah, rotated: aRot },
              { dx: usedW, dy: 0, cols: colsB, count: colsB * rowsB, pw: bw, ph: bh, rotated: !aRot },
            ],
            colsA * rowsA + colsB * rowsB,
            aRot,
            true,
          );
        }
      }
      // k rows of A on top, B rows below.
      for (let k = 1; k <= rowsA; k++) {
        const usedH = k * (ah + gap);
        const rowsB = fitCount(H - usedH, bh, gap);
        const colsB = fitCount(W, bw, gap);
        if (colsB < 1 || rowsB < 1) continue;
        consider(
          x,
          y,
          [
            { dx: 0, dy: 0, cols: colsA, count: colsA * k, pw: aw, ph: ah, rotated: aRot },
            { dx: 0, dy: usedH, cols: colsB, count: colsB * rowsB, pw: bw, ph: bh, rotated: !aRot },
          ],
          colsA * k + colsB * rowsB,
          aRot,
          true,
        );
      }
    }
  }
  return best;
}

/** Length of a frame holding `contentH` mm of pieces when it is the last one. */
export function shortCutFrameLengthMm(contentHeightMm: number, nominalLengthMm: number, keepOutMm: number = LF_CUT_KEEP_OUT_MM): number {
  const step = LF_CUT_FRAME_LENGTH_STEP_MM;
  // + the order box padding, so the grey box never lands on a sticker edge.
  const fit = Math.ceil((contentHeightMm + 2 * keepOutMm + 2 * LF_CUT_GROUP_BOX_PAD_MM - EPS) / step) * step;
  const len = Math.min(nominalLengthMm, Math.max(LF_CUT_MIN_FRAME_LENGTH_MM, fit));
  return nominalLengthMm - len < LF_CUT_SHORTEN_MIN_SAVING_MM ? nominalLengthMm : len;
}

/**
 * Lay the pieces out on cut frames — ALL given lines and orders as one
 * stream, so a frame is filled with whatever comes next:
 *
 * - Stream order: order number, line, natural file name. Consecutive pieces
 *   of one order with one size form a run; a run is laid out as a grid block
 *   (row-major, so file order reads left→right, top→bottom).
 * - Blocks go on the frame bottom-left (skyline): below the previous block
 *   (8 mm, room for the «#order» label) or BESIDE it when the rest of the
 *   run fits there (6 mm). A run that does not fit continues on the next
 *   frame, so orders never leave a frame half-empty while more pieces wait.
 * - Each run keeps its best full-frame orientation (10898: 100×35 standing,
 *   3 × 25 = 75) unless turning it saves more than one row.
 * - Frames are centred; the LAST frame is cut short: content + 20 mm keep-out
 *   (+ 2 mm box padding) at both ends, rounded up to 10 mm (min 150 mm; full
 *   length kept when it would save under 50 mm).
 *
 * The result never depends on the input order of the tiles.
 */
export function planCutFrames(tiles: readonly CutFrameTile[], opts: PlanCutFramesOptions = {}): CutFramePlan {
  const frameWidthMm = opts.frameWidthMm ?? LF_CUT_FRAME_WIDTH_MM;
  const frameLengthMm = opts.frameLengthMm ?? LF_CUT_FRAME_DEFAULT_LENGTH_MM;
  const keepOutMm = opts.keepOutMm ?? LF_CUT_KEEP_OUT_MM;
  const gapMm = opts.gapMm ?? LF_CUT_GAP_MM;
  const usableW = frameWidthMm - 2 * keepOutMm;
  const usableH = frameLengthMm - 2 * keepOutMm;

  const plan: CutFramePlan = { frameWidthMm, frameLengthMm, keepOutMm, gapMm, frames: [], unplacedTileIds: [] };
  if (usableW <= 0 || usableH <= 0) {
    plan.unplacedTileIds = tiles.map((t) => t.id);
    return plan;
  }

  const stream: CutFrameTile[] = [];
  for (const t of tiles) {
    const fits =
      (t.widthMm <= usableW + EPS && t.heightMm <= usableH + EPS) ||
      (t.heightMm <= usableW + EPS && t.widthMm <= usableH + EPS);
    if (!(t.widthMm > 0 && t.heightMm > 0) || !fits) plan.unplacedTileIds.push(t.id);
    else stream.push(t);
  }
  stream.sort(
    (a, b) =>
      a.orderNumber - b.orderNumber ||
      a.lineIndex - b.lineIndex ||
      (a.orderLineId < b.orderLineId ? -1 : a.orderLineId > b.orderLineId ? 1 : 0) ||
      naturalCompare(a.fileName, b.fileName) ||
      naturalCompare(a.id, b.id),
  );

  const runs: Run[] = [];
  for (const t of stream) {
    const last = runs[runs.length - 1];
    if (last && last.orderNumber === t.orderNumber && Math.abs(last.w - t.widthMm) < 1e-3 && Math.abs(last.h - t.heightMm) < 1e-3) {
      last.tiles.push(t);
      continue;
    }
    const grid = chooseGrid(t.widthMm, t.heightMm, usableW, usableH, gapMm);
    runs.push({ orderNumber: t.orderNumber, tiles: [t], w: t.widthMm, h: t.heightMm, preferRotated: grid?.rotated ?? false });
  }

  // 1. Fill frames with blocks (usable-area coordinates).
  const rawFrames: PlacedBlock[][] = [];
  let runIdx = 0;
  let offset = 0;
  while (runIdx < runs.length) {
    if (rawFrames.length >= LF_CUT_MAX_FRAMES) throw new Error("cut_frames_too_many");
    const sky = new Skyline(usableW);
    const blocks: PlacedBlock[] = [];
    while (runIdx < runs.length) {
      const run = runs[runIdx]!;
      const n = run.tiles.length - offset;
      const choice = chooseBlock(run, n, sky, usableW, usableH, gapMm);
      if (!choice) break;
      blocks.push({ ...choice, orderNumber: run.orderNumber, tiles: run.tiles.slice(offset, offset + choice.count) });
      sky.raise(choice.x, Math.min(usableW, choice.x + choice.blockW + LF_CUT_BLOCK_SIDE_SPACING_MM), choice.y + choice.blockH + LF_CUT_GROUP_SPACING_MM);
      offset += choice.count;
      if (offset >= run.tiles.length) {
        runIdx++;
        offset = 0;
      }
      // The run goes on to the next frame: nothing after it may jump ahead.
      if (!choice.complete) break;
    }
    if (blocks.length === 0) {
      // Cannot happen after the size check; never loop forever.
      for (const t of runs[runIdx]!.tiles.slice(offset)) plan.unplacedTileIds.push(t.id);
      runIdx++;
      offset = 0;
      continue;
    }
    rawFrames.push(blocks);
  }

  // 2. Page coordinates: centred, last frame short.
  rawFrames.forEach((blocks, index) => {
    let contentW = 0;
    let contentH = 0;
    for (const b of blocks) {
      contentW = Math.max(contentW, b.x + b.blockW);
      contentH = Math.max(contentH, b.y + b.blockH);
    }
    const isLast = index === rawFrames.length - 1;
    const lengthMm = isLast ? shortCutFrameLengthMm(contentH, frameLengthMm, keepOutMm) : frameLengthMm;
    const dx = keepOutMm + (usableW - contentW) / 2;
    const dy = keepOutMm + (lengthMm - 2 * keepOutMm - contentH) / 2;
    const frame: CutFrame = { index, lengthMm, placements: [], groups: [], fileIds: [] };
    for (const b of blocks) {
      const placed: CutFramePlacement[] = [];
      let k = 0;
      for (const part of b.parts) {
        for (let i = 0; i < part.count; i++) {
          const t = b.tiles[k++]!;
          placed.push({
            tileId: t.id,
            fileId: t.fileId,
            orderLineId: t.orderLineId,
            orderNumber: t.orderNumber,
            xMm: dx + b.x + part.dx + (i % part.cols) * (part.pw + gapMm),
            yMm: dy + b.y + part.dy + Math.floor(i / part.cols) * (part.ph + gapMm),
            widthMm: part.pw,
            heightMm: part.ph,
            rotated: part.rotated,
          });
        }
      }
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const p of placed) {
        frame.placements.push(p);
        if (!frame.fileIds.includes(p.fileId)) frame.fileIds.push(p.fileId);
        x0 = Math.min(x0, p.xMm);
        y0 = Math.min(y0, p.yMm);
        x1 = Math.max(x1, p.xMm + p.widthMm);
        y1 = Math.max(y1, p.yMm + p.heightMm);
      }
      // Box 2 mm around the block, clamped to the keep-out.
      const bx0 = Math.max(keepOutMm, x0 - LF_CUT_GROUP_BOX_PAD_MM);
      const by0 = Math.max(keepOutMm, y0 - LF_CUT_GROUP_BOX_PAD_MM);
      const bx1 = Math.min(frameWidthMm - keepOutMm, x1 + LF_CUT_GROUP_BOX_PAD_MM);
      const by1 = Math.min(lengthMm - keepOutMm, y1 + LF_CUT_GROUP_BOX_PAD_MM);
      frame.groups.push({ orderNumber: b.orderNumber, xMm: bx0, yMm: by0, widthMm: bx1 - bx0, heightMm: by1 - by0 });
    }
    plan.frames.push(frame);
  });

  return plan;
}

/**
 * Frames needed for `quantity` identical pieces of one line (pricing).
 *
 * Pricing stays per line, standalone, as at order time: the frames this line
 * would take alone (= what {@link planCutFrames} gives for that line alone).
 * Pooling on the board only saves the workshop roll — a line's price never
 * depends on what other orders happen to be cut with it. A short last frame
 * still takes 0.37 m of roll (frames lie ACROSS the roll, their length is
 * the roll width used), so print metres stay frames × 0.37 m and the fee
 * formula is unchanged.
 */
export function cutFramesForUniformPieces(
  widthMm: number,
  heightMm: number,
  quantity: number,
  frameLengthMm: number = LF_CUT_FRAME_DEFAULT_LENGTH_MM,
): number | null {
  const usableW = LF_CUT_FRAME_WIDTH_MM - 2 * LF_CUT_KEEP_OUT_MM;
  const usableH = frameLengthMm - 2 * LF_CUT_KEEP_OUT_MM;
  const grid = chooseGrid(widthMm, heightMm, usableW, usableH, LF_CUT_GAP_MM);
  if (!grid) return null;
  const perFrame = grid.cols * fitCount(usableH, grid.h, LF_CUT_GAP_MM);
  return Math.max(1, Math.ceil(Math.max(1, quantity) / perFrame));
}

/** One board / DB line of a cut order, for {@link cutFrameTilesFromLines}. */
export interface CutFrameLineInput {
  orderLineId: string;
  orderNumber: number;
  lineIndex: number;
  widthMm: number;
  heightMm: number;
  quantity: number;
  files: ReadonlyArray<{ id: string; fileName: string; copies: number }>;
}

/**
 * Pieces of cut lines. Bulk lines (one file per sticker, «copies 1 each,
 * quantity = files») give one piece per file; a line with fewer files than
 * pieces repeats them by their copies, the remainder going to the first file.
 */
export function cutFrameTilesFromLines(lines: readonly CutFrameLineInput[]): CutFrameTile[] {
  const tiles: CutFrameTile[] = [];
  for (const line of lines) {
    const files = [...line.files].sort((a, b) => naturalCompare(a.fileName, b.fileName) || naturalCompare(a.id, b.id));
    if (files.length === 0) continue;
    const qty = Math.max(1, Math.round(line.quantity));
    const counts = files.map(() => 1);
    if (files.length < qty) {
      let sum = 0;
      for (let i = 0; i < files.length; i++) {
        counts[i] = Math.max(1, Math.round(files[i]!.copies || 1));
        sum += counts[i]!;
      }
      if (sum < qty) counts[0]! += qty - sum;
    }
    files.forEach((f, i) => {
      for (let c = 1; c <= counts[i]!; c++) {
        tiles.push({
          id: `${line.orderLineId}::${f.id}::${c}`,
          fileId: f.id,
          fileName: counts[i]! > 1 ? `${f.fileName}#${String(c).padStart(4, "0")}` : f.fileName,
          orderLineId: line.orderLineId,
          orderNumber: line.orderNumber,
          lineIndex: line.lineIndex,
          widthMm: line.widthMm,
          heightMm: line.heightMm,
        });
      }
    });
  }
  return tiles;
}

/** «10898-3»: first order on the frame + 1-based frame number (ASCII, file names / print label). */
export function cutFrameNumberLabel(plan: CutFramePlan, frameIndex: number): string {
  const frame = plan.frames[frameIndex];
  const first = frame?.placements[0]?.orderNumber ?? plan.frames[0]?.placements[0]?.orderNumber ?? 0;
  return `${first}-${frameIndex + 1}`;
}

export interface CutRollPart {
  /** 0-based. */
  index: number;
  frameIndexes: number[];
  /** Page width = longest frame of the part (frames lie across the roll). */
  widthMm: number;
  /** Page length down the roll: frames × 370 + gaps. */
  lengthMm: number;
}

/**
 * Roll PDFs of a plan: frames turned 90° and stacked down the page, at most
 * {@link LF_CUT_ROLL_MAX_LENGTH_MM} per file, the frames spread evenly over
 * the files (14 frames → 7 + 7, not 13 + 1).
 */
export function cutFrameRollParts(
  plan: Pick<CutFramePlan, "frameWidthMm" | "frames">,
  maxLengthMm: number = LF_CUT_ROLL_MAX_LENGTH_MM,
  gapMm: number = LF_CUT_ROLL_GAP_MM,
): CutRollPart[] {
  const n = plan.frames.length;
  if (n === 0) return [];
  const perRoll = Math.max(1, Math.floor((maxLengthMm + gapMm + EPS) / (plan.frameWidthMm + gapMm)));
  const count = Math.ceil(n / perRoll);
  const base = Math.floor(n / count);
  const extra = n % count;
  const parts: CutRollPart[] = [];
  let next = 0;
  for (let i = 0; i < count; i++) {
    const size = base + (i < extra ? 1 : 0);
    const frames = plan.frames.slice(next, next + size);
    next += size;
    parts.push({
      index: i,
      frameIndexes: frames.map((f) => f.index),
      widthMm: Math.max(...frames.map((f) => f.lengthMm)),
      lengthMm: size * plan.frameWidthMm + (size - 1) * gapMm,
    });
  }
  return parts;
}

/** «10898-ROLL-1-frames1-7» (ASCII, file name of a roll PDF). */
export function cutRollFileLabel(plan: CutFramePlan, part: CutRollPart): string {
  const first = part.frameIndexes[0] ?? 0;
  const last = part.frameIndexes[part.frameIndexes.length - 1] ?? first;
  const order = cutFrameNumberLabel(plan, first).replace(/-\d+$/, "");
  return `${order}-ROLL-${part.index + 1}-frames${first + 1}-${last + 1}`;
}
