"use client";

import { printedSurface, samplesNotPrinted } from "./walkInPrint";
import { exportCanvasAsBlob } from "@/lib/mug/exportLayout";
import type { StudioDoc } from "./document";
import { prepareStudioFonts } from "./fonts";
import { drawPrintArea, type StudioRenderAssets } from "./render";
import type { StudioSurfaceSpec } from "./surfaces";

/**
 * Studio outputs in the browser: the 300 dpi print PNG (same pixel size, dpi
 * and pHYs chunk as the old editors), small preview canvases for the 3D
 * texture and thumbnails. Fonts are awaited before the print file is drawn.
 */

export { prepareStudioFonts };

/** Draw a surface into `canvas` at `pxW × pxH` covering the print area exactly. */
function paint(canvas: HTMLCanvasElement, doc: StudioDoc, spec: StudioSurfaceSpec, assets: StudioRenderAssets, pxW: number, pxH: number, placeholders: boolean, asPrinted: boolean): void {
  if (canvas.width !== pxW) canvas.width = pxW;
  if (canvas.height !== pxH) canvas.height = pxH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const surface = doc.surfaces.find((s) => s.id === spec.id) ?? doc.surfaces[0]!;
  // A walk-in page shows what it prints: no untouched samples, in no picture and not in the file.
  drawPrintArea(ctx, samplesNotPrinted(spec, doc.templateId) ? printedSurface(surface) : surface, spec, assets, pxW, pxH, { placeholders, asPrinted });
}

/**
 * A design as sublimation lays it on a coloured body: white stays the body's
 * colour, the other colours lie over it (`mugInk.ts`). Clear parts stay clear.
 */
export function overBody(design: HTMLCanvasElement, bodyHex: string): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = design.width;
  out.height = design.height;
  const ctx = out.getContext("2d");
  if (!ctx) return design;
  ctx.drawImage(design, 0, 0);
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = bodyHex;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(design, 0, 0);
  return out;
}

/**
 * Small canvas of a surface (live 3D texture, cross-sell), long side
 * `maxSidePx`. Pass the same canvas again to redraw in place (the 3D
 * `CanvasTexture` keeps pointing at it).
 */
export function renderPreviewCanvas(
  doc: StudioDoc,
  spec: StudioSurfaceSpec,
  assets: StudioRenderAssets,
  maxSidePx = 1024,
  into?: HTMLCanvasElement | null,
  /** Exactly what is printed (business cards: without untouched sample texts), not the template look. */
  asPrinted = false,
  /** Mark the empty photo / logo spots (template pictures of the thermos: a logo template is nothing but its spot). */
  placeholders = false,
): HTMLCanvasElement {
  const canvas: HTMLCanvasElement = into ?? document.createElement("canvas");
  const k: number = maxSidePx / Math.max(spec.widthMm, spec.heightMm);
  paint(canvas, doc, spec, assets, Math.max(1, Math.round(spec.widthMm * k)), Math.max(1, Math.round(spec.heightMm * k)), placeholders, asPrinted);
  if (spec.whitePatch) {
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
  }
  if (spec.whiteAs) {
    const seen: HTMLCanvasElement = overBody(canvas, spec.whiteAs);
    const ctx = canvas.getContext("2d");
    if (ctx && seen !== canvas) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(seen, 0, 0);
    }
  }
  return canvas;
}

/** Full-resolution canvas of the print file (pxW × pxH of the spec). */
export async function renderSurfaceCanvas(doc: StudioDoc, spec: StudioSurfaceSpec, assets: StudioRenderAssets): Promise<HTMLCanvasElement> {
  await prepareStudioFonts(doc);
  const canvas = document.createElement("canvas");
  paint(canvas, doc, spec, assets, spec.pxW, spec.pxH, false, true);
  return canvas;
}

/** A canvas turned 90° counter-clockwise (its top to the left): an upright thermos design as the print file. */
export function turnedCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = source.height;
  out.height = source.width;
  const ctx = out.getContext("2d");
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.translate(0, out.height);
    ctx.rotate(-Math.PI / 2);
    ctx.drawImage(source, 0, 0);
  }
  return out;
}

/** The print PNG: print area at the catalog dpi, dpi written into the file. `canvas` is the design as drawn (upright). */
export async function exportStudioPng(doc: StudioDoc, spec: StudioSurfaceSpec, assets: StudioRenderAssets): Promise<{ blob: Blob; canvas: HTMLCanvasElement }> {
  const canvas = await renderSurfaceCanvas(doc, spec, assets);
  if (!spec.turned) return { blob: await exportCanvasAsBlob(canvas, spec.dpi), canvas };
  const file = turnedCanvas(canvas);
  const blob: Blob = await exportCanvasAsBlob(file, spec.dpi);
  file.width = 0;
  file.height = 0;
  return { blob, canvas };
}

/**
 * Cart line image (the design on the product / the trimmed front of a card or
 * flyer): 240 px is 2× the cart's largest cell (120 px). Kept in
 * `localStorage` with up to 30 lines, so small.
 */
export const CART_THUMB_PX = 240;
/** Per-side thumbnails of a card / flyer line (the «added to cart» screen; upload-page fallback). */
export const CART_SIDE_THUMB_PX = 200;
/** JPEG qualities tried for cart thumbnails, best first (≈ 6–12 KB at 240 px). */
export const CART_THUMB_QUALITIES: readonly number[] = [0.72, 0.6, 0.5];

/** Small JPEG data URL (≤ ~75 KB) of a canvas, white behind transparent areas (cart thumbnail). */
export function studioThumbnail(
  source: HTMLCanvasElement,
  maxSide = 320,
  background = "#ffffff",
  qualities: readonly number[] = [0.82, 0.65, 0.5],
): string | null {
  try {
    const scale: number = Math.min(1, maxSide / Math.max(source.width, source.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(source.width * scale));
    c.height = Math.max(1, Math.round(source.height * scale));
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(source, 0, 0, c.width, c.height);
    for (const q of qualities) {
      const url: string = c.toDataURL("image/jpeg", q);
      if (url.length <= 75_000) return url;
    }
    return null;
  } catch {
    return null;
  }
}
