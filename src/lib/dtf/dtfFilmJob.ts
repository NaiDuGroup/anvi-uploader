/**
 * Workshop DTF film: artwork outlines → tight nesting → print PDF with a white
 * spot channel, plus a small preview image of the same layout. Server only (sharp).
 *
 * - Transparent margins of a PNG are cut off and its real outline is nested,
 *   so canvases may overlap as long as the ink keeps `layoutGapMm` apart.
 * - Artwork keeps its proportions inside the ordered size (`dtfPrintSize`).
 * - No cut lines: the film is cut by hand around each picture.
 * - White underbase: the same white in every spot colour of
 *   `DTF_WHITE_SPOT_NAMES` at 100 % under every pixel at least half opaque, shrunk by `whiteChokeMm`. Colour
 *   is drawn on top with overprint so it does not knock the white out.
 * - Transparent files are cleaned first (`cleanAlpha`): invisible haze is gone and
 *   the colour ends exactly where the white does (order #12387).
 * - Photos without transparency and vector PDFs are nested as rectangles with
 *   white under the whole rectangle.
 */

import sharp from "sharp";
import {
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  type PDFEmbeddedPage,
  type PDFImage,
  type PDFPage,
  type PDFRef,
  concatTransformationMatrix,
  degrees,
  drawObject,
  fill,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  setGraphicsState,
} from "pdf-lib";
import { ownBytes } from "@/lib/files/ownBytes";
import { cmToPt } from "@/lib/largeFormat/rollLayoutPdfCore";
import { splitRollLayoutParts } from "@/lib/largeFormat/rollLayoutParts";
import {
  NEST_CELL_CM,
  nestShapes,
  solidShape,
  type NestItem,
  type NestRotation,
  type NestShape,
} from "./dtfFilmNest";
import { dtfPrintSize, type SizeCm } from "./dtfPrintSize";
import {
  cleanAlphaInPlace,
  DEFAULT_PRINT_CLEAN_STRENGTH,
  hardenAlphaInPlace,
  type PrintCleanReport,
  type PrintCleanStrength,
} from "@/lib/printClean/cleanAlpha";

/**
 * White spot channels of the print file, as in the workshop's own Photoshop
 * files for RIIN: two identical channels named «1» and «2».
 */
export const DTF_WHITE_SPOT_NAMES: readonly string[] = ["1", "2"];

const SHARP_OPTS = { limitInputPixels: false, failOn: "none" as const };
const MAX_DPI = 300;
/** A cell counts as ink from ~1 % average coverage (catches thin lines). */
const INK_ALPHA_MIN = 3;
/** White goes under pixels at least this opaque (0–255). */
const WHITE_ALPHA_MIN = 128;
const PREVIEW_PX_PER_CM = 20;
const PREVIEW_MAX_HEIGHT_PX = 6000;

export interface DtfFilmTransferInput {
  tileId: string;
  fileId: string;
  widthCm: number;
  heightCm: number;
}

export interface DtfFilmFile {
  fileName: string;
  buffer: Buffer;
}

export type DtfFilmUnplacedReason = "too_wide" | "empty" | "unreadable";

interface CropPx {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** One artwork at one declared size: its outline and how to cut it out of the file. */
interface ArtShape {
  key: string;
  fileId: string;
  kind: "raster" | "pdf";
  shape: NestShape;
  /** Raster crop to the inked area; null = whole file. */
  crop: CropPx | null;
  /** Printed size of the cropped artwork (unrotated). */
  widthCm: number;
  heightCm: number;
  /** Cleanup of a transparent file; null = printed as is (opaque, faint, or the operator's «не чистить»). */
  clean: PrintCleanStrength | null;
  /** The file has a smoothed edge: with few dots it is enlarged before the cleanup, else it would print in steps. */
  smoothEdge: boolean;
}

export interface DtfFilmPlacement {
  tileId: string;
  shapeKey: string;
  xCm: number;
  yCm: number;
  /** Rotated size on the film. */
  widthCm: number;
  heightCm: number;
  rotation: NestRotation;
}

export interface DtfFilmJob {
  filmWidthCm: number;
  lengthCm: number;
  placements: DtfFilmPlacement[];
  unplaced: { tileId: string; reason: DtfFilmUnplacedReason }[];
  /** Vector PDFs among the placed artworks (nested and underlaid as rectangles). */
  vectorPdfCount: number;
  shapes: Map<string, ArtShape>;
  files: Map<string, DtfFilmFile>;
  whiteChokeMm: number;
  /** What the transparent files hide, by file id. */
  cleanReports: Map<string, PrintCleanReport>;
}

function isPdf(file: DtfFilmFile): boolean {
  return file.buffer.subarray(0, 5).toString("latin1") === "%PDF-" || /\.pdf$/i.test(file.fileName);
}

/** Read the raster upright (EXIF applied) as raw RGBA. */
async function readUprightRgba(buffer: Buffer): Promise<{ data: Buffer; width: number; height: number; hasAlpha: boolean }> {
  const meta = await sharp(buffer, SHARP_OPTS).metadata();
  const { data, info } = await sharp(buffer, SHARP_OPTS)
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, hasAlpha: meta.hasAlpha === true };
}

/** Longest side of the reduced alpha picture the inked area is measured on. */
const INK_BOX_MAX_PX = 3000;

interface UprightRgba {
  data: Buffer;
  width: number;
  height: number;
}

function sharpRgba({ data, width, height }: UprightRgba): sharp.Sharp {
  return sharp(data, { raw: { width, height, channels: 4 }, ...SHARP_OPTS });
}

/** Inked area of an upright transparent raster (source pixels); null = nothing to print. */
async function findInkBox(source: UprightRgba): Promise<CropPx | null> {
  const { width: srcW, height: srcH } = source;
  const scale = Math.min(1, INK_BOX_MAX_PX / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const { data, info } = await sharpRgba(source)
    .resize(w, h, { fit: "fill", kernel: "linear" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * ch + ch - 1] < INK_ALPHA_MIN) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  const left = Math.floor((x0 / w) * srcW);
  const top = Math.floor((y0 / h) * srcH);
  const right = Math.min(srcW, Math.ceil(((x1 + 1) / w) * srcW));
  const bottom = Math.min(srcH, Math.ceil(((y1 + 1) / h) * srcH));
  return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}

const toCells = (cm: number): number => Math.max(1, Math.round(cm / NEST_CELL_CM));

/** Inked area, printed size (`dtfPrintSize`, never stretched) and outline of a raster. */
async function analyzeRaster(
  key: string,
  fileId: string,
  buffer: Buffer,
  zone: SizeCm,
  strength: PrintCleanStrength,
  onReport: (report: PrintCleanReport) => void,
): Promise<ArtShape | "empty"> {
  const meta = await sharp(buffer, SHARP_OPTS).metadata();
  // Upright pixel size (EXIF orientations 5–8 swap the axes).
  const swap = (meta.orientation ?? 1) >= 5;
  const srcW = (swap ? meta.height : meta.width) ?? 1;
  const srcH = (swap ? meta.width : meta.height) ?? 1;
  const canvas = { width: srcW, height: srcH };
  const unitsPerCm = meta.density ? meta.density / 2.54 : null;

  if (meta.hasAlpha !== true) {
    const size = dtfPrintSize({ zone, canvas, ink: canvas, unitsPerCm });
    const shape = solidShape(toCells(size.widthCm), toCells(size.heightCm));
    return { key, fileId, kind: "raster", shape, crop: null, clean: null, smoothEdge: false, ...size };
  }

  // Cleaned before anything is measured: haze must not grow the outline or the ink box.
  const source = await readUprightRgba(buffer);
  const { report } = cleanAlphaInPlace(source.data, srcW, srcH, {
    strength,
    dpi: (Math.max(srcW, srcH) / Math.max(zone.widthCm, zone.heightCm)) * 2.54,
  });
  onReport(report);
  const crop = await findInkBox(source);
  if (!crop) return "empty";
  const size = dtfPrintSize({ zone, canvas, ink: crop, unitsPerCm });
  const w = toCells(size.widthCm);
  const h = toCells(size.heightCm);
  const { data, info } = await sharpRgba(source)
    .extract(crop)
    .resize(w, h, { fit: "fill", kernel: "linear" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  const cells = new Uint8Array(w * h);
  for (let i = 0; i < cells.length; i++) cells[i] = data[i * ch + ch - 1] >= INK_ALPHA_MIN ? 1 : 0;

  return {
    key,
    fileId,
    kind: "raster",
    shape: { widthCells: w, heightCells: h, cells },
    crop,
    clean: strength === "off" || report.faint ? null : strength,
    smoothEdge: report.semiTransparent,
    ...size,
  };
}

/** Visible part of a page: its CropBox (Acrobat shows nothing outside it), never beyond the sheet. */
function visibleBox(page: PDFPage): { left: number; bottom: number; right: number; top: number } {
  const m = page.getMediaBox();
  const c = page.getCropBox();
  const left = Math.max(m.x, c.x);
  const bottom = Math.max(m.y, c.y);
  const right = Math.min(m.x + m.width, c.x + c.width);
  const top = Math.min(m.y + m.height, c.y + c.height);
  if (right <= left || top <= bottom) return { left: m.x, bottom: m.y, right: m.x + m.width, top: m.y + m.height };
  return { left, bottom, right, top };
}

/** First page of a vector PDF, fitted into the zone in its own proportions. */
async function analyzePdf(key: string, fileId: string, buffer: Buffer, zone: SizeCm): Promise<ArtShape> {
  const box = visibleBox((await PDFDocument.load(buffer)).getPage(0));
  const page = { width: box.right - box.left, height: box.top - box.bottom };
  const size = dtfPrintSize({ zone, canvas: page, ink: page, unitsPerCm: cmToPt(1) });
  const shape = solidShape(toCells(size.widthCm), toCells(size.heightCm));
  return { key, fileId, kind: "pdf", shape, crop: null, clean: null, smoothEdge: false, ...size };
}

/** Load the artworks, find their outlines and nest every transfer on the film. */
export async function planDtfFilm(params: {
  transfers: readonly DtfFilmTransferInput[];
  filmWidthCm: number;
  layoutGapMm: number;
  whiteChokeMm: number;
  /** Cleanup strength the operator chose for a file; the others get the default. */
  cleanStrength?: Readonly<Record<string, PrintCleanStrength>>;
  loadFile: (fileId: string) => Promise<DtfFilmFile | null>;
}): Promise<DtfFilmJob> {
  const files = new Map<string, DtfFilmFile>();
  const shapes = new Map<string, ArtShape>();
  const unplaced: DtfFilmJob["unplaced"] = [];
  const items: NestItem[] = [];
  const cleanReports = new Map<string, PrintCleanReport>();
  const badKeys = new Map<string, DtfFilmUnplacedReason>();

  for (const t of params.transfers) {
    const key = `${t.fileId}@${t.widthCm}x${t.heightCm}`;
    if (!shapes.has(key) && !badKeys.has(key)) {
      let file = files.get(t.fileId) ?? null;
      if (!file) {
        file = await params.loadFile(t.fileId);
        if (file) files.set(t.fileId, file);
      }
      if (!file) {
        badKeys.set(key, "unreadable");
      } else {
        const zone: SizeCm = { widthCm: t.widthCm, heightCm: t.heightCm };
        try {
          const art = isPdf(file)
            ? await analyzePdf(key, t.fileId, file.buffer, zone)
            : await analyzeRaster(
                key,
                t.fileId,
                file.buffer,
                zone,
                params.cleanStrength?.[t.fileId] ?? DEFAULT_PRINT_CLEAN_STRENGTH,
                (report) => cleanReports.set(t.fileId, report),
              );
          if (art === "empty") badKeys.set(key, "empty");
          else shapes.set(key, art);
        } catch {
          badKeys.set(key, "unreadable");
        }
      }
    }

    const bad = badKeys.get(key);
    if (bad) {
      unplaced.push({ tileId: t.tileId, reason: bad });
      continue;
    }
    const art = shapes.get(key)!;
    items.push({
      id: t.tileId,
      shapeKey: key,
      shape: art.shape,
      // A rectangle looks the same at 180°; a vector page is only drawn upright or turned once.
      rotations: art.kind === "raster" && art.crop ? [0, 90, 180, 270] : [0, 90],
    });
  }

  const filmCells = Math.floor(params.filmWidthCm / NEST_CELL_CM + 1e-6);
  const gapCells = Math.round(params.layoutGapMm / 10 / NEST_CELL_CM);
  const nest = nestShapes(items, filmCells, gapCells);
  for (const id of nest.unplacedIds) unplaced.push({ tileId: id, reason: "too_wide" });

  const keyById = new Map(items.map((i) => [i.id, i.shapeKey]));
  const placements: DtfFilmPlacement[] = nest.placements.map((p) => {
    const art = shapes.get(keyById.get(p.id)!)!;
    const turned = p.rotation === 90 || p.rotation === 270;
    return {
      tileId: p.id,
      shapeKey: art.key,
      xCm: p.xCells * NEST_CELL_CM,
      yCm: p.yCells * NEST_CELL_CM,
      widthCm: turned ? art.heightCm : art.widthCm,
      heightCm: turned ? art.widthCm : art.heightCm,
      rotation: p.rotation,
    };
  });

  const placedKeys = new Set(placements.map((p) => p.shapeKey));
  const vectorPdfCount = [...placedKeys].filter((k) => shapes.get(k)?.kind === "pdf").length;
  const lengthCm = placements.reduce((m, p) => Math.max(m, p.yCm + p.heightCm), 0);

  return {
    filmWidthCm: params.filmWidthCm,
    lengthCm,
    placements,
    unplaced,
    vectorPdfCount,
    shapes,
    files,
    whiteChokeMm: params.whiteChokeMm,
    cleanReports,
  };
}

/**
 * A PDF page ends at 508 cm: a longer film becomes several jobs of at most 5 m,
 * cut only between transfers, nothing is re-nested.
 */
export function splitDtfFilmJob(job: DtfFilmJob, gapMm: number): DtfFilmJob[] {
  const rects = job.placements.map((p) => ({ ...p, label: "", rotated: false }));
  const parts = splitRollLayoutParts(rects, job.filmWidthCm, job.lengthCm, undefined, gapMm / 10);
  if (parts.length === 1) return [job];
  const byId = new Map(job.placements.map((p) => [p.tileId, p]));
  return parts.map((part) => ({
    ...job,
    lengthCm: part.heightCm,
    placements: part.placements.map((p) => ({ ...byId.get(p.tileId)!, yCm: p.yCm })),
  }));
}

/** The file was already looked at while planning: clean it without asking again. */
const TO_CLEAN: PrintCleanReport = { semiTransparent: true, haze: true, ghosts: true, soft: true, faint: false };

interface RenderedArt {
  /** RGBA, upright on the film. */
  rgba: Buffer;
  width: number;
  height: number;
  hasAlpha: boolean;
}

/**
 * Cut the artwork to its inked area, turn it, and cap it at `maxPxPerCm`.
 * `forPrint`: the cleanup runs on the dots that are printed, after the resize,
 * so nothing half-transparent comes back, thin lines survive a reduction and a
 * small file gets a smooth edge instead of steps.
 */
async function renderArt(
  art: ArtShape,
  file: DtfFilmFile,
  rotation: NestRotation,
  maxPxPerCm: number,
  forPrint: boolean,
): Promise<RenderedArt> {
  const upright = await readUprightRgba(file.buffer);
  if (art.clean && !forPrint) {
    const dpi = ((art.crop?.width ?? upright.width) / art.widthCm) * 2.54;
    cleanAlphaInPlace(upright.data, upright.width, upright.height, { strength: art.clean, dpi, report: TO_CLEAN });
  }
  let img = sharpRgba(upright);
  if (art.crop) img = img.extract(art.crop);
  const cropped = await img.raw().toBuffer({ resolveWithObject: true });

  const turned = rotation === 90 || rotation === 270;
  const outWcm = turned ? art.heightCm : art.widthCm;
  const outHcm = turned ? art.widthCm : art.heightCm;
  let pipeline = sharpRgba({ data: cropped.data, width: cropped.info.width, height: cropped.info.height });
  if (rotation !== 0) pipeline = pipeline.rotate(rotation);
  const { data, info } = await pipeline
    .resize(Math.max(1, Math.round(outWcm * maxPxPerCm)), Math.max(1, Math.round(outHcm * maxPxPerCm)), {
      fit: "fill",
      withoutEnlargement: !(forPrint && art.clean && art.smoothEdge),
    })
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (art.clean && forPrint) {
    cleanAlphaInPlace(data, info.width, info.height, { strength: art.clean, dpi: maxPxPerCm * 2.54, report: TO_CLEAN });
  }
  return { rgba: data, width: info.width, height: info.height, hasAlpha: upright.hasAlpha };
}

/** Square erosion of a 0/1 mask by `radius` px (separable min filter). */
export function erodeMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  if (radius <= 0) return mask;
  const tmp = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 1;
      for (let d = -radius; d <= radius && v; d++) {
        const xx = x + d;
        if (xx < 0 || xx >= width || !mask[y * width + xx]) v = 0;
      }
      tmp[y * width + x] = v;
    }
  }
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = 1;
      for (let d = -radius; d <= radius && v; d++) {
        const yy = y + d;
        if (yy < 0 || yy >= height || !tmp[yy * width + x]) v = 0;
      }
      out[y * width + x] = v;
    }
  }
  return out;
}

/**
 * Pure white under every fully transparent pixel (copy; semi-transparent pixels keep
 * their colour). The RIP (RIIN) ignores the PDF soft mask and prints the RGB hidden
 * under alpha 0 as colour ink — a client PNG with dark/black there came out as a dark
 * square around the logo. White = no ink, as in Photoshop-made PDFs.
 */
export function whitenFullyTransparent(rgba: Buffer): Buffer {
  const out = Buffer.from(rgba);
  for (let i = 0; i + 3 < out.length; i += 4) {
    if (out[i + 3] === 0) {
      out[i] = 255;
      out[i + 1] = 255;
      out[i + 2] = 255;
    }
  }
  return out;
}

/** 1-bit rows (MSB first), 1 = white ink. */
function packBits(mask: Uint8Array, width: number, height: number): Uint8Array {
  const rowBytes = Math.ceil(width / 8);
  const out = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (mask[y * width + x]) out[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return out;
}

function whiteMask(art: RenderedArt, chokePx: number): Uint8Array {
  const n = art.width * art.height;
  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = art.rgba[i * 4 + 3] >= WHITE_ALPHA_MIN ? 1 : 0;
  return erodeMask(mask, art.width, art.height, chokePx);
}

function pdfY(pageHeightPt: number, yCm: number, heightCm: number): number {
  return pageHeightPt - cmToPt(yCm + heightCm);
}

/** One Separation colour space per white channel; returns their resource names. */
function addWhiteColorSpaces(doc: PDFDocument, page: PDFPage, spotNames: readonly string[]): PDFName[] {
  const ctx = doc.context;
  // Red on screen, like the Photoshop files: viewers without spot support still show the white.
  const tint = ctx.register(ctx.obj({ FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: [0, 1, 1, 0], N: 1 }));
  const spaces = ctx.obj({});
  const names = spotNames.map((spotName, i) => {
    const name = PDFName.of(`CsWhite${i + 1}`);
    spaces.set(
      name,
      ctx.register(ctx.obj([PDFName.of("Separation"), PDFName.of(spotName), PDFName.of("DeviceCMYK"), tint])),
    );
    return name;
  });
  page.node.normalize();
  page.node.Resources()!.set(PDFName.of("ColorSpace"), spaces);
  return names;
}

/** Print PDF: film-wide page, white spot channels under every artwork, colour overprinted. */
export async function buildDtfFilmPdf(job: DtfFilmJob, spotNames: readonly string[] = DTF_WHITE_SPOT_NAMES): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const pageW = cmToPt(job.filmWidthCm);
  const pageH = cmToPt(Math.max(job.lengthCm, 0.1));
  const page = doc.addPage([pageW, pageH]);
  const ctx = doc.context;
  const whiteSpaces = addWhiteColorSpaces(doc, page, spotNames);
  const overprint = page.node.newExtGState(
    "GsOverprint",
    ctx.obj({ Type: "ExtGState", OP: true, op: true, OPM: 1 }),
  );

  const maxPxPerCm = MAX_DPI / 2.54;
  const rasterCache = new Map<string, { image: PDFImage; stencil: PDFName }>();
  const pdfPages = new Map<string, PDFEmbeddedPage>();

  /** Paint the same shape at 100 % into every white channel. */
  const paintWhite = (shape: PDFOperator[]): void => {
    for (const space of whiteSpaces) {
      page.pushOperators(
        pushGraphicsState(),
        // Overprint: the next channel must not knock out the previous one.
        setGraphicsState(overprint),
        PDFOperator.of(PDFOperatorNames.NonStrokingColorspace, [space]),
        PDFOperator.of(PDFOperatorNames.NonStrokingColorN, [PDFNumber.of(1)]),
        ...shape,
        popGraphicsState(),
      );
    }
  };

  // Pass 1 — white under everything (first, so colour can overprint it).
  for (const p of job.placements) {
    const art = job.shapes.get(p.shapeKey)!;
    const file = job.files.get(art.fileId)!;
    const x = cmToPt(p.xCm);
    const y = pdfY(pageH, p.yCm, p.heightCm);
    const w = cmToPt(p.widthCm);
    const h = cmToPt(p.heightCm);

    if (art.kind === "pdf") {
      if (!pdfPages.has(art.key)) {
        const source = (await PDFDocument.load(file.buffer)).getPage(0);
        const embedded = await doc.embedPage(source, visibleBox(source));
        pdfPages.set(art.key, embedded);
      }
      const choke = cmToPt(job.whiteChokeMm / 10);
      paintWhite([
        rectangle(x + choke, y + choke, Math.max(0, w - 2 * choke), Math.max(0, h - 2 * choke)),
        fill(),
      ]);
      continue;
    }

    const cacheKey = `${art.key}#${p.rotation}`;
    let cached = rasterCache.get(cacheKey);
    if (!cached) {
      const r = await renderArt(art, file, p.rotation, maxPxPerCm, true);
      const pxPerCm = r.width / p.widthCm;
      const chokePx = Math.round((job.whiteChokeMm / 10) * pxPerCm);
      const mask = whiteMask(r, chokePx);
      const stencilRef: PDFRef = ctx.register(
        ctx.flateStream(packBits(mask, r.width, r.height), {
          Type: "XObject",
          Subtype: "Image",
          Width: r.width,
          Height: r.height,
          ImageMask: true,
          BitsPerComponent: 1,
          Decode: [1, 0],
        }),
      );
      const stencil = page.node.newXObject("WhiteMask", stencilRef);
      const raw = { width: r.width, height: r.height, channels: 4 as const };
      const image = r.hasAlpha
        ? await doc.embedPng(await sharp(whitenFullyTransparent(r.rgba), { raw }).png().toBuffer())
        : await doc.embedJpg(ownBytes(await sharp(r.rgba, { raw }).removeAlpha().jpeg({ quality: 92 }).toBuffer()));
      cached = { image, stencil };
      rasterCache.set(cacheKey, cached);
    }
    paintWhite([concatTransformationMatrix(w, 0, 0, h, x, y), drawObject(cached.stencil)]);
  }

  // Pass 2 — colour, overprinting the white.
  page.pushOperators(pushGraphicsState(), setGraphicsState(overprint));
  for (const p of job.placements) {
    const art = job.shapes.get(p.shapeKey)!;
    const x = cmToPt(p.xCm);
    const y = pdfY(pageH, p.yCm, p.heightCm);
    const w = cmToPt(p.widthCm);
    const h = cmToPt(p.heightCm);
    if (art.kind === "pdf") {
      const embedded = pdfPages.get(art.key)!;
      if (p.rotation === 90) {
        page.drawPage(embedded, { x: x + w, y, width: h, height: w, rotate: degrees(90) });
      } else {
        page.drawPage(embedded, { x, y, width: w, height: h });
      }
      continue;
    }
    const cached = rasterCache.get(`${art.key}#${p.rotation}`)!;
    page.drawImage(cached.image, { x, y, width: w, height: h });
  }
  page.pushOperators(popGraphicsState());

  return doc.save({ useObjectStreams: false });
}

/** Preview of the film (artwork as it will be printed, grey = bare film). */
export async function buildDtfFilmPreview(job: DtfFilmJob): Promise<Buffer> {
  const pxPerCm = Math.min(PREVIEW_PX_PER_CM, PREVIEW_MAX_HEIGHT_PX / Math.max(job.lengthCm, 1));
  const width = Math.max(1, Math.round(job.filmWidthCm * pxPerCm));
  const height = Math.max(1, Math.round(Math.max(job.lengthCm, 1) * pxPerCm));
  const cache = new Map<string, Buffer>();
  const layers: sharp.OverlayOptions[] = [];

  for (const p of job.placements) {
    const art = job.shapes.get(p.shapeKey)!;
    const left = Math.min(width - 1, Math.round(p.xCm * pxPerCm));
    const top = Math.min(height - 1, Math.round(p.yCm * pxPerCm));
    const w = Math.max(1, Math.min(width - left, Math.round(p.widthCm * pxPerCm)));
    const h = Math.max(1, Math.min(height - top, Math.round(p.heightCm * pxPerCm)));
    const cacheKey = `${art.key}#${p.rotation}#${w}x${h}`;
    let input = cache.get(cacheKey);
    if (!input) {
      if (art.kind === "pdf") {
        input = await sharp({ create: { width: w, height: h, channels: 4, background: { r: 245, g: 208, b: 254, alpha: 1 } } })
          .png()
          .toBuffer();
      } else {
        const r = await renderArt(art, job.files.get(art.fileId)!, p.rotation, pxPerCm, false);
        input = await sharp(r.rgba, { raw: { width: r.width, height: r.height, channels: 4 } })
          .resize(w, h, { fit: "fill" })
          .png()
          .toBuffer();
      }
      cache.set(cacheKey, input);
    }
    layers.push({ input, left, top });
  }

  return sharp({ create: { width, height, channels: 4, background: { r: 229, g: 231, b: 235, alpha: 1 } } })
    .composite(layers)
    .webp({ quality: 82 })
    .toBuffer();
}

/** Raster film files stay within this many pixels (a long film drops its dpi a little). */
const FILM_PNG_MAX_PIXELS = 80_000_000;

/**
 * Print PNG for machines that read raster files (UV-DTF on the UV printer):
 * the film on a transparent background at `dpi` (pHYs set), every artwork
 * placed as nested; the printer lays its own white under the opaque pixels.
 * Vector PDFs cannot be placed — the caller refuses them first.
 */
export async function buildFilmPng(job: DtfFilmJob, dpi: number = MAX_DPI): Promise<Buffer> {
  const lengthCm: number = Math.max(job.lengthCm, 0.1);
  let pxPerCm: number = dpi / 2.54;
  const pixels: number = job.filmWidthCm * lengthCm * pxPerCm * pxPerCm;
  if (pixels > FILM_PNG_MAX_PIXELS) pxPerCm *= Math.sqrt(FILM_PNG_MAX_PIXELS / pixels);
  const width = Math.max(1, Math.round(job.filmWidthCm * pxPerCm));
  const height = Math.max(1, Math.round(lengthCm * pxPerCm));
  const cache = new Map<string, Buffer>();
  const layers: sharp.OverlayOptions[] = [];

  for (const p of job.placements) {
    const art = job.shapes.get(p.shapeKey)!;
    if (art.kind === "pdf") throw new Error("film_png_vector_artwork");
    const left = Math.min(width - 1, Math.round(p.xCm * pxPerCm));
    const top = Math.min(height - 1, Math.round(p.yCm * pxPerCm));
    const w = Math.max(1, Math.min(width - left, Math.round(p.widthCm * pxPerCm)));
    const h = Math.max(1, Math.min(height - top, Math.round(p.heightCm * pxPerCm)));
    const cacheKey = `${art.key}#${p.rotation}#${w}x${h}`;
    let input = cache.get(cacheKey);
    if (!input) {
      const r = await renderArt(art, job.files.get(art.fileId)!, p.rotation, pxPerCm, true);
      const fitted = await sharpRgba({ data: r.rgba, width: r.width, height: r.height })
        .resize(w, h, { fit: "fill" })
        .raw()
        .toBuffer();
      // The UV printer lays white under every half-transparent dot: none may come back here.
      if (art.clean) hardenAlphaInPlace(fitted, WHITE_ALPHA_MIN);
      input = await sharpRgba({ data: fitted, width: w, height: h }).png().toBuffer();
      cache.set(cacheKey, input);
    }
    layers.push({ input, left, top });
  }

  return sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(layers)
    .withMetadata({ density: Math.round(pxPerCm * 2.54) })
    .png({ compressionLevel: 6 })
    .toBuffer();
}
