/**
 * «Резка по контуру»: the two PDFs of one cut frame (pdf-lib, no sharp here —
 * rasters come prepared by the caller, see `cutFrameArtwork.ts`).
 *
 * PRINT — what the roll printer prints: the artwork at 100 % size, the four
 * registration marks (yellow 9×9 mm square under a black Ø5 mm circle,
 * centres 10 mm from both edges), the frame number bottom-centre
 * (Helvetica-Bold 8 pt, baseline 11.1 mm from the bottom), a thin grey box
 * around every order's block with «#order» above its top-left corner, and
 * optionally a 0.25 pt black outline on the sticker edge. No red anywhere.
 *
 * ROLL — «Печать на рулон одним файлом»: the PRINT pages of several frames
 * turned 90° counter-clockwise (frame length across the roll, frame number
 * at the right edge) and stacked down one page, 10 mm apart, a thin grey
 * guide line across every gap. The operator turns each cut-off piece 90°
 * clockwise to feed it — then it matches its portrait CUT file.
 *
 * CUT — what Illustrator + CameraCut cut: the same page with ONLY closed
 * red (#E30613) 1 pt stroked paths — no fill, no image, no text, no marks
 * (anything else would be cut too).
 */
import {
  PDFDocument,
  StandardFonts,
  degrees,
  appendBezierCurve,
  closePath,
  concatTransformationMatrix,
  drawObject,
  fill,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setFillingRgbColor,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
  type PDFName,
  type PDFOperator,
  type PDFPage,
} from "pdf-lib";
import { BEZIER_K, type PathOp } from "./contourGeometry";
import { LF_CUT_ROLL_GAP_MM, type CutFrame, type CutFramePlacement, type CutFramePlan } from "./lfCutFrames";

export const MM_TO_PT = 72 / 25.4;
/** CameraCut cut colour #E30613. */
export const CUT_RED = { r: 0.89, g: 0.024, b: 0.075 } as const;
export const CUT_STROKE_PT = 1;
export const MARK_CENTRE_FROM_EDGE_MM = 10;
export const MARK_SQUARE_MM = 9;
export const MARK_CIRCLE_DIAMETER_MM = 5;
export const MARK_YELLOW = { r: 1, g: 1, b: 0 } as const;
export const MARK_BLACK = { r: 0.114, g: 0.114, b: 0.106 } as const;
export const FRAME_NUMBER_BASELINE_MM = 11.1;
export const FRAME_NUMBER_FONT_PT = 8;
export const GROUP_LABEL_FONT_PT = 6;

/** Registration mark centres (mm, top-left origin) of a frame page. */
export function cutFrameMarkCentresMm(frameWidthMm: number, frameLengthMm: number): Array<{ x: number; y: number }> {
  const d = MARK_CENTRE_FROM_EDGE_MM;
  return [
    { x: d, y: d },
    { x: frameWidthMm - d, y: d },
    { x: d, y: frameLengthMm - d },
    { x: frameWidthMm - d, y: frameLengthMm - d },
  ];
}

/** Prepared artwork of one file, drawn in the piece's own frame (ordered width × height). */
export type CutFrameArtwork =
  | { kind: "jpeg" | "png"; bytes: Uint8Array }
  /** Vector / PDF artwork: its first page; `swapped` = turn 90° clockwise to match the ordered size. */
  | { kind: "pdf"; bytes: Uint8Array; swapped: boolean };

export interface CutFramePdfInput {
  plan: CutFramePlan;
  frameIndex: number;
  /** «10898-3» — printed bottom-centre (ASCII). */
  frameLabel: string;
  /** Ordered (artwork) size of a piece — the placement's size before rotation. */
  artworkSizeMm: (p: CutFramePlacement) => { widthMm: number; heightMm: number };
  /** Piece-local cut path (mm), see `contourGeometry.ts`. */
  cutPath: (p: CutFramePlacement) => PathOp[];
  /** Piece-local sticker edge for the optional black outline; null = no outline for this piece. */
  outlinePath?: (p: CutFramePlacement) => PathOp[] | null;
}

export interface CutFramePrintPdfInput extends CutFramePdfInput {
  /** Artwork of a file id (prepared once per file, reused for every copy). */
  getArtwork: (fileId: string) => Promise<CutFrameArtwork>;
}

/** Frame page: 370 mm × this frame's own length (the last frame may be short). */
function pageOf(doc: PDFDocument, plan: CutFramePlan, frame: CutFrame): PDFPage {
  return doc.addPage([plan.frameWidthMm * MM_TO_PT, frame.lengthMm * MM_TO_PT]);
}

/** Page-space operators of a page-mm path (y down) on a page `pageHeightMm` tall. */
function pathOperators(ops: readonly PathOp[], pageHeightMm: number): PDFOperator[] {
  const X = (x: number) => x * MM_TO_PT;
  const Y = (y: number) => (pageHeightMm - y) * MM_TO_PT;
  const out: PDFOperator[] = [];
  for (const o of ops) {
    if (o.op === "M") out.push(moveTo(X(o.x), Y(o.y)));
    else if (o.op === "L") out.push(lineTo(X(o.x), Y(o.y)));
    else if (o.op === "C") out.push(appendBezierCurve(X(o.x1), Y(o.y1), X(o.x2), Y(o.y2), X(o.x), Y(o.y)));
    else out.push(closePath());
  }
  return out;
}

/** Piece-local path → page path for a placement. */
function toPage(ops: readonly PathOp[], p: CutFramePlacement, artworkHeightMm: number): PathOp[] {
  const tr = (u: number, v: number): [number, number] =>
    p.rotated ? [p.xMm + artworkHeightMm - v, p.yMm + u] : [p.xMm + u, p.yMm + v];
  return ops.map((o) => {
    if (o.op === "Z") return o;
    if (o.op === "C") {
      const [x1, y1] = tr(o.x1, o.y1);
      const [x2, y2] = tr(o.x2, o.y2);
      const [x, y] = tr(o.x, o.y);
      return { op: "C", x1, y1, x2, y2, x, y };
    }
    const [x, y] = tr(o.x, o.y);
    return { op: o.op, x, y };
  });
}

/**
 * Matrix mapping the unit square (an image) onto the placement: artwork
 * (u, v) mm → page; rotated = 90° clockwise (`x = X + H − v, y = Y + u`).
 */
function unitSquareMatrix(
  p: CutFramePlacement,
  art: { widthMm: number; heightMm: number },
  pageHeightMm: number,
): [number, number, number, number, number, number] {
  const k = MM_TO_PT;
  const W = art.widthMm;
  const H = art.heightMm;
  if (p.rotated) return [0, -W * k, H * k, 0, p.xMm * k, (pageHeightMm - p.yMm) * k];
  return [W * k, 0, 0, H * k, p.xMm * k, (pageHeightMm - p.yMm - H) * k];
}

/** PRINT pdf of one frame. */
export async function buildCutFramePrintPdf(input: CutFramePrintPdfInput): Promise<Uint8Array> {
  const { plan } = input;
  const frame = plan.frames[input.frameIndex];
  if (!frame) throw new Error(`cut frame ${input.frameIndex} not in plan`);
  const H = frame.lengthMm;
  const doc = await PDFDocument.create();
  const page = pageOf(doc, plan, frame);

  // Artwork: one XObject per file, drawn for every copy.
  type Embedded = { name: PDFName; formSize?: { w: number; h: number }; swapped?: boolean };
  const embedded = new Map<string, Embedded>();
  for (const fileId of frame.fileIds) {
    const art = await input.getArtwork(fileId);
    if (art.kind === "pdf") {
      const [ep] = await doc.embedPdf(art.bytes, [0]);
      if (!ep) throw new Error(`empty PDF artwork ${fileId}`);
      const name = page.node.newXObject("CutArt", ep.ref);
      embedded.set(fileId, { name, formSize: { w: ep.width, h: ep.height }, swapped: art.swapped });
    } else {
      const img = art.kind === "png" ? await doc.embedPng(art.bytes) : await doc.embedJpg(art.bytes);
      const name = page.node.newXObject("CutArt", img.ref);
      embedded.set(fileId, { name });
    }
  }
  const ops: PDFOperator[] = [];
  for (const p of frame.placements) {
    const e = embedded.get(p.fileId);
    if (!e) continue;
    const art = input.artworkSizeMm(p);
    ops.push(pushGraphicsState(), concatTransformationMatrix(...unitSquareMatrix(p, art, H)));
    if (e.formSize) {
      const { w, h } = e.formSize;
      if (e.swapped) {
        // Form turned 90° clockwise into the unit square: s = q / h, t = 1 − p / w.
        ops.push(concatTransformationMatrix(0, -1 / w, 1 / h, 0, 0, 1));
      } else {
        ops.push(concatTransformationMatrix(1 / w, 0, 0, 1 / h, 0, 0));
      }
    }
    ops.push(drawObject(e.name), popGraphicsState());
  }

  // Optional black outline on the sticker edge.
  if (input.outlinePath) {
    const outline: PDFOperator[] = [];
    for (const p of frame.placements) {
      const local = input.outlinePath(p);
      if (!local || local.length === 0) continue;
      outline.push(...pathOperators(toPage(local, p, input.artworkSizeMm(p).heightMm), H), stroke());
    }
    if (outline.length) {
      ops.push(pushGraphicsState(), setStrokingRgbColor(0, 0, 0), setLineWidth(0.25), ...outline, popGraphicsState());
    }
  }

  // Registration marks: yellow square under a black circle, no stroke.
  for (const c of cutFrameMarkCentresMm(plan.frameWidthMm, H)) {
    const half = MARK_SQUARE_MM / 2;
    ops.push(
      pushGraphicsState(),
      setFillingRgbColor(MARK_YELLOW.r, MARK_YELLOW.g, MARK_YELLOW.b),
      ...pathOperators(
        [
          { op: "M", x: c.x - half, y: c.y - half },
          { op: "L", x: c.x + half, y: c.y - half },
          { op: "L", x: c.x + half, y: c.y + half },
          { op: "L", x: c.x - half, y: c.y + half },
          { op: "Z" },
        ],
        H,
      ),
      fill(),
      setFillingRgbColor(MARK_BLACK.r, MARK_BLACK.g, MARK_BLACK.b),
      ...pathOperators(circlePath(c.x, c.y, MARK_CIRCLE_DIAMETER_MM / 2), H),
      fill(),
      popGraphicsState(),
    );
  }
  page.pushOperators(...ops);

  // Order boxes (grey 0.25 pt) + «#order» labels (Helvetica 6 pt) above the top-left corner.
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  for (const g of frame.groups) {
    page.drawRectangle({
      x: g.xMm * MM_TO_PT,
      y: (H - g.yMm - g.heightMm) * MM_TO_PT,
      width: g.widthMm * MM_TO_PT,
      height: g.heightMm * MM_TO_PT,
      borderColor: rgb(0.5, 0.5, 0.5),
      borderWidth: 0.25,
    });
    page.drawText(`#${g.orderNumber}`, {
      x: g.xMm * MM_TO_PT,
      y: (H - g.yMm + 0.8) * MM_TO_PT,
      size: GROUP_LABEL_FONT_PT,
      font: helv,
      color: rgb(0, 0, 0),
    });
  }

  // Frame number bottom-centre.
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const label = input.frameLabel.replace(/[^\x20-\x7e]/g, "?");
  const tw = bold.widthOfTextAtSize(label, FRAME_NUMBER_FONT_PT);
  page.drawText(label, {
    x: (plan.frameWidthMm * MM_TO_PT) / 2 - tw / 2,
    y: FRAME_NUMBER_BASELINE_MM * MM_TO_PT,
    size: FRAME_NUMBER_FONT_PT,
    font: bold,
    color: rgb(0, 0, 0),
  });

  return doc.save({ useObjectStreams: false });
}

/** CUT pdf of one frame: closed red 1 pt strokes only. */
export async function buildCutFrameCutPdf(input: CutFramePdfInput): Promise<Uint8Array> {
  const { plan } = input;
  const frame = plan.frames[input.frameIndex];
  if (!frame) throw new Error(`cut frame ${input.frameIndex} not in plan`);
  const H = frame.lengthMm;
  const doc = await PDFDocument.create();
  const page = pageOf(doc, plan, frame);
  const ops: PDFOperator[] = [
    pushGraphicsState(),
    setStrokingRgbColor(CUT_RED.r, CUT_RED.g, CUT_RED.b),
    setLineWidth(CUT_STROKE_PT),
  ];
  for (const p of frame.placements) {
    const local = input.cutPath(p);
    if (local.length === 0) continue;
    const closed = local[local.length - 1]!.op === "Z" ? local : [...local, { op: "Z" as const }];
    ops.push(...pathOperators(toPage(closed, p, input.artworkSizeMm(p).heightMm), H), stroke());
  }
  ops.push(popGraphicsState());
  page.pushOperators(...ops);
  return doc.save({ useObjectStreams: false });
}

function circlePath(cx: number, cy: number, r: number): PathOp[] {
  const k = BEZIER_K * r;
  return [
    { op: "M", x: cx + r, y: cy },
    { op: "C", x1: cx + r, y1: cy + k, x2: cx + k, y2: cy + r, x: cx, y: cy + r },
    { op: "C", x1: cx - k, y1: cy + r, x2: cx - r, y2: cy + k, x: cx - r, y: cy },
    { op: "C", x1: cx - r, y1: cy - k, x2: cx - k, y2: cy - r, x: cx, y: cy - r },
    { op: "C", x1: cx + k, y1: cy - r, x2: cx + r, y2: cy - k, x: cx + r, y: cy },
    { op: "Z" },
  ];
}

/** Grey 0.25 pt guide line across the gap between two frames of a roll PDF. */
export const ROLL_GUIDE_GREY = 0.6;

export interface CutRollPdfFrame {
  /** PRINT pdf of the frame (one page, 370 mm × frame length). */
  bytes: Uint8Array;
}

/**
 * ROLL pdf: the frames' PRINT pages embedded as they are (no re-raster),
 * frame 1 at the top. Page = longest frame × (frames × 370 + gaps).
 */
export async function buildCutRollPdf(frames: readonly CutRollPdfFrame[], gapMm: number = LF_CUT_ROLL_GAP_MM): Promise<Uint8Array> {
  if (frames.length === 0) throw new Error("roll without frames");
  const doc = await PDFDocument.create();
  const embedded = [];
  for (const f of frames) {
    const [ep] = await doc.embedPdf(f.bytes, [0]);
    if (!ep) throw new Error("empty frame PDF");
    embedded.push(ep);
  }
  const gap = gapMm * MM_TO_PT;
  // Turned 90°: the frame's length runs across the page, its width down it.
  const pageW = Math.max(...embedded.map((e) => e.height));
  const pageH = embedded.reduce((s, e) => s + e.width, 0) + gap * (embedded.length - 1);
  const page = doc.addPage([pageW, pageH]);
  let top = pageH;
  embedded.forEach((e, i) => {
    const bottom = top - e.width;
    // 90° CCW about (x, y): the frame occupies [x − h, x] × [y, y + w].
    page.drawPage(e, { x: e.height, y: bottom, rotate: degrees(90) });
    if (i < embedded.length - 1) {
      const yLine = bottom - gap / 2;
      page.drawLine({
        start: { x: 0, y: yLine },
        end: { x: pageW, y: yLine },
        thickness: 0.25,
        color: rgb(ROLL_GUIDE_GREY, ROLL_GUIDE_GREY, ROLL_GUIDE_GREY),
      });
    }
    top = bottom - gap;
  });
  return doc.save({ useObjectStreams: false });
}
