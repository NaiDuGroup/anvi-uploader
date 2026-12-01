/**
 * «Резка по контуру»: stickers laid out on cut frames for the Purcell cutter
 * (Illustrator + CameraCut). Pure and deterministic — the board modal (SVG
 * preview), the PDF route and the line pricing all call it with the same
 * pieces and get the same frames.
 *
 * Frame page = 370 mm wide × frame length (default 1000 mm). Nothing may sit
 * within 20 mm of any edge (registration marks + cutter keep-out); pieces are
 * 3 mm apart. Pieces are grouped per order: an order's pieces form one block
 * (a grid when they all share one size, else MaxRects); blocks are stacked
 * from the top of the frame, an order continues on the next frame when it
 * does not fit. Inside an order: line order, then file name (natural sort).
 *
 * Coordinates are millimetres, origin at the top-left corner of the frame
 * page, y down. Reference: order 10898, 100×35 → 3 columns × 25 rows = 75
 * per frame, the grid centred (proven on the real cutter).
 */
import { packTilesOnSheets } from "./lfSheetLayoutPack";
import type { GroupTilePackTile } from "./groupTilePack";
import { LF_CUT_FRAME_DEFAULT_LENGTH_MM, LF_CUT_FRAME_WIDTH_MM } from "./lfContourCutTypes";

export const LF_CUT_KEEP_OUT_MM = 20;
export const LF_CUT_GAP_MM = 3;
/** Grey box around an order's block, this far from its pieces. */
export const LF_CUT_GROUP_BOX_PAD_MM = 2;
/** Vertical space between two order blocks on one frame (box + label + box). */
export const LF_CUT_GROUP_SPACING_MM = 8;
/** Frames per plan (safety cap). */
export const LF_CUT_MAX_FRAMES = 500;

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
  placements: CutFramePlacement[];
  groups: CutFrameGroupBox[];
  /** Distinct file ids on this frame (first-seen order). */
  fileIds: string[];
}

export interface CutFramePlan {
  frameWidthMm: number;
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

interface OpenFrame {
  frame: CutFrame;
  /** Next free y (mm, page coords) — bottom of the last block, before spacing. */
  cursorY: number | null;
}

/**
 * Lay the pieces out on cut frames. Order blocks keep order-number order;
 * the result never depends on the input order of the tiles.
 */
export function planCutFrames(tiles: readonly CutFrameTile[], opts: PlanCutFramesOptions = {}): CutFramePlan {
  const frameWidthMm = opts.frameWidthMm ?? LF_CUT_FRAME_WIDTH_MM;
  const frameLengthMm = opts.frameLengthMm ?? LF_CUT_FRAME_DEFAULT_LENGTH_MM;
  const keepOutMm = opts.keepOutMm ?? LF_CUT_KEEP_OUT_MM;
  const gapMm = opts.gapMm ?? LF_CUT_GAP_MM;
  const usableW = frameWidthMm - 2 * keepOutMm;
  const usableH = frameLengthMm - 2 * keepOutMm;
  const top = keepOutMm;
  const bottom = frameLengthMm - keepOutMm;

  const plan: CutFramePlan = { frameWidthMm, frameLengthMm, keepOutMm, gapMm, frames: [], unplacedTileIds: [] };
  if (usableW <= 0 || usableH <= 0) {
    plan.unplacedTileIds = tiles.map((t) => t.id);
    return plan;
  }

  // Orders ascending; inside: line, natural file name, piece id.
  const byOrder = new Map<number, CutFrameTile[]>();
  for (const t of tiles) {
    const fits =
      (t.widthMm <= usableW + EPS && t.heightMm <= usableH + EPS) ||
      (t.heightMm <= usableW + EPS && t.widthMm <= usableH + EPS);
    if (!(t.widthMm > 0 && t.heightMm > 0) || !fits) {
      plan.unplacedTileIds.push(t.id);
      continue;
    }
    const arr = byOrder.get(t.orderNumber) ?? [];
    arr.push(t);
    byOrder.set(t.orderNumber, arr);
  }
  const orderNumbers = [...byOrder.keys()].sort((a, b) => a - b);

  let cur: OpenFrame | null = null;
  const newFrame = (): OpenFrame => {
    if (plan.frames.length >= LF_CUT_MAX_FRAMES) throw new Error("cut_frames_too_many");
    const frame: CutFrame = { index: plan.frames.length, placements: [], groups: [], fileIds: [] };
    plan.frames.push(frame);
    return { frame, cursorY: null };
  };
  /** y where the next block starts on the open frame, or null when the frame is empty. */
  const nextBlockY = (f: OpenFrame): number | null => (f.cursorY == null ? null : f.cursorY + LF_CUT_GROUP_SPACING_MM);

  const addBlock = (f: OpenFrame, orderNumber: number, placed: CutFramePlacement[]) => {
    if (placed.length === 0) return;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of placed) {
      f.frame.placements.push(p);
      if (!f.frame.fileIds.includes(p.fileId)) f.frame.fileIds.push(p.fileId);
      x0 = Math.min(x0, p.xMm);
      y0 = Math.min(y0, p.yMm);
      x1 = Math.max(x1, p.xMm + p.widthMm);
      y1 = Math.max(y1, p.yMm + p.heightMm);
    }
    // Box 2 mm around the block, clamped to the keep-out.
    const bx0 = Math.max(keepOutMm, x0 - LF_CUT_GROUP_BOX_PAD_MM);
    const by0 = Math.max(keepOutMm, y0 - LF_CUT_GROUP_BOX_PAD_MM);
    const bx1 = Math.min(frameWidthMm - keepOutMm, x1 + LF_CUT_GROUP_BOX_PAD_MM);
    const by1 = Math.min(frameLengthMm - keepOutMm, y1 + LF_CUT_GROUP_BOX_PAD_MM);
    f.frame.groups.push({ orderNumber, xMm: bx0, yMm: by0, widthMm: bx1 - bx0, heightMm: by1 - by0 });
    f.cursorY = y1;
  };

  for (const orderNumber of orderNumbers) {
    const list = byOrder.get(orderNumber)!;
    list.sort(
      (a, b) =>
        a.lineIndex - b.lineIndex ||
        (a.orderLineId < b.orderLineId ? -1 : a.orderLineId > b.orderLineId ? 1 : 0) ||
        naturalCompare(a.fileName, b.fileName) ||
        naturalCompare(a.id, b.id),
    );
    const w0 = list[0]!.widthMm;
    const h0 = list[0]!.heightMm;
    const uniform = list.every((t) => Math.abs(t.widthMm - w0) < 1e-3 && Math.abs(t.heightMm - h0) < 1e-3);
    const grid = uniform ? chooseGrid(w0, h0, usableW, usableH, gapMm) : null;

    if (grid) {
      const pitch = grid.h + gapMm;
      const fullRows = fitCount(usableH, grid.h, gapMm);
      const gridW = grid.cols * grid.w + (grid.cols - 1) * gapMm;
      const x0 = keepOutMm + (usableW - gridW) / 2;
      // Row quantisation slack, split above / below (10898: 6.5 mm).
      const slackTop = (usableH - (fullRows * grid.h + (fullRows - 1) * gapMm)) / 2;
      let i = 0;
      while (i < list.length) {
        if (!cur) cur = newFrame();
        const startY = nextBlockY(cur) ?? top + slackTop;
        const rowsFit = fitCount(bottom - startY, grid.h, gapMm);
        if (rowsFit < 1) {
          cur = newFrame();
          continue;
        }
        const take = Math.min(list.length - i, rowsFit * grid.cols);
        const placed: CutFramePlacement[] = [];
        for (let k = 0; k < take; k++) {
          const t = list[i + k]!;
          const row = Math.floor(k / grid.cols);
          const col = k % grid.cols;
          placed.push({
            tileId: t.id,
            fileId: t.fileId,
            orderLineId: t.orderLineId,
            orderNumber: t.orderNumber,
            xMm: x0 + col * (grid.w + gapMm),
            yMm: startY + row * pitch,
            widthMm: grid.w,
            heightMm: grid.h,
            rotated: grid.rotated,
          });
        }
        addBlock(cur, orderNumber, placed);
        i += take;
        if (i < list.length) cur = newFrame();
      }
      continue;
    }

    // Mixed sizes: MaxRects on the free part of the frame, then whole frames.
    let rest: CutFrameTile[] = list;
    while (rest.length > 0) {
      if (!cur) cur = newFrame();
      const startY = nextBlockY(cur) ?? top;
      const freeH = bottom - startY;
      const byId = new Map(rest.map((t) => [t.id, t]));
      const packTiles: GroupTilePackTile[] = rest.map((t) => ({
        id: t.id,
        label: t.fileName,
        widthCm: t.widthMm / 10,
        heightCm: t.heightMm / 10,
        allowRotate: true,
      }));
      const packed =
        freeH > EPS
          ? packTilesOnSheets(packTiles, { sheetWidthCm: usableW / 10, sheetHeightCm: freeH / 10, marginMm: 0 }, gapMm / 10)
          : null;
      const first = packed?.sheets[0];
      if (!first || first.placements.length === 0) {
        if (cur.frame.placements.length === 0) {
          // Does not fit even an empty frame (cannot happen after the size check).
          for (const t of rest) plan.unplacedTileIds.push(t.id);
          break;
        }
        cur = newFrame();
        continue;
      }
      let maxX = 0;
      for (const p of first.placements) maxX = Math.max(maxX, (p.xCm + p.widthCm) * 10);
      const dx = keepOutMm + (usableW - maxX) / 2;
      const placed: CutFramePlacement[] = first.placements
        .map((p) => {
          const t = byId.get(p.tileId)!;
          return {
            tileId: t.id,
            fileId: t.fileId,
            orderLineId: t.orderLineId,
            orderNumber: t.orderNumber,
            xMm: dx + p.xCm * 10,
            yMm: startY + p.yCm * 10,
            widthMm: p.widthCm * 10,
            heightMm: p.heightCm * 10,
            rotated: p.rotated,
          };
        })
        .sort((a, b) => a.yMm - b.yMm || a.xMm - b.xMm);
      addBlock(cur, orderNumber, placed);
      const done = new Set(placed.map((p) => p.tileId));
      rest = rest.filter((t) => !done.has(t.id));
      if (rest.length > 0) cur = newFrame();
    }
  }

  return plan;
}

/** Frames needed for `quantity` identical pieces of one line (pricing). */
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
