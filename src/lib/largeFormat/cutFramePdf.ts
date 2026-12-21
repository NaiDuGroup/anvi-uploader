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
 * On the roll the PRINT page is a tile of the family roll layout («Собрать
 * макет», `rollLayoutPdfCore`), embedded as is — turned 90° CCW when the
 * packer lays the frame length across the roll (frame number at the right
 * edge; the operator turns the cut-off piece 90° clockwise to feed it).
 *
 * CUT — what Illustrator + CameraCut cut: the same page with ONLY closed
 * red (#E30613) 1 pt stroked paths — no fill, no image, no text, no marks
 * (anything else would be cut too).
 */
import {
  PDFDocument,
  StandardFonts,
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
  type PDFRef,
} from "pdf-lib";
import { ownBytes } from "@/lib/files/ownBytes";
import { mul, orientationMatrix, pageToStored, pdfRotationToOrientation, type Mat } from "./artworkPlacement";
import {
  FRAME_NUMBER_BASELINE_MM,
  FRAME_NUMBER_FONT_PT,
  MARK_CIRCLE_DIAMETER_MM,
  MARK_SQUARE_MM,
  markCentresMm,
  type LineMm,
} from "@/lib/cutContour/marks";
import { BEZIER_K, type PathOp } from "./contourGeometry";
import type { CutFrame, CutFramePlacement, CutFramePlan } from "./lfCutFrames";

export const MM_TO_PT = 72 / 25.4;
/** CameraCut cut colour #E30613. */
export const CUT_RED = { r: 0.89, g: 0.024, b: 0.075 } as const;
export const CUT_STROKE_PT = 1;
export {
  FRAME_NUMBER_BASELINE_MM,
  FRAME_NUMBER_FONT_PT,
  MARK_CENTRE_FROM_EDGE_MM,
  MARK_CIRCLE_DIAMETER_MM,
  MARK_SQUARE_MM,
} from "@/lib/cutContour/marks";
export const MARK_YELLOW = { r: 1, g: 1, b: 0 } as const;
export const MARK_BLACK = { r: 0.114, g: 0.114, b: 0.106 } as const;
export const GROUP_LABEL_FONT_PT = 6;

/** Registration mark centres (mm, top-left origin) of a frame page. */
export function cutFrameMarkCentresMm(frameWidthMm: number, frameLengthMm: number): Array<{ x: number; y: number }> {
  return markCentresMm(frameWidthMm, frameLengthMm);
}

/**
 * CameraCut registration marks of a `widthMm × heightMm` page (pdf points,
 * origin bottom-left of that page): a yellow 9 mm square under a black Ø5 mm
 * circle, centres 10 mm from both edges. Shared by the cut frames, sticker
 * sheets and the Purcell postcard sheets (drawn there under a translation).
 */
export function registrationMarkOperators(widthMm: number, heightMm: number): PDFOperator[] {
  const ops: PDFOperator[] = [];
  const half = MARK_SQUARE_MM / 2;
  for (const c of cutFrameMarkCentresMm(widthMm, heightMm)) {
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
        heightMm,
      ),
      fill(),
      setFillingRgbColor(MARK_BLACK.r, MARK_BLACK.g, MARK_BLACK.b),
      ...pathOperators(circlePath(c.x, c.y, MARK_CIRCLE_DIAMETER_MM / 2), heightMm),
      fill(),
      popGraphicsState(),
    );
  }
  return ops;
}

/** Prepared artwork of one file, drawn in the piece's own frame (ordered width × height). */
export type CutFrameArtwork =
  | { kind: "jpeg" | "png"; bytes: Uint8Array }
  /**
   * Vector / PDF artwork: its first page; `swapped` = turn 90° counter-clockwise
   * to match the ordered size, as the rasters are (`cutContour/artwork.ts`).
   */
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
  /** Registration marks (default true); false for a print-only sheet. */
  marks?: boolean;
  /** One identical page per label (sticker sheets: «11669-2 3/10»); default = one page, `frameLabel`. */
  pageLabels?: readonly string[];
  /** Page number shortened to this width (mm). */
  labelMaxWidthMm?: number;
  /**
   * Several frames of the plan as pages of one file, each with its label
   * (sticker «Пакет файлов»: every page holds other designs). Overrides
   * `frameIndex` / `pageLabels`; artwork is embedded once for all pages.
   */
  pages?: ReadonlyArray<{ frameIndex: number; label: string }>;
  /** Short grey trim ticks at both page edges at these heights (mm from the top): A4+ halves. */
  trimTicksYMm?: readonly number[];
  /** Thin grey lines of a page, page mm (guillotine ticks at the corners of ready sticker sheets). */
  greyLinesMm?: (frameIndex: number) => readonly LineMm[];
}

/** Trim tick length at the page edge (mm). */
export const TRIM_TICK_MM = 5;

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

/** PRINT pdf of one frame (or, with `pageLabels`, that frame repeated once per label). */
export async function buildCutFramePrintPdf(input: CutFramePrintPdfInput): Promise<Uint8Array> {
  const { plan } = input;
  const pages =
    input.pages ??
    (input.pageLabels ?? [input.frameLabel]).map((label) => ({ frameIndex: input.frameIndex, label }));
  for (const pg of pages) if (!plan.frames[pg.frameIndex]) throw new Error(`cut frame ${pg.frameIndex} not in plan`);
  const doc = await PDFDocument.create();

  // Artwork: embedded once per file, drawn for every copy on every page.
  // A PDF page is embedded by its trim box (bleed and marks stay outside the
  // piece; the box's own origin is honoured) and drawn as it is seen (/Rotate).
  type Embedded = { ref: PDFRef; formToUnit?: Mat };
  const embedded = new Map<string, Embedded>();
  const fileIds = [...new Set(pages.flatMap((pg) => plan.frames[pg.frameIndex]!.fileIds))];
  for (const fileId of fileIds) {
    const art = await input.getArtwork(fileId);
    if (art.kind === "pdf") {
      const source = (await PDFDocument.load(art.bytes, { ignoreEncryption: true, updateMetadata: false })).getPage(0);
      if (!source) throw new Error(`empty PDF artwork ${fileId}`);
      const box = source.getTrimBox();
      const ep = await doc.embedPage(source, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
      const toSeen = mul(orientationMatrix(pdfRotationToOrientation(source.getRotation().angle)), pageToStored(ep.width, ep.height));
      // Seen (unit square, y down) → the artwork as ordered (unit square, y up);
      // `swapped` = turned 90° counter-clockwise, as the rasters are: a turned
      // slot then draws it clockwise, and the two quarter turns cancel.
      const seenToUnit: Mat = art.swapped ? [0, 1, 1, 0, 0, 0] : [1, 0, 0, -1, 0, 1];
      embedded.set(fileId, { ref: ep.ref, formToUnit: mul(seenToUnit, toSeen) });
    } else {
      const img = art.kind === "png" ? await doc.embedPng(art.bytes) : await doc.embedJpg(ownBytes(art.bytes));
      embedded.set(fileId, { ref: img.ref });
    }
  }
  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  for (const { frameIndex, label: pageLabel } of pages) {
    const frame = plan.frames[frameIndex]!;
    const H = frame.lengthMm;
    const page = pageOf(doc, plan, frame);
    const names = new Map<string, PDFName>();
    for (const fileId of frame.fileIds) {
      const e = embedded.get(fileId);
      if (e) names.set(fileId, page.node.newXObject("CutArt", e.ref));
    }
    const ops: PDFOperator[] = [];
    for (const p of frame.placements) {
      const e = embedded.get(p.fileId);
      const name = names.get(p.fileId);
      if (!e || !name) continue;
      const art = input.artworkSizeMm(p);
      ops.push(pushGraphicsState(), concatTransformationMatrix(...unitSquareMatrix(p, art, H)));
      if (e.formToUnit) ops.push(concatTransformationMatrix(...e.formToUnit));
      ops.push(drawObject(name), popGraphicsState());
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
    if (input.marks !== false) ops.push(...registrationMarkOperators(plan.frameWidthMm, H));
    // A4+ halves: short grey ticks at the page edges where the sheet is cut apart. Ready sheets: at their corners.
    const grey: LineMm[] = [
      ...(input.trimTicksYMm ?? []).flatMap((y) => [
        { x0: 0, y0: y, x1: TRIM_TICK_MM, y1: y },
        { x0: plan.frameWidthMm - TRIM_TICK_MM, y0: y, x1: plan.frameWidthMm, y1: y },
      ]),
      ...(input.greyLinesMm?.(frameIndex) ?? []),
    ];
    if (grey.length > 0) {
      const tick = grey.flatMap((l) => [
        ...pathOperators([{ op: "M", x: l.x0, y: l.y0 }, { op: "L", x: l.x1, y: l.y1 }], H),
        stroke(),
      ]);
      ops.push(pushGraphicsState(), setStrokingRgbColor(0.6, 0.6, 0.6), setLineWidth(0.5), ...tick, popGraphicsState());
    }
    page.pushOperators(...ops);

    // Order boxes (grey 0.25 pt) + «#order» labels (Helvetica 6 pt) above the top-left corner.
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

    // Frame / sheet number bottom-centre, shortened to the reserved width.
    let label = pageLabel.replace(/[^\x20-\x7e]/g, "?");
    const maxW = input.labelMaxWidthMm != null ? input.labelMaxWidthMm * MM_TO_PT : Number.POSITIVE_INFINITY;
    while (label.length > 1 && bold.widthOfTextAtSize(label, FRAME_NUMBER_FONT_PT) > maxW) label = label.slice(0, -1);
    if (label.trim() !== "") {
      const tw = bold.widthOfTextAtSize(label, FRAME_NUMBER_FONT_PT);
      page.drawText(label, {
        x: (plan.frameWidthMm * MM_TO_PT) / 2 - tw / 2,
        y: FRAME_NUMBER_BASELINE_MM * MM_TO_PT,
        size: FRAME_NUMBER_FONT_PT,
        font: bold,
        color: rgb(0, 0, 0),
      });
    }
  }

  return doc.save({ useObjectStreams: false });
}

/**
 * CUT pdf of one frame: closed red 1 pt strokes only. `frameIndexes`: those
 * frames as pages of one file (sticker «Пакет файлов»: page N = PRINT page N).
 */
export async function buildCutFrameCutPdf(input: CutFramePdfInput & { frameIndexes?: readonly number[] }): Promise<Uint8Array> {
  const { plan } = input;
  const doc = await PDFDocument.create();
  for (const frameIndex of input.frameIndexes ?? [input.frameIndex]) {
    const frame = plan.frames[frameIndex];
    if (!frame) throw new Error(`cut frame ${frameIndex} not in plan`);
    const H = frame.lengthMm;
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
  }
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
