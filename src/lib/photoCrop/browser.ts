"use client";

import { drawKeepsDpi, nativeCut, placeOnSheet, printedRect, readySize, startChoice, type CropChoice, type CropRect, type PhotoPx, type ReadySize } from "./geometry";
import { withJpegDensity } from "./jfif";
import { fileReader, hasMoreFrames, isTiff } from "./multiFrame";
import { fileEnd } from "./wholeFile";
import { defaultCropMode, paperOfType, readyFileName } from "./paper";

/**
 * Pictures in the browser: facts + small preview, the editor's preview and the
 * ready-to-print JPEG. One picture is decoded at a time and let go at once:
 * fifty phone photos must not run a phone out of memory.
 */

const PREVIEW_SIDE = 640;
const THUMB_SIDE = 120;
const EDITOR_SIDE = 2048;

let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

/** A picture the crop step works with (vector and non-image files go as they are). */
export function isPhotoFile(file: { name: string; type?: string }): boolean {
  if (/svg/i.test(file.type ?? "") || /\.svg$/i.test(file.name)) return false;
  return (file.type ?? "").startsWith("image/") || /\.(jpe?g|png|webp|heic|heif|tiff?|gif|bmp|avif)$/i.test(file.name);
}

async function withImage<T>(file: Blob, work: (img: HTMLImageElement) => T | Promise<T>): Promise<T> {
  const url: string = URL.createObjectURL(file);
  const img = new Image();
  try {
    // Not `decode()`: Chromium keeps its results for a while and refuses new ones after some twenty large photos.
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("not a picture"));
      img.src = url;
    });
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("empty picture");
    return await work(img);
  } finally {
    img.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

function sheet(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; free: () => void } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return {
    canvas,
    ctx,
    free: () => {
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

const isJpeg = (head: Uint8Array): boolean => head[0] === 0xff && head[1] === 0xd8;

/** Whether anything is there but transparency, looked at on `side` × `side`. */
function hasInk(src: HTMLImageElement | HTMLCanvasElement, side: number): boolean {
  const probe = sheet(side, side);
  probe.ctx.drawImage(src, 0, 0, side, side);
  const ink: boolean = probe.ctx.getImageData(0, 0, side, side).data.some((v, i) => i % 4 === 3 && v > 0);
  probe.free();
  return ink;
}

/**
 * A browser short of memory can draw nothing without an error. A blank result is a failure then, unless the
 * picture can be transparent (not a JPEG) and does show when drawn whole: the chosen part is just empty.
 */
async function drawSurely(img: HTMLImageElement, file: Blob, canvas: HTMLCanvasElement, draw: () => void): Promise<void> {
  draw();
  if (hasInk(canvas, 16)) return;
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (isJpeg(head) || !hasInk(img, 256)) throw new Error("the picture was not drawn");
  draw();
}

function whiteUnder(s: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }): void {
  s.ctx.globalCompositeOperation = "destination-over";
  s.ctx.fillStyle = "#ffffff";
  s.ctx.fillRect(0, 0, s.canvas.width, s.canvas.height);
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b && b.size > 0 && b.type === type ? resolve(b) : reject(new Error("no picture made"))), type, quality));
}

const toJpeg = (canvas: HTMLCanvasElement, quality: number): Promise<Blob> => toBlob(canvas, "image/jpeg", quality);

function smaller(src: HTMLImageElement | HTMLCanvasElement, w: number, h: number, side: number) {
  const k: number = Math.min(1, side / Math.max(w, h));
  const s = sheet(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
  s.ctx.drawImage(src, 0, 0, s.canvas.width, s.canvas.height);
  if (!hasInk(s.canvas, 16)) {
    s.free();
    throw new Error("the picture was not drawn");
  }
  whiteUnder(s);
  return s;
}

export interface PhotoFacts {
  /** Pixels as seen (EXIF rotation applied). */
  px: PhotoPx;
  /** JPEG data URL, longest side 640 px. */
  preview: string;
  /** JPEG data URL, longest side 120 px (lists, the cart). */
  thumb: string;
}

/**
 * Null when the browser cannot open the picture (HEIC outside Safari, TIFF), and for a file of several
 * pages: Safari opens it, but shows only the first one. Both go as they are, and the page says so.
 */
export function readPhoto(file: File): Promise<PhotoFacts | null> {
  return inTurn(async () => {
    try {
      if (await hasMoreFrames(fileReader(file))) return null;
      return await withImage(file, (img) => {
        const px: PhotoPx = { width: img.naturalWidth, height: img.naturalHeight };
        const big = smaller(img, px.width, px.height, PREVIEW_SIDE);
        const small = smaller(big.canvas, big.canvas.width, big.canvas.height, THUMB_SIDE);
        const facts: PhotoFacts = {
          px,
          preview: big.canvas.toDataURL("image/jpeg", 0.75),
          thumb: small.canvas.toDataURL("image/jpeg", 0.7),
        };
        big.free();
        small.free();
        return facts;
      });
    } catch {
      return null;
    }
  });
}

/** More pixels than this a phone may fail to open though the file is fine. */
const SURELY_OPENS_PX = 50_000_000;

/** Width × height a JPEG or PNG says it has. */
async function declaredPixels(file: File, head: Uint8Array): Promise<number> {
  if (isJpeg(head)) {
    const facts = (await import("./exact")).jpegFacts(new Uint8Array(await file.arrayBuffer()));
    return facts ? facts.px.width * facts.px.height : 0;
  }
  const v = new DataView(head.buffer, head.byteOffset, head.byteLength);
  return head[0] === 0x89 && head.byteLength >= 24 ? v.getUint32(16) * v.getUint32(20) : 0;
}

/**
 * Of a picture `readPhoto` gave nothing for: a JPEG, PNG or WebP every browser opens, and this one is
 * damaged. Not a HEIC or a TIFF under another name, and not a picture that is only too big for the phone.
 */
export function isBrokenPicture(file: File): Promise<boolean> {
  return inTurn(async () => {
    if (file.size === 0) return true;
    if (!/\.(jpe?g|png|webp)$/i.test(file.name)) return false;
    try {
      const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
      const box: string = String.fromCharCode(...head.subarray(4, 8));
      if (isTiff(head) || box === "ftyp" || (await hasMoreFrames(fileReader(file)).catch(() => false))) return false;
      if (await withImage(file, () => true).catch(() => false)) return false;
      return (await declaredPixels(file, head).catch(() => 0)) <= SURELY_OPENS_PX;
    } catch {
      // The browser did not give the bytes: not the picture's fault.
      return false;
    }
  });
}

/** Two rows of the largest blocks of a JPEG, and a little. */
const LAST_BLOCKS_PX = 40;

/**
 * Of a picture `readPhoto` opened: a part of it is missing (`cut`), or may be missing (`maybe`): the file
 * has no end, but the browser drew something everywhere. Null = nothing wrong.
 */
export function missingPart(file: File): Promise<"cut" | "maybe" | null> {
  return inTurn(async () => {
    try {
      const end = await fileEnd(fileReader(file), file.size);
      if (end === "whole") return null;
      if (end === "cut") return "cut";
      if (!isJpeg(new Uint8Array(await file.slice(0, 2).arrayBuffer()))) return "maybe";
      // A JPEG has no transparency: where the sheet stays empty, there was nothing to draw (Chrome leaves it so).
      // Without the end mark alone it does not draw the last blocks either: a thin strip proves nothing.
      return await withImage(file, (img) => {
        const s = sheet(8, 256);
        s.ctx.drawImage(img, 0, 0, 8, 256);
        const alpha = s.ctx.getImageData(0, 0, 1, 256).data.filter((_, i) => i % 4 === 3);
        s.free();
        return (alpha.filter((v) => v === 0).length / 256) * img.naturalHeight > LAST_BLOCKS_PX ? "cut" : "maybe";
      });
    } catch {
      return null;
    }
  });
}

/** A sharper preview for the large editor; the caller revokes the URL. */
export function editorPreview(file: File): Promise<string | null> {
  return inTurn(async () => {
    try {
      return await withImage(file, async (img) => {
        const s = smaller(img, img.naturalWidth, img.naturalHeight, EDITOR_SIDE);
        try {
          return URL.createObjectURL(await toJpeg(s.canvas, 0.85));
        } finally {
          s.free();
        }
      });
    } catch {
      return null;
    }
  });
}

export interface ReadyPhoto {
  file: File;
  px: PhotoPx;
  dpi: number;
  /** Small JPEG data URL of the ready picture; none when it looks like the picked one. */
  thumb?: string;
}

/** The file that is printed: exactly the paper's size, only what the customer chose. Throws when it cannot be made. */
export function makeReadyPhoto(file: File, paperType: string, choice: CropChoice): Promise<ReadyPhoto> {
  return inTurn(() => withImage(file, (img) => drawReady(img, file, paperType, choice)));
}

/** The same for the studio and dealers: the picture's own pixels, not at most 300 dpi; a PNG stays a PNG. */
export function makeNativePhoto(file: File, paperType: string, choice: CropChoice): Promise<ReadyPhoto> {
  return inTurn(() => withImage(file, (img) => drawNative(img, file, paperType, choice)));
}

/**
 * Studio and dealers: a picture that matches its paper. Its own bytes with another density, turned as it was;
 * drawn anew (`redraw`) only where no density fits. Null: it goes as it was picked.
 */
export function makeNativeExact(file: File, paperType: string, redraw: boolean): Promise<ReadyPhoto | null> {
  return inTurn(async () => {
    const paper = paperOfType(paperType);
    if (!paper) return null;
    const read = fileReader(file);
    const head = await read(0, 4);
    if (isTiff(head) || (await hasMoreFrames(read))) return null;
    const { exactJpeg, exactPng } = await import("./exact");
    if (isJpeg(head)) {
      const same = exactJpeg(new Uint8Array(await file.arrayBuffer()), paper);
      if (same) return { file: readyFile([same.bytes as BlobPart], file.name, paperType), px: same.px, dpi: same.dpi };
    }
    if (!redraw && head[0] !== 0x89) return null;
    return withImage(file, async (img) => {
      const px: PhotoPx = { width: img.naturalWidth, height: img.naturalHeight };
      const same = head[0] === 0x89 ? await exactPng(file, px, paper) : null;
      if (same) return { file: readyFile(same.parts, file.name, paperType, "png"), px, dpi: same.dpi };
      return redraw ? drawNative(img, file, paperType, startChoice(defaultCropMode(paperType)), 1) : null;
    });
  });
}

/**
 * The same for a picture that matches its paper, without a question: its own pixels where that is possible,
 * otherwise drawn anew, but never with less resolution than it has (up to 300 dpi) and never a TIFF or one
 * frame of several. Null: it goes as it was picked.
 */
export function makeExactPhoto(file: File, paperType: string): Promise<ReadyPhoto | null> {
  return inTurn(async () => {
    const paper = paperOfType(paperType);
    if (!paper) return null;
    const read = fileReader(file);
    const head = await read(0, 4);
    if (isTiff(head) || (await hasMoreFrames(read))) return null;
    const choice: CropChoice = startChoice(defaultCropMode(paperType));
    // On demand: the header readers bring the PDF library with them.
    const { exactJpeg, exactPng, jpegFacts } = await import("./exact");
    if (isJpeg(head)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const facts = jpegFacts(bytes);
      const drawable: boolean = !facts || drawKeepsDpi(facts.px, paper, choice);
      // A turned one is drawn upright where nothing is lost: not every program looks at the turn.
      const same = facts?.orientation === 1 || !drawable ? exactJpeg(bytes, paper) : null;
      if (same) return { file: readyFile([same.bytes as BlobPart], file.name, paperType), px: same.px, dpi: same.dpi };
      if (!drawable) return null;
    }
    return withImage(file, async (img) => {
      const px: PhotoPx = { width: img.naturalWidth, height: img.naturalHeight };
      if (drawKeepsDpi(px, paper, choice)) return drawReady(img, file, paperType, choice, 1);
      const same = head[0] === 0x89 ? await exactPng(file, px, paper) : null;
      return same && { file: readyFile(same.parts, file.name, paperType, "png"), px, dpi: same.dpi };
    });
  });
}

function readyFile(parts: BlobPart[], name: string, paperType: string, as: "jpg" | "png" = "jpg"): File {
  return new File(parts, readyFileName(name, paperType, as), { type: as === "png" ? "image/png" : "image/jpeg" });
}

async function drawReady(img: HTMLImageElement, file: File, paperType: string, choice: CropChoice, minDpi?: number): Promise<ReadyPhoto> {
  const paper = paperOfType(paperType);
  if (!paper) throw new Error("no paper size");
  const px: PhotoPx = { width: img.naturalWidth, height: img.naturalHeight };
  const r = printedRect(px, paper, choice);
  const from: CropRect = { x: r.x * px.width, y: r.y * px.height, width: r.width * px.width, height: r.height * px.height };
  return drawOn(img, file, paperType, choice, readySize(px, paper, choice, minDpi), from);
}

async function drawNative(img: HTMLImageElement, file: File, paperType: string, choice: CropChoice, minDpi?: number): Promise<ReadyPhoto> {
  const paper = paperOfType(paperType);
  if (!paper) throw new Error("no paper size");
  const png: boolean = (await fileReader(file)(0, 1))[0] === 0x89;
  const { size, from } = nativeCut({ width: img.naturalWidth, height: img.naturalHeight }, paper, choice, { wholeDpi: !png, minDpi });
  return drawOn(img, file, paperType, choice, size, from, png);
}

async function drawOn(img: HTMLImageElement, file: File, paperType: string, choice: CropChoice, size: ReadySize, from: CropRect, png = false): Promise<ReadyPhoto> {
  const to = placeOnSheet({ width: img.naturalWidth, height: img.naturalHeight }, size, choice.mode);
  const s = sheet(size.width, size.height);
  try {
    await drawSurely(img, file, s.canvas, () => s.ctx.drawImage(img, from.x, from.y, from.width, from.height, to.x, to.y, to.width, to.height));
    whiteUnder(s);
    const small = smaller(s.canvas, size.width, size.height, THUMB_SIDE);
    const thumb: string = small.canvas.toDataURL("image/jpeg", 0.7);
    small.free();
    const parts = png ? await densePng(s.canvas, size.dpi) : await denseJpeg(s.canvas, size.dpi);
    return { file: readyFile(parts, file.name, paperType, png ? "png" : "jpg"), px: { width: size.width, height: size.height }, dpi: Math.round(size.dpi), thumb };
  } finally {
    s.free();
  }
}

async function denseJpeg(canvas: HTMLCanvasElement, dpi: number): Promise<BlobPart[]> {
  const bytes = withJpegDensity(new Uint8Array(await (await toJpeg(canvas, 0.95)).arrayBuffer()), dpi);
  if (!bytes) throw new Error("no jpeg");
  return [bytes as BlobPart];
}

async function densePng(canvas: HTMLCanvasElement, dpi: number): Promise<BlobPart[]> {
  const { pngWithDensity } = await import("./exact");
  const parts = await pngWithDensity(await toBlob(canvas, "image/png"), dpi);
  if (!parts) throw new Error("no png");
  return parts;
}
