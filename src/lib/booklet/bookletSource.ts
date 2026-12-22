/**
 * Booklet page files: is it an A5 page of the booklet's orientation, and
 * where are its trim and bleed? Pure size rules plus the PDF box reading
 * (pdf-lib, browser + Node).
 *
 * A booklet is portrait (148 × 210, spiral on the left long edge) or
 * landscape (210 × 148, spiral on the left short edge); every rule below is
 * the same for both with width and height swapped ({@link bookletTrimMm}).
 * Accepted: A5 at the trim size, or with a bleed around it (portrait
 * 152 × 214 for 2 mm, 154 × 216 for 3 mm; landscape the other way round). Pictures are judged by their
 * pixel proportions within 3 % (as `lineArtwork.ts`; the dpi written in a
 * file means nothing); the three sizes differ by less than that, so the
 * nearest proportion wins (a known dpi that gives one of the sizes within
 * 1 mm wins first) and the operator can correct it per page. PDF pages are
 * measured: a TrimBox smaller than the page is the trim, with whatever bleed
 * the BleedBox/page gives; otherwise the page is the trim plus an even bleed.
 * Pages of the other orientation are refused, not turned (reason
 * `landscape` in a portrait booklet, `portrait` in a landscape one). A PDF goes in whole or not at
 * all ({@link bookletPdfFileVerdict}): without one refused page every later
 * page would shift and fronts and backs would swap.
 */

import { PDFDocument, type PDFPage } from "pdf-lib";

/** Portrait A5, the trim of a portrait booklet page. */
export const BOOKLET_TRIM_MM = { widthMm: 148, heightMm: 210 } as const;

/** Booklet orientation: portrait (spiral on the long edge) or landscape (spiral on the short edge). */
export type BookletOrientation = "portrait" | "landscape";
export const BOOKLET_ORIENTATIONS: readonly BookletOrientation[] = ["portrait", "landscape"];

/** Upright trim of one page of a booklet of this orientation (mm). */
export function bookletTrimMm(orientation: BookletOrientation = "portrait"): { widthMm: number; heightMm: number } {
  return orientation === "landscape"
    ? { widthMm: BOOKLET_TRIM_MM.heightMm, heightMm: BOOKLET_TRIM_MM.widthMm }
    : { widthMm: BOOKLET_TRIM_MM.widthMm, heightMm: BOOKLET_TRIM_MM.heightMm };
}

/** The refusal reason of a page of the other orientation: what the page IS. */
function otherOrientationReason(orientation: BookletOrientation): "landscape" | "portrait" {
  return orientation === "landscape" ? "portrait" : "landscape";
}
/** Bleeds a picture may carry (mm per side). */
export const BOOKLET_IMAGE_BLEEDS_MM = [0, 2, 3] as const;
export type BookletImageBleedMm = (typeof BOOKLET_IMAGE_BLEEDS_MM)[number];

/** Proportions within 3 % (log scale), as `lineArtwork.ts`. */
const ASPECT_TOLERANCE = Math.log(1.03);
/** Each side of a PDF trim within 3 %. */
const PAGE_TOLERANCE = 0.03;
/** A bleed smaller than this (mm) is treated as none. */
const MIN_BLEED_MM = 0.8;
const MAX_BLEED_MM = 10;
const MM_PER_PT = 25.4 / 72;

export type BookletRefusal =
  | { reason: "landscape"; widthMm?: number; heightMm?: number; widthPx?: number; heightPx?: number }
  | { reason: "portrait"; widthMm?: number; heightMm?: number; widthPx?: number; heightPx?: number }
  | { reason: "size"; widthMm?: number; heightMm?: number; widthPx?: number; heightPx?: number }
  | { reason: "unreadable" }
  | { reason: "encrypted" };

// ─── Pictures ──────────────────────────────────────────────────────────────

function aspectOf(bleedMm: number, orientation: BookletOrientation): number {
  const trim = bookletTrimMm(orientation);
  return (trim.widthMm + 2 * bleedMm) / (trim.heightMm + 2 * bleedMm);
}

export type ImageVerdict = { ok: true; bleedMm: BookletImageBleedMm } | { ok: false; refusal: BookletRefusal };

/** Visible pixel size (EXIF applied) → bleed class, or why it is refused. */
export function judgeBookletImage(
  widthPx: number,
  heightPx: number,
  dpi?: number | null,
  orientation: BookletOrientation = "portrait",
): ImageVerdict {
  if (!(widthPx > 0) || !(heightPx > 0)) return { ok: false, refusal: { reason: "unreadable" } };
  const trim = bookletTrimMm(orientation);
  const other = otherOrientationReason(orientation);
  const aspect = widthPx / heightPx;
  /** The page is wide where the booklet's page is tall (or the other way round). */
  const turned = trim.widthMm > trim.heightMm ? aspect < 1 : aspect > 1;
  const fits = (a: number) => Math.abs(Math.log(a / aspectOf(0, orientation))) <= ASPECT_TOLERANCE * 1.5;
  if (turned && fits(1 / aspect)) {
    return { ok: false, refusal: { reason: other, widthPx, heightPx } };
  }
  if (dpi && dpi > 1) {
    const w = (widthPx / dpi) * 25.4;
    const h = (heightPx / dpi) * 25.4;
    for (const bleed of BOOKLET_IMAGE_BLEEDS_MM) {
      if (Math.abs(w - (trim.widthMm + 2 * bleed)) <= 1 && Math.abs(h - (trim.heightMm + 2 * bleed)) <= 1) {
        return { ok: true, bleedMm: bleed };
      }
    }
  }
  let best: { bleed: BookletImageBleedMm; distance: number } | null = null;
  for (const bleed of BOOKLET_IMAGE_BLEEDS_MM) {
    const distance = Math.abs(Math.log(aspect / aspectOf(bleed, orientation)));
    if (distance <= ASPECT_TOLERANCE && (!best || distance < best.distance)) best = { bleed, distance };
  }
  if (!best) return { ok: false, refusal: { reason: turned ? other : "size", widthPx, heightPx } };
  return { ok: true, bleedMm: best.bleed };
}

/**
 * Orientation of a picture page: the booklet orientation it fits, or null
 * (refused in both). A JPEG's visible size (EXIF applied) decides.
 */
export function bookletImageOrientation(widthPx: number, heightPx: number, dpi?: number | null): BookletOrientation | null {
  for (const orientation of BOOKLET_ORIENTATIONS) {
    if (judgeBookletImage(widthPx, heightPx, dpi, orientation).ok) return orientation;
  }
  return null;
}

// ─── PDF pages ─────────────────────────────────────────────────────────────

export interface BoxPt {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type PdfRotation = 0 | 90 | 180 | 270;

export interface BookletPdfPageGeometry {
  pageIndex: number;
  /** Raw MediaBox (pt, PDF coordinates): the embed bounding box. */
  mediaBox: BoxPt;
  /** /Rotate, clockwise. */
  rotation: PdfRotation;
  /** Trim in visual page space (pt, y up, origin at the visual lower-left of the MediaBox). */
  trim: BoxPt;
  /** Bleed available on every side of the trim (mm, 0 = none: it is generated by mirroring). */
  bleedMm: number;
  /** What the page shows (CropBox, visual space, pt): the thumbnail. */
  shown: BoxPt;
  /** Visual size of what the page shows (mm), for messages. */
  widthMm: number;
  heightMm: number;
}

export type PdfPageVerdict = { ok: true; page: BookletPdfPageGeometry } | { ok: false; pageIndex: number; refusal: BookletRefusal };

function normRotation(angle: number): PdfRotation {
  const r = (((Math.round(angle / 90) * 90) % 360) + 360) % 360;
  return r as PdfRotation;
}

/** Raw page point (relative to MediaBox lower-left) → visual page point. */
export function rawToVisual(rotation: PdfRotation, media: { width: number; height: number }, x: number, y: number): [number, number] {
  const mw = media.width;
  const mh = media.height;
  switch (rotation) {
    case 90:
      return [y, mw - x];
    case 180:
      return [mw - x, mh - y];
    case 270:
      return [mh - y, x];
    default:
      return [x, y];
  }
}

/** `cm` operands of {@link rawToVisual}. */
export function rawToVisualMatrix(rotation: PdfRotation, media: { width: number; height: number }): [number, number, number, number, number, number] {
  switch (rotation) {
    case 90:
      return [0, -1, 1, 0, 0, media.width];
    case 180:
      return [-1, 0, 0, -1, media.width, media.height];
    case 270:
      return [0, 1, -1, 0, media.height, 0];
    default:
      return [1, 0, 0, 1, 0, 0];
  }
}

function visualBox(box: BoxPt, media: BoxPt, rotation: PdfRotation): BoxPt {
  const corners = [
    rawToVisual(rotation, media, box.x - media.x, box.y - media.y),
    rawToVisual(rotation, media, box.x + box.width - media.x, box.y + box.height - media.y),
  ];
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.abs(xs[1]! - xs[0]!),
    height: Math.abs(ys[1]! - ys[0]!),
  };
}

function intersect(a: BoxPt, b: BoxPt): BoxPt {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const top = Math.min(a.y + a.height, b.y + b.height);
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, top - y) };
}

const mm = (pt: number) => pt * MM_PER_PT;
const pt = (mmValue: number) => mmValue / MM_PER_PT;

function nearTrim(widthMm: number, heightMm: number, trim: { widthMm: number; heightMm: number }): boolean {
  return Math.abs(widthMm / trim.widthMm - 1) <= PAGE_TOLERANCE && Math.abs(heightMm / trim.heightMm - 1) <= PAGE_TOLERANCE;
}

/**
 * Judge a page from its boxes (pt, raw PDF coordinates). `trimBox` /
 * `bleedBox` are only the boxes the file actually sets.
 */
export function judgeBookletPdfPage(input: {
  pageIndex: number;
  mediaBox: BoxPt;
  cropBox?: BoxPt | null;
  trimBox?: BoxPt | null;
  bleedBox?: BoxPt | null;
  rotation: number;
  /** Booklet orientation the page is judged for (default portrait). */
  orientation?: BookletOrientation;
}): PdfPageVerdict {
  const trim = bookletTrimMm(input.orientation);
  const other = otherOrientationReason(input.orientation ?? "portrait");
  const rotation = normRotation(input.rotation);
  const media = input.mediaBox;
  const shown = visualBox(input.cropBox ? intersect(input.cropBox, media) : media, media, rotation);
  const widthMm = Math.round(mm(shown.width) * 10) / 10;
  const heightMm = Math.round(mm(shown.height) * 10) / 10;
  const base = { pageIndex: input.pageIndex, mediaBox: media, rotation, shown, widthMm, heightMm };

  const explicitTrim = input.trimBox ? visualBox(intersect(input.trimBox, media), media, rotation) : null;
  const trimIsInside =
    explicitTrim != null &&
    (explicitTrim.width < shown.width - pt(0.5) || explicitTrim.height < shown.height - pt(0.5));
  if (explicitTrim && trimIsInside) {
    const tw = mm(explicitTrim.width);
    const th = mm(explicitTrim.height);
    if ((trim.widthMm > trim.heightMm ? tw < th : tw > th) && nearTrim(th, tw, trim)) {
      return { ok: false, pageIndex: input.pageIndex, refusal: { reason: other, widthMm: Math.round(tw * 10) / 10, heightMm: Math.round(th * 10) / 10 } };
    }
    if (!nearTrim(tw, th, trim)) {
      return { ok: false, pageIndex: input.pageIndex, refusal: { reason: "size", widthMm: Math.round(tw * 10) / 10, heightMm: Math.round(th * 10) / 10 } };
    }
    const outer = input.bleedBox ? intersect(visualBox(intersect(input.bleedBox, media), media, rotation), shown) : shown;
    const bleedPt = Math.min(
      explicitTrim.x - outer.x,
      explicitTrim.y - outer.y,
      outer.x + outer.width - explicitTrim.x - explicitTrim.width,
      outer.y + outer.height - explicitTrim.y - explicitTrim.height,
    );
    const bleed = Math.max(0, mm(bleedPt));
    return {
      ok: true,
      page: { ...base, trim: explicitTrim, bleedMm: bleed >= MIN_BLEED_MM ? Math.min(bleed, MAX_BLEED_MM) : 0 },
    };
  }

  const w = mm(shown.width);
  const h = mm(shown.height);
  // An even bleed around a centred A5: both sides grow by the same amount.
  const growW = w - trim.widthMm;
  const growH = h - trim.heightMm;
  const bleed = (growW + growH) / 4;
  if (Math.abs(growW - growH) <= 1.5 && bleed >= MIN_BLEED_MM && bleed <= MAX_BLEED_MM) {
    const inset = pt(bleed);
    return {
      ok: true,
      page: {
        ...base,
        trim: { x: shown.x + inset, y: shown.y + inset, width: shown.width - 2 * inset, height: shown.height - 2 * inset },
        bleedMm: bleed,
      },
    };
  }
  if (nearTrim(w, h, trim)) {
    return { ok: true, page: { ...base, trim: shown, bleedMm: 0 } };
  }
  // The other orientation: turned A5, with or without an even bleed.
  const turned =
    (trim.widthMm > trim.heightMm ? w < h : w > h) &&
    (nearTrim(h, w, trim) || Math.abs(w - h - (trim.heightMm - trim.widthMm)) < 15);
  return { ok: false, pageIndex: input.pageIndex, refusal: { reason: turned ? other : "size", widthMm, heightMm } };
}

function boxOf(page: PDFPage, getter: "getMediaBox" | "getCropBox" | "getTrimBox" | "getBleedBox"): BoxPt {
  const b = page[getter]();
  return { x: b.x, y: b.y, width: b.width, height: b.height };
}

export type BookletPdfFileVerdict =
  | { ok: true; pages: BookletPdfPageGeometry[] }
  | { ok: false; refused: Array<Extract<PdfPageVerdict, { ok: false }>>; pageCount: number };

/**
 * A PDF is taken whole or refused whole: keeping its other pages would
 * shift every page after a refused one (fronts and backs would swap).
 */
export function bookletPdfFileVerdict(verdicts: readonly PdfPageVerdict[]): BookletPdfFileVerdict {
  const refused = verdicts.filter((v): v is Extract<PdfPageVerdict, { ok: false }> => !v.ok);
  if (refused.length > 0 || verdicts.length === 0) return { ok: false, refused, pageCount: verdicts.length };
  return { ok: true, pages: verdicts.flatMap((v) => (v.ok ? [v.page] : [])) };
}

/** The boxes of every PDF page, as {@link judgeBookletPdfPage} takes them (judged again on an orientation switch). */
export type BookletPdfPageBoxes = Omit<Parameters<typeof judgeBookletPdfPage>[0], "orientation">;

export type BookletPdfBoxesResult = { ok: true; pages: BookletPdfPageBoxes[] } | { ok: false; refusal: BookletRefusal };

/** Read the page boxes of a PDF once (`PDFDocument.load` errors → «unreadable» / «encrypted»). */
export async function readBookletPdfBoxes(bytes: Uint8Array | ArrayBuffer): Promise<BookletPdfBoxesResult> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    const encrypted = error instanceof Error && /encrypt/i.test(error.message);
    return { ok: false, refusal: { reason: encrypted ? "encrypted" : "unreadable" } };
  }
  return {
    ok: true,
    pages: doc.getPages().map((page, pageIndex) => ({
      pageIndex,
      mediaBox: boxOf(page, "getMediaBox"),
      cropBox: page.node.CropBox() ? boxOf(page, "getCropBox") : null,
      trimBox: page.node.TrimBox() ? boxOf(page, "getTrimBox") : null,
      bleedBox: page.node.BleedBox() ? boxOf(page, "getBleedBox") : null,
      rotation: page.getRotation().angle,
    })),
  };
}

/** Every page judged for one orientation; an unreadable file is one «unreadable» verdict. */
export function judgeBookletPdfBoxes(boxes: BookletPdfBoxesResult, orientation: BookletOrientation = "portrait"): PdfPageVerdict[] {
  if (!boxes.ok) return [{ ok: false, pageIndex: 0, refusal: boxes.refusal }];
  return boxes.pages.map((page) => judgeBookletPdfPage({ ...page, orientation }));
}

/** Every page of a PDF judged (`PDFDocument.load` errors → one «unreadable»). */
export async function measureBookletPdf(
  bytes: Uint8Array | ArrayBuffer,
  orientation: BookletOrientation = "portrait",
): Promise<PdfPageVerdict[]> {
  return judgeBookletPdfBoxes(await readBookletPdfBoxes(bytes), orientation);
}
