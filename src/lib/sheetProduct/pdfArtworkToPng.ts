/**
 * Rasterises PDF artwork for the sheet-product layouts (business cards,
 * flyers), which are built as PNG. Only the first page is used: each printed
 * side arrives as its own file. The page box becomes the image, so a PDF made
 * at trim + bleed stays trim + bleed and one made at the trim size still gets
 * its bleed generated afterwards. A print PDF whose bleed lies outside its
 * crop box (crop box = trim box) is rendered with the bleed — the box the
 * upload check measured it by (`pdfBleedBox`); crop marks and slugs around it
 * never come along (the trim box is rendered then). A line printed without
 * bleed (a whole-sheet postcard) renders the trim box only.
 */

import { PDFDocument } from "pdf-lib";
import { pdfBleedBox, pdfTrimBox } from "@/lib/files/pdfPageMeta";
import {
  DOMMatrix,
  ImageData,
  Path2D,
  createCanvas,
  type Canvas,
  type SKRSContext2D,
} from "@napi-rs/canvas";

export const SHEET_ARTWORK_PDF_UNREADABLE = "sheet_artwork_pdf_unreadable";

const PT_PER_INCH = 72;
/** Larger pages are not card or flyer artwork; refuse instead of exhausting memory. */
const MAX_SIDE_PX = 12_000;

export function isPdfArtwork(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d // -
  );
}

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");

interface CanvasAndContext {
  canvas: Canvas | null;
  context: SKRSContext2D | null;
}

/**
 * Scratch canvases pdf.js needs for images, masks and patterns. Its own Node
 * factory loads the canvas through `process.getBuiltinModule`, which Node 20
 * does not have, so every PDF with an image would fail to render.
 */
class NapiCanvasFactory {
  create(width: number, height: number): CanvasAndContext {
    if (!(width > 0) || !(height > 0)) throw new Error("Invalid canvas size");
    const canvas = createCanvas(width, height);
    return { canvas, context: canvas.getContext("2d") };
  }

  reset(canvasAndContext: CanvasAndContext, width: number, height: number): void {
    if (!canvasAndContext.canvas) throw new Error("Canvas is not specified");
    canvasAndContext.canvas.width = width;
    canvasAndContext.canvas.height = height;
  }

  destroy(canvasAndContext: CanvasAndContext): void {
    if (canvasAndContext.canvas) {
      canvasAndContext.canvas.width = 0;
      canvasAndContext.canvas.height = 0;
    }
    canvasAndContext.canvas = null;
    canvasAndContext.context = null;
  }
}

let pdfJsPromise: Promise<PdfJs> | null = null;

/**
 * Node build of pdf.js with its worker on the main thread (no worker files to
 * ship). pdf.js expects the browser's geometry and image globals; the native
 * canvas provides them.
 */
function loadPdfJs(): Promise<PdfJs> {
  pdfJsPromise ??= (async () => {
    const g = globalThis as Record<string, unknown>;
    g.DOMMatrix ??= DOMMatrix;
    g.ImageData ??= ImageData;
    g.Path2D ??= Path2D;
    // Loaded from node_modules at runtime (`webpackIgnore`): bundled by webpack
    // the worker module fails to initialise («Object.defineProperty called on
    // non-object»). next.config traces these files for the routes that render.
    const worker: unknown = await import(/* webpackIgnore: true */ "pdfjs-dist/legacy/build/pdf.worker.mjs");
    (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
    return (await import(/* webpackIgnore: true */ "pdfjs-dist/legacy/build/pdf.mjs")) as PdfJs;
  })();
  return pdfJsPromise;
}

/**
 * First page at `dpi`: its bleed box when the page carries a bleed
 * ({@link pdfBleedBox}), else its trim box. `bleed: false` (a line printed
 * without bleed): the trim box, the file's own bleed left out.
 */
export async function pdfArtworkToPng(buffer: Buffer, dpi: number, opts: { bleed?: boolean } = {}): Promise<Buffer> {
  return renderFirstPage(buffer, () => dpi / PT_PER_INCH, "pdfArtworkToPng", await printViewBox(buffer, opts.bleed !== false));
}

/**
 * First page's trim box (the finished size: bleed and marks left out), /Rotate
 * applied, at `dpi` — scaled down if a side would pass the renderer's limit.
 * Canvas gallery wraps mirror this picture (the roll layout, server side).
 */
export async function pdfTrimBoxToPng(buffer: Buffer, dpi: number): Promise<Buffer> {
  let viewBox: number[] | null = null;
  try {
    const box = (await PDFDocument.load(buffer, { ignoreEncryption: true, updateMetadata: false })).getPage(0).getTrimBox();
    viewBox = [box.x, box.y, box.x + box.width, box.y + box.height];
  } catch {
    viewBox = null;
  }
  return renderFirstPage(
    buffer,
    (w, h) => Math.min(dpi / PT_PER_INCH, (MAX_SIDE_PX - 2) / Math.max(w, h, 1)),
    "pdfTrimBoxToPng",
    viewBox,
  );
}

/**
 * The page area the sheet prints, as a pdf.js view box ([x1, y1, x2, y2], PDF
 * points): the bleed box (`withBleed` and the page has one), else the trim box;
 * null when pdf-lib cannot read the page (pdf.js then renders its own page box,
 * as viewers do).
 */
async function printViewBox(buffer: Buffer, withBleed: boolean): Promise<number[] | null> {
  try {
    const page = (await PDFDocument.load(buffer, { ignoreEncryption: true, updateMetadata: false })).getPage(0);
    const box = (withBleed ? pdfBleedBox(page) : null) ?? pdfTrimBox(page);
    return [box.x, box.y, box.x + box.width, box.y + box.height];
  } catch {
    return null;
  }
}

/**
 * First page scaled to fit `maxSidePx` (preview thumbnails): a page of any
 * physical size, a business card or a 3 m banner, comes out the same size.
 */
export async function pdfFirstPageToPng(buffer: Buffer, maxSidePx: number): Promise<Buffer> {
  return renderFirstPage(buffer, (w, h) => maxSidePx / Math.max(w, h, 1), "pdfFirstPageToPng");
}

/**
 * `scaleFor(widthPt, heightPt)` → render scale (1 = 72 dpi). `viewBox`: the
 * page area to render instead of pdf.js's own (the crop box).
 */
async function renderFirstPage(
  buffer: Buffer,
  scaleFor: (widthPt: number, heightPt: number) => number,
  label: string,
  viewBox: number[] | null = null,
): Promise<Buffer> {
  const pdfjs = await loadPdfJs();
  let doc: Awaited<ReturnType<PdfJs["getDocument"]>["promise"]> | null = null;
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(buffer),
      isEvalSupported: false,
      useSystemFonts: false,
      disableFontFace: true,
      CanvasFactory: NapiCanvasFactory,
    }).promise;
    const page = await doc.getPage(1);
    const cropped = page.getViewport({ scale: 1 });
    // pdf.js does not export PageViewport: the page's own viewport class, on the other box.
    const Viewport = cropped.constructor as new (params: { viewBox: number[]; userUnit: number; scale: number; rotation: number }) => typeof cropped;
    // The page's own box (pdf.js: the crop box) is rendered by pdf.js's own viewport, as before.
    const own = viewBox != null && page.view.length === 4 && viewBox.every((v, i) => Math.abs(v - page.view[i]!) < 1e-6);
    const base = viewBox && !own ? new Viewport({ viewBox, userUnit: cropped.userUnit, scale: 1, rotation: cropped.rotation }) : cropped;
    const viewport = base.clone({ scale: scaleFor(base.width, base.height) });
    const width = Math.round(viewport.width);
    const height = Math.round(viewport.height);
    if (width <= 0 || height <= 0 || width > MAX_SIDE_PX || height > MAX_SIDE_PX) {
      throw new Error("PDF page size out of range");
    }

    const canvas = createCanvas(width, height);
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    await page.render({
      canvas: canvas as unknown as HTMLCanvasElement,
      canvasContext: context as unknown as CanvasRenderingContext2D,
      viewport,
    }).promise;
    return canvas.toBuffer("image/png");
  } catch (error) {
    console.error(`${label}:`, error);
    throw new Error(SHEET_ARTWORK_PDF_UNREADABLE);
  } finally {
    await doc?.destroy();
  }
}
