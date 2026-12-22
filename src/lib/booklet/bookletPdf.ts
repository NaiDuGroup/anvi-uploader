/**
 * Booklet sheets as print-ready PDFs for the Ricoh, composed with pdf-lib in
 * the browser (and in Node for tests): one page per printed side, A4+ laid
 * landscape exactly as the A5 flyer «Скачать макет» (`buildSheetPdf` with
 * `landscape`), the grey guillotine frame around the block as on flyers.
 *
 * Pages are placed as vectors: a PDF page is embedded as a form XObject
 * (`embedPages`, copied into the target at once so the source file can be
 * dropped), a JPEG as-is, an 8-bit PNG by its compressed stream; nothing is
 * rasterised. Each source is embedded ONCE and drawn wherever it is needed
 * (pairs, covers). Files are loaded one at a time.
 *
 * A page without bleed is placed at the trim size and its bleed is filled by
 * drawing the page again mirrored into the four edge strips and corners
 * (clipped), so the colour runs past the cut without shrinking the page.
 *
 * A landscape booklet uses the same sheet, slots and page: its 210 × 148
 * pages go into the slots unturned (fronts) or half-turned (backs); the
 * turn comes from `contentTurn` and {@link slotMatrix} draws any of them.
 *
 * Proportions are kept ({@link bookletPageFit}): a page within 1 % of the
 * A5 proportions is scaled over the trim as before; one further off (a PDF
 * page may be up to 3 % off on each side) is fitted whole and centred with
 * one scale, the rest of the trim stays white, and the tool warns.
 */

import {
  LineCapStyle,
  PDFDocument,
  StandardFonts,
  clip,
  concatTransformationMatrix,
  drawObject,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setLineCap,
  setLineWidth,
  setStrokingRgbColor,
  stroke,
  type PDFName,
  type PDFOperator,
  type PDFPage,
  type PDFRef,
} from "pdf-lib";
import { ownBytes } from "@/lib/files/ownBytes";
import { embedPngPassThrough, isPngPassThrough, parsePng } from "@/lib/pdf/pngPassThrough";
import { asciiSlug, landscapeTurnMatrix } from "@/lib/pdf/sheetPageTurn";
import {
  bookletSlugPlacement,
  bookletSlugText,
  contentTurn,
  turnVector,
  type BookletGeometry,
  type BookletSheet,
  type BookletSlotContent,
  type QuarterTurn,
} from "./bookletImposition";
import { rawToVisualMatrix, type BoxPt, type PdfRotation } from "./bookletSource";

const MM = 72 / 25.4;
/** The flyer frame: 3 px at 300 DPI, grey 153. */
const FRAME_WIDTH_MM = (3 / 300) * 25.4;
const FRAME_GRAY = 153 / 255;
/** Mirrored strips reach this far into the trim, under the page (no hairline seam). */
const SEAM_OVERLAP_MM = 0.1;

type Mat = [number, number, number, number, number, number];

/** One uploaded page, as the composer needs it. */
export type BookletPdfSource =
  | {
      kind: "pdf";
      /** Same key = same file: loaded once for all its pages. */
      fileKey: string;
      load: () => Promise<Uint8Array | ArrayBuffer>;
      pageIndex: number;
      mediaBox: BoxPt;
      rotation: PdfRotation;
      /** Trim in visual page space (pt). */
      trim: BoxPt;
      bleedMm: number;
    }
  | {
      kind: "jpg" | "png";
      fileKey: string;
      load: () => Promise<Uint8Array | ArrayBuffer>;
      /** EXIF orientation (JPEG), 1 = as stored. */
      orientation?: number;
      /** The picture is the trim plus this bleed per side (mm). */
      bleedMm: number;
      /** Visible pixel size (EXIF applied): a picture of other proportions is fitted whole. Absent = stretched. */
      widthPx?: number;
      heightPx?: number;
    };

/** Proportions within 1 % (log) are scaled over the trim, as always; further off, the page is fitted whole. */
const FILL_ASPECT_LOG = 0.01;

export interface BookletPageFit {
  /** Where the page's content goes in its box (mm from the box's top-left): the trim, for a picture trim + bleed. */
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  /** Other proportions: fitted whole and centred instead of stretched. */
  fitted: boolean;
  /** How far the proportions are from the box's (%, one decimal). */
  offPct: number;
  /** Blank field on each of two sides of the box (mm, one decimal; 0 when stretched). */
  marginMm: number;
}

/**
 * How a page goes into its slot: a PDF page's trim onto the A5 trim, a
 * picture onto the trim plus its bleed (`geometry` = the upright page trim
 * of the booklet's orientation). Within 1 % stretched over the box
 * (unnoticeable, and the page keeps reaching the cut), further off fitted
 * whole with one scale and centred. Pure.
 */
export function bookletPageFit(
  source: BookletPdfSource,
  geometry: Pick<BookletGeometry, "trimWidthMm" | "trimHeightMm">,
): BookletPageFit {
  const e = source.kind === "pdf" ? 0 : source.bleedMm;
  const boxW = geometry.trimWidthMm + 2 * e;
  const boxH = geometry.trimHeightMm + 2 * e;
  const fill: BookletPageFit = { xMm: 0, yMm: 0, widthMm: boxW, heightMm: boxH, fitted: false, offPct: 0, marginMm: 0 };
  const aspect =
    source.kind === "pdf"
      ? source.trim.width / source.trim.height
      : source.widthPx && source.heightPx
        ? source.widthPx / source.heightPx
        : null;
  if (!aspect || !(aspect > 0)) return fill;
  const off = Math.log(aspect / (boxW / boxH));
  const offPct = Math.round((Math.exp(Math.abs(off)) - 1) * 1000) / 10;
  if (Math.abs(off) <= FILL_ASPECT_LOG) return { ...fill, offPct };
  const widthMm = off > 0 ? boxW : boxH * aspect;
  const heightMm = off > 0 ? boxW / aspect : boxH;
  const xMm = (boxW - widthMm) / 2;
  const yMm = (boxH - heightMm) / 2;
  return { xMm, yMm, widthMm, heightMm, fitted: true, offPct, marginMm: Math.round(Math.max(xMm, yMm) * 10) / 10 };
}

interface Embedded {
  name: PDFRef;
  /** XObject units → page-local mm (origin at the trim's top-left, y down). */
  toLocal: Mat[];
  bleedMm: number;
}

/**
 * Page-local mm (trim top-left origin, y down; the upright page trim of the
 * geometry's orientation) → portrait sheet pt (PDF, y up) for a slot: the
 * page centre on the slot centre, turned by `turn` (`turnVector`).
 */
export function slotMatrix(geometry: BookletGeometry, slot: number, turn: QuarterTurn): Mat {
  const rect = geometry.slots[slot]!;
  const cx = rect.xMm + rect.widthMm / 2;
  const cy = rect.yMm + rect.heightMm / 2;
  const H = geometry.sheetHeightMm;
  const a0 = geometry.trimWidthMm / 2;
  const b0 = geometry.trimHeightMm / 2;
  // d = (a − a0, b − b0); sheet = c + R·d with R the turn (columns: where x and y go).
  const ex = turnVector(turn, { x: 1, y: 0 });
  const ey = turnVector(turn, { x: 0, y: 1 });
  const [r11, r21, r12, r22] = [ex.x, ex.y, ey.x, ey.y];
  // PDF: X = k·x, Y = k·(H − y).
  const k = MM;
  const z = (n: number) => n || 0;
  return [
    z(k * r11),
    z(-k * r21),
    z(k * r12),
    z(-k * r22),
    k * (cx - r11 * a0 - r12 * b0),
    k * (H - cy + r21 * a0 + r22 * b0),
  ];
}

/** EXIF orientation as a map of the normalised picture (y down): stored → visible. */
function orientationMatrix(orientation: number | undefined): Mat {
  switch (orientation) {
    case 2:
      return [-1, 0, 0, 1, 1, 0];
    case 3:
      return [-1, 0, 0, -1, 1, 1];
    case 4:
      return [1, 0, 0, -1, 0, 1];
    case 5:
      return [0, 1, 1, 0, 0, 0];
    case 6:
      return [0, 1, -1, 0, 1, 0];
    case 7:
      return [0, -1, -1, 0, 1, 1];
    case 8:
      return [0, -1, 1, 0, 0, 1];
    default:
      return [1, 0, 0, 1, 0, 0];
  }
}

/**
 * Browser fast path for PNGs that cannot pass through (alpha, 16 bit,
 * palette, interlace): decode natively, flatten on white paper, deflate
 * natively. pdf-lib's own PNG path decodes and re-deflates in JavaScript
 * (about half a second and a lot of garbage per A5 page at 300 dpi). Null
 * where the browser APIs are missing (Node: tests) — pdf-lib then.
 */
async function embedPngNative(doc: PDFDocument, bytes: Uint8Array): Promise<PDFRef | null> {
  if (
    typeof createImageBitmap !== "function" ||
    typeof OffscreenCanvas === "undefined" ||
    typeof CompressionStream === "undefined"
  ) {
    return null;
  }
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: "image/png" }), { imageOrientation: "none" });
    const { width, height } = bitmap;
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
      rgb[j] = rgba[i]!;
      rgb[j + 1] = rgba[i + 1]!;
      rgb[j + 2] = rgba[i + 2]!;
    }
    const deflated = new Uint8Array(
      await new Response(new Blob([rgb]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer(),
    );
    const stream = doc.context.stream(deflated, {
      Type: "XObject",
      Subtype: "Image",
      Width: width,
      Height: height,
      ColorSpace: "DeviceRGB",
      BitsPerComponent: 8,
      Filter: "FlateDecode",
    });
    return doc.context.register(stream);
  } catch (error) {
    console.warn("booklet: native PNG embed failed, using pdf-lib:", error);
    return null;
  } finally {
    bitmap?.close();
  }
}

async function embedSource(
  doc: PDFDocument,
  source: BookletPdfSource,
  bytes: Uint8Array,
): Promise<PDFRef> {
  if (source.kind === "jpg") {
    return (await doc.embedJpg(ownBytes(bytes))).ref;
  }
  if (source.kind === "png") {
    const parsed = parsePng(bytes);
    if (isPngPassThrough(parsed)) return embedPngPassThrough(doc, parsed);
    return (await embedPngNative(doc, bytes)) ?? (await doc.embedPng(bytes)).ref;
  }
  throw new Error("embedSource: pdf pages are embedded per file");
}

function localMatrices(source: BookletPdfSource, geometry: BookletGeometry): Mat[] {
  const fit = bookletPageFit(source, geometry);
  if (source.kind === "pdf") {
    const t = source.trim;
    const sA = fit.widthMm / t.width;
    const sB = fit.heightMm / t.height;
    // Applied right to left: raw → visual → local.
    return [
      [sA, 0, 0, -sB, fit.xMm - sA * t.x, fit.yMm + sB * (t.y + t.height)],
      rawToVisualMatrix(source.rotation, source.mediaBox),
    ];
  }
  const e = source.bleedMm;
  return [
    [fit.widthMm, 0, 0, fit.heightMm, fit.xMm - e, fit.yMm - e],
    orientationMatrix(source.orientation),
    // Image unit square (y up) → normalised stored picture (y down).
    [1, 0, 0, -1, 0, 1],
  ];
}

/** Load every page the sheets use, one file at a time. */
async function embedAll(
  doc: PDFDocument,
  sources: readonly BookletPdfSource[],
  pages: ReadonlySet<number>,
  geometry: BookletGeometry,
  onProgress?: (done: number, total: number) => void,
): Promise<Map<number, Embedded>> {
  const out = new Map<number, Embedded>();
  const byFile = new Map<string, number[]>();
  for (const page of [...pages].sort((a, b) => a - b)) {
    const source = sources[page];
    if (!source) throw new Error(`booklet: no source for page ${page + 1}`);
    const list = byFile.get(source.fileKey) ?? [];
    list.push(page);
    byFile.set(source.fileKey, list);
  }
  let done = 0;
  const total = pages.size;
  for (const list of byFile.values()) {
    const first = sources[list[0]!]!;
    const raw = await first.load();
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    if (first.kind === "pdf") {
      const src = await PDFDocument.load(bytes, { updateMetadata: false });
      const srcPages = list.map((p) => {
        const s = sources[p]!;
        if (s.kind !== "pdf") throw new Error("booklet: mixed file kinds");
        return src.getPage(s.pageIndex);
      });
      const boxes = list.map((p) => {
        const s = sources[p] as Extract<BookletPdfSource, { kind: "pdf" }>;
        const m = s.mediaBox;
        return { left: m.x, bottom: m.y, right: m.x + m.width, top: m.y + m.height };
      });
      const embedded = await doc.embedPages(srcPages, boxes);
      embedded.forEach((e, i) => {
        const page = list[i]!;
        const s = sources[page]!;
        out.set(page, { name: e.ref, toLocal: localMatrices(s, geometry), bleedMm: s.bleedMm });
      });
    } else {
      const ref = await embedSource(doc, first, bytes);
      for (const page of list) {
        const s = sources[page]!;
        out.set(page, { name: ref, toLocal: localMatrices(s, geometry), bleedMm: s.bleedMm });
      }
    }
    done += list.length;
    onProgress?.(done, total);
    // Let the browser breathe (and collect the file) between files.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return out;
}

function drawChain(name: PDFName, chain: readonly Mat[]): PDFOperator[] {
  return [...chain.map((m) => concatTransformationMatrix(...m)), drawObject(name)];
}

/** One page into one slot: clipped to trim + bleed, missing bleed mirrored from the edges. */
function slotOperators(
  pdfPage: PDFPage,
  embedded: Embedded,
  geometry: BookletGeometry,
  slot: number,
  turn: QuarterTurn,
): PDFOperator[] {
  const name = pdfPage.node.newXObject("P", embedded.name);
  const W = geometry.trimWidthMm;
  const H = geometry.trimHeightMm;
  const E = geometry.bleedMm;
  const ops: PDFOperator[] = [pushGraphicsState(), concatTransformationMatrix(...slotMatrix(geometry, slot, turn))];
  const hasBleed = embedded.bleedMm >= E - 0.3;
  const clipped = (x: number, y: number, w: number, h: number, mirror: Mat | null): PDFOperator[] => [
    pushGraphicsState(),
    rectangle(x, y, w, h),
    clip(),
    endPath(),
    ...(mirror ? [concatTransformationMatrix(...mirror)] : []),
    ...drawChain(name, embedded.toLocal),
    popGraphicsState(),
  ];
  if (hasBleed) {
    ops.push(...clipped(-E, -E, W + 2 * E, H + 2 * E, null));
  } else {
    // Edge strips first, reaching a hair into the trim so the page drawn over
    // them leaves no seam: a → −a (left), a → 2W − a (right), b → −b (top),
    // b → 2H − b (bottom); corners take both mirrors.
    const o = SEAM_OVERLAP_MM;
    const mx: Array<[number, Mat]> = [
      [-E, [-1, 0, 0, 1, 0, 0]],
      [W - o, [-1, 0, 0, 1, 2 * W, 0]],
    ];
    const my: Array<[number, Mat]> = [
      [-E, [1, 0, 0, -1, 0, 0]],
      [H - o, [1, 0, 0, -1, 0, 2 * H]],
    ];
    for (const [x0, m] of mx) ops.push(...clipped(x0, 0, E + o, H, m));
    for (const [y0, m] of my) ops.push(...clipped(0, y0, W, E + o, m));
    for (const [x0, m1] of mx) {
      for (const [y0, m2] of my) {
        const both: Mat = [m1[0] * m2[0], 0, 0, m1[3] * m2[3], m1[4], m2[5]];
        ops.push(...clipped(x0, y0, E + o, E + o, both));
      }
    }
    ops.push(...clipped(0, 0, W, H, null));
  }
  ops.push(popGraphicsState());
  return ops;
}

function frameOperators(geometry: BookletGeometry): PDFOperator[] {
  const b = geometry.block;
  const w = FRAME_WIDTH_MM;
  const H = geometry.sheetHeightMm;
  const x = (b.xMm + w / 2) * MM;
  const y = (H - b.yMm - b.heightMm + w / 2) * MM;
  return [
    pushGraphicsState(),
    setStrokingRgbColor(FRAME_GRAY, FRAME_GRAY, FRAME_GRAY),
    setLineWidth(w * MM),
    setLineCap(LineCapStyle.Butt),
    rectangle(x, y, (b.widthMm - w) * MM, (b.heightMm - w) * MM),
    stroke(),
    popGraphicsState(),
  ];
}

export interface BuildBookletPdfInput {
  geometry: BookletGeometry;
  sheets: readonly BookletSheet[];
  /** By page index (0-based), every page the sheets use. */
  sources: readonly BookletPdfSource[];
  pageCount: number;
  title?: string;
  slugs?: boolean;
  onProgress?: (done: number, total: number) => void;
}

/** Pages in print order: sheet 1 front, sheet 1 back, sheet 2 front… (one-sided sheets: fronts only). */
export async function buildBookletPdf(input: BuildBookletPdfInput): Promise<Uint8Array> {
  const { geometry, sheets } = input;
  if (sheets.length === 0) throw new Error("booklet: no sheets");
  const doc = await PDFDocument.create();
  if (input.title) doc.setTitle(input.title);
  doc.setProducer("anvi print");
  doc.setCreator("anvi print");

  const pages = new Set<number>();
  for (const sheet of sheets) {
    for (const side of [sheet.front, sheet.back]) {
      for (const content of side ?? []) if (content?.page != null) pages.add(content.page);
    }
  }
  const embedded = await embedAll(doc, input.sources, pages, geometry, input.onProgress);
  const font = input.slugs === false ? null : await doc.embedFont(StandardFonts.Helvetica);

  const sheetW = geometry.sheetWidthMm * MM;
  const sheetH = geometry.sheetHeightMm * MM;
  sheets.forEach((sheet, sheetIndex) => {
    const sides: Array<{ side: "front" | "back"; slots: readonly (BookletSlotContent | null)[] }> = [
      { side: "front", slots: sheet.front },
      ...(sheet.back ? [{ side: "back" as const, slots: sheet.back }] : []),
    ];
    for (const { slots } of sides) {
      // Landscape, as the flyer layout: the portrait sheet turned 90° clockwise.
      const pdfPage = doc.addPage([sheetH, sheetW]);
      const ops: PDFOperator[] = [pushGraphicsState(), concatTransformationMatrix(...landscapeTurnMatrix(sheetW))];
      slots.forEach((content, slot) => {
        if (!content || content.page == null) return;
        const e = embedded.get(content.page);
        if (!e) throw new Error(`booklet: page ${content.page + 1} not embedded`);
        ops.push(...slotOperators(pdfPage, e, geometry, slot, contentTurn(content.side, geometry.orientation)));
      });
      ops.push(...frameOperators(geometry));
      pdfPage.pushOperators(...ops);
      if (font) {
        slots.forEach((content, slot) => {
          if (!content) return;
          const at = bookletSlugPlacement(geometry, slot);
          if (!at) return;
          const ctx = { sheet: sheetIndex, sheets: sheets.length, pageCount: input.pageCount, orientation: geometry.orientation };
          pdfPage.drawText(asciiSlug(bookletSlugText(content, ctx)), {
            x: at.xMm * MM,
            y: (geometry.sheetHeightMm - at.yMm) * MM,
            size: at.sizePt,
            font,
            color: rgb(0, 0, 0),
          });
        });
      }
      pdfPage.pushOperators(popGraphicsState());
      pdfPage.setTrimBox(0, 0, sheetH, sheetW);
    }
  });

  return doc.save({ useObjectStreams: false });
}
