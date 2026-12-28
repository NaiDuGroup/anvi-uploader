"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { sampleDrawing, type StudioLayer, isFlatFileKind, type StudioDoc, type StudioKind } from "@/lib/studio/document";
import { overBody, renderPreviewCanvas } from "@/lib/studio/exportClient";
import { studioMugLook, mugLookKey, type StudioMugLook } from "@/lib/studio/mugLook";
import { bestMugViewCenter, drawMugMockup, drawPenMockup } from "@/lib/studio/productMockup";
import { THERMOS_PICTURE_ASPECT, drawThermosMockup } from "@/lib/studio/thermosMockup";
import { thermosContentRange, thermosLayoutOf } from "@/lib/thermos/thermosPrint";
import { thermosLook, type ThermosLook } from "@/lib/thermos/thermosShape";
import { PILLOW_BACK_ID } from "@/lib/studio/pillow";
import { drawPillowMockup, loadPillowBlank, type PillowSide } from "@/lib/studio/pillowMockup";
import { drawPuzzleMockup, flatMockupSpec } from "@/lib/studio/puzzleMockup";
import { isPillowFabric, type PillowFabric } from "@/lib/pillow/pillowFabric";
import type { StudioRenderAssets } from "@/lib/studio/render";
import type { StudioPenShape } from "@/lib/studio/penZone";
import { specsForDoc, type StudioSurfaceSpec } from "@/lib/studio/surfaces";
import { layerQrMatrix } from "@/lib/studio/qr";
import type { StudioEditorApi } from "./StudioApp";
import { mugShotsState, takeMugShot } from "./mugShots";

/**
 * The design drawn on the product in 2D (mug front with handle, pen barrel,
 * notebook cover), for template thumbnails and the «Personalizează» preview.
 * Thumbnails: drawn once visible, one at a time (render queue), cached as
 * small JPEG data URLs by a key, at most 2× the CSS size.
 */

/** Width / height of the picture per product. */
export const PICTURE_ASPECT: Record<StudioKind, number> = {
  mug: 1.2,
  pen: 2.6,
  notebook: 0.8,
  card: 1.6,
  // Flyers: portrait sheets (A5 ≈ 0.7).
  flyer: 0.75,
  // Apparel: a print zone (A4 ≈ 0.7); the garment mockup has its own picture (ApparelMockup).
  apparel: 0.8,
  thermos: THERMOS_PICTURE_ASPECT,
  pillow: 1,
  // Puzzle: lying (41 × 30) fills it, an upright one stands in the middle.
  puzzle: 1.25,
  mousepad: 1.25,
};

/** Mug thumbnails: the mug and, below it, the whole wrap laid flat. */
const MUG_THUMB_ASPECT = 0.92;

/** Width / height of a template thumbnail (`TemplateThumb`). */
export const thumbAspect = (kind: StudioKind): number => (kind === "mug" ? MUG_THUMB_ASPECT : PICTURE_ASPECT[kind]);

const pillowSideOf = (spec: Pick<StudioSurfaceSpec, "id">): PillowSide => (spec.id === PILLOW_BACK_ID ? "back" : "front");

/**
 * A business card as it comes off the cutter: the file cropped to the cut
 * line (`bleedMm` off every side), on the background with a soft shadow.
 */
function drawTrimmedCard(ctx: CanvasRenderingContext2D, w: number, h: number, design: HTMLCanvasElement, spec: StudioSurfaceSpec, background: string | null, fill = 0.86): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = background ?? "#ffffff";
  ctx.fillRect(0, 0, w, h);
  const kx: number = design.width / spec.widthMm;
  const ky: number = design.height / spec.heightMm;
  const sx: number = spec.bleedMm * kx;
  const sy: number = spec.bleedMm * ky;
  const sw: number = design.width - sx * 2;
  const sh: number = design.height - sy * 2;
  const k: number = Math.min((w * fill) / sw, (h * fill) / sh);
  const dw: number = sw * k;
  const dh: number = sh * k;
  const x: number = (w - dw) / 2;
  const y: number = (h - dh) / 2;
  ctx.shadowColor = "rgba(20,33,61,0.25)";
  ctx.shadowBlur = Math.round(w * 0.03);
  ctx.shadowOffsetY = Math.round(w * 0.01);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x, y, dw, dh);
  ctx.shadowColor = "transparent";
  ctx.drawImage(design, sx, sy, sw, sh, x, y, dw, dh);
}
export const PICTURE_BG = "#f3f1ee";

export interface StudioProductLook {
  kind: StudioKind;
  mug: StudioMugLook | null;
  thermos?: ThermosLook;
  /** Cushion: what its cover is made of. */
  fabric?: PillowFabric;
  /** Mugs: radius of the printed wall (mm), for turning the picture. */
  wrapRadiusMm?: number;
  /** Pen body / notebook cover colour. */
  color: string;
  /** Pen products: a pen, a pencil (PARTAS) or a set printed on its case (KIOTO). */
  penShape?: StudioPenShape;
  /** Notebook template gallery: the design on a light sheet of paper, not on the cover colour. */
  sheet?: boolean;
  /** A template gallery thumbnail (`galleryLook`): the empty photo / logo spots are marked. */
  gallery?: boolean;
  key: string;
}

/**
 * Template galleries (owner 2026-12-16): calm light thumbnails like the old
 * print.anvi.md layout picker — never repainted in the product colour (a wall
 * of red or black cards). A notebook: the design on a white sheet; a mug, a
 * pen, a thermos: the same product in white. Inks are picked for the light
 * surface (dark text), empty photo / logo spots grey with «+», and a template's
 * own printed background stays. The real colour comes back on «Оформление» /
 * «Проверка» / 3D, in the cart and in the print files.
 */
export const GALLERY_SURFACE = "#ffffff";
/** @deprecated same as `GALLERY_SURFACE` (the notebook's sheet). */
export const NOTEBOOK_SHEET = GALLERY_SURFACE;

/** Products whose template thumbnails used to stand on the product colour. */
const PRODUCT_COLOURED: ReadonlySet<StudioKind> = new Set<StudioKind>(["notebook", "mug", "pen", "thermos"]);

/** A mug in white (body, inside, rim, handle), glossy, the same shape. */
function whiteMug(m: StudioMugLook): StudioMugLook {
  return { ...m, bodyHex: GALLERY_SURFACE, handleHex: GALLERY_SURFACE, innerHex: GALLERY_SURFACE, rimHex: GALLERY_SURFACE, finish: "glossy", gradientHex: null, magic: false, coldBodyHex: null };
}

/**
 * How the mug of a template thumbnail looks: `"model"` — the chosen model's
 * own colours (body, inside, rim, handle, finish), and the inks a click on the
 * template takes for that body, so a gold mug's darker photos are seen at once
 * (owner 2026-12-21); `"white"` — always a white mug (the rule before, still
 * the one of the other products). One switch for all mug galleries.
 */
export type MugGalleryLook = "white" | "model";
export const MUG_GALLERY_LOOK: MugGalleryLook = "model";

/** The look a gallery thumbnail is drawn with: a white sheet / the product in white; pillows, puzzles, cards as they are. */
export function galleryLook(look: StudioProductLook, mugs: MugGalleryLook = MUG_GALLERY_LOOK): StudioProductLook {
  // The wrap below the mug lies on the body's colour (a magic mug: the white of the hot one).
  if (look.kind === "mug" && look.mug && mugs === "model") return { ...look, color: look.mug.bodyHex, gallery: true, key: `mug:gallery:model:${mugLookKey(look.mug)}` };
  if (look.kind === "notebook") return { ...look, color: GALLERY_SURFACE, sheet: true, gallery: true, key: "notebook:sheet" };
  if (look.kind === "mug" && look.mug) {
    const mug: StudioMugLook = whiteMug(look.mug);
    return { ...look, mug, color: GALLERY_SURFACE, gallery: true, key: `mug:gallery:${mugLookKey(mug)}` };
  }
  if (look.kind === "thermos") return { ...look, thermos: { bodyHex: GALLERY_SURFACE, metallic: false }, color: GALLERY_SURFACE, gallery: true, key: "thermos:gallery" };
  if (look.kind === "pen") return { ...look, color: GALLERY_SURFACE, gallery: true, key: `pen:${look.penShape ?? "pen"}:gallery` };
  return look;
}

/** The body colour a gallery thumbnail's automatic inks are picked for (the light surface: dark text). */
export function galleryInkColor(kind: StudioKind, productColor: string | null, mugs: MugGalleryLook = MUG_GALLERY_LOOK): string | null {
  if (kind === "mug" && mugs === "model") return productColor;
  return PRODUCT_COLOURED.has(kind) ? GALLERY_SURFACE : productColor;
}

/** What an empty QR shows in a gallery thumbnail: a real-looking sample code, not an empty dashed spot. */
export const GALLERY_SAMPLE_QR_URL = "https://anvi.md";

/** The template's own drawing in its empty photo spots (a cat on the magazine cover): gallery thumbnails only, and only while the customer has no photo. */
export function withGallerySampleArt(doc: StudioDoc): StudioDoc {
  const empty = (l: StudioLayer): boolean => l.kind === "image" && l.src == null && !!l.sampleArt;
  if (!doc.surfaces.some((s) => s.layers.some(empty))) return doc;
  return {
    ...doc,
    surfaces: doc.surfaces.map((s) => ({
      ...s,
      layers: s.layers.map((l): StudioLayer => (l.kind === "image" && l.src == null && l.sampleArt ? sampleDrawing(l, l.sampleArt) : l)),
    })),
  };
}

/** A gallery thumbnail's document: empty QR codes drawn as a sample (only photo / logo spots stay grey «+»). */
export function withGallerySampleQr(doc: StudioDoc): StudioDoc {
  let changed = false;
  const surfaces = doc.surfaces.map((s) => {
    if (!s.layers.some((l) => l.kind === "qr" && !layerQrMatrix(l))) return s;
    changed = true;
    return { ...s, layers: s.layers.map((l) => (l.kind === "qr" && !layerQrMatrix(l) ? { ...l, qr: { type: "url" as const, data: { url: GALLERY_SAMPLE_QR_URL } } } : l)) };
  });
  return changed ? { ...doc, surfaces } : doc;
}

/** The print areas a gallery thumbnail is made for: on the white surface white prints as white (no gold-mug `whiteAs`). */
export function gallerySpecs(kind: StudioKind, specs: readonly StudioSurfaceSpec[], mugs: MugGalleryLook = MUG_GALLERY_LOOK): readonly StudioSurfaceSpec[] {
  if (kind === "mug" && mugs === "model") return specs;
  return PRODUCT_COLOURED.has(kind) && specs.some((s) => s.whiteAs) ? specs.map((s) => ({ ...s, whiteAs: undefined })) : specs;
}

/** The product look of the editor's current variant (mug parts / finish, pen or cover colour). */
export function useStudioProductLook(api: Pick<StudioEditorApi, "kind" | "item" | "variant" | "productColor"> & { product?: Pick<StudioEditorApi["product"], "studioPenShape"> }): StudioProductLook {
  const { kind, item, variant, productColor } = api;
  const penShape: StudioPenShape = api.product?.studioPenShape ?? "pen";
  return useMemo(() => {
    const color: string = productColor ?? "#ffffff";
    if (kind === "pen") return { kind, mug: null, color, penShape, key: `pen:${penShape}:${color}` };
    if (kind === "thermos") {
      const thermos: ThermosLook = thermosLook(item, productColor);
      return { kind, mug: null, thermos, color, key: `thermos:${thermos.bodyHex}:${thermos.metallic}` };
    }
    if (kind === "pillow") {
      const fabric: PillowFabric = isPillowFabric(item?.fabric) ? item.fabric : "satin";
      return { kind, mug: null, fabric, color, key: `pillow:${fabric}` };
    }
    if (kind !== "mug") return { kind, mug: null, color, key: `${kind}:${color}` };
    const mug: StudioMugLook = studioMugLook(item, {
      variantHex: variant?.hex ?? null,
    });
    return { kind, mug, wrapRadiusMm: ((mug.shape.topDiameterCm + mug.shape.bottomDiameterCm) / 4) * 10, color, key: `mug:${mugLookKey(mug)}` };
  }, [kind, item, variant?.hex, productColor, penShape]);
}

/** Where round the mug a still picture of the design looks (cart, order, «Continui designul început?»); undefined: a product with one face. */
export function pictureCenterMm(doc: Pick<StudioDoc, "surfaces">, spec: Pick<StudioSurfaceSpec, "widthMm">, look: Pick<StudioProductLook, "kind" | "wrapRadiusMm">): number | undefined {
  return look.kind === "mug" ? bestMugViewCenter(doc.surfaces[0]?.layers ?? [], spec.widthMm, look.wrapRadiusMm ?? 0) : undefined;
}

/** A renderAssets object that stays the same between renders (the editor makes a new one each time). */
export function useStableAssets(assets: StudioRenderAssets): StudioRenderAssets {
  const ref = useRef(assets);
  useEffect(() => {
    ref.current = assets;
  });
  return useMemo(
    () => ({
      image: (l) => ref.current.image(l),
      font: (f) => ref.current.font(f),
    }),
    [],
  );
}

/** All photos of the document are decoded (else the picture would miss them: do not cache it). */
export function photosReady(doc: StudioDoc, assets: StudioRenderAssets): boolean {
  return doc.surfaces.every((s) => s.layers.every((l) => l.kind !== "image" || l.hidden || !l.src || assets.image(l) != null));
}

/** Draw the design on the product into `canvas` (`w × h` device pixels). */
export function drawProductPicture(
  canvas: HTMLCanvasElement,
  w: number,
  h: number,
  doc: StudioDoc,
  productSpec: StudioSurfaceSpec,
  assets: StudioRenderAssets,
  look: StudioProductLook,
  scratch?: HTMLCanvasElement,
  background: string | null = PICTURE_BG,
  /** Mug: wrap point (mm) facing the viewer. */
  centerMm?: number,
  /** Business card: share of the picture the cut card fills (1 = the card alone, edge to edge). */
  cardFill = 0.86,
  /** Mug / notebook: mark the empty photo spots. */
  placeholders = false,
): void {
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  // Thermos: the area lies along it or stands, as this design does (a template thumbnail is asked for with the product's own).
  const spec: StudioSurfaceSpec = specsForDoc([productSpec], doc)[0]!;
  const print = { widthMm: spec.widthMm, heightMm: spec.heightMm };
  if (look.kind === "mug" && look.mug) {
    const design = renderPreviewCanvas(doc, spec, assets, Math.min(1400, Math.ceil(w * 1.5)), scratch, false, placeholders || !!look.gallery);
    drawMugMockup(ctx, w, h, design, print, look.mug, background, centerMm);
    return;
  }
  if (look.thermos) {
    const design = renderPreviewCanvas(doc, spec, assets, Math.min(1600, Math.ceil(w * 1.6)), scratch, false, true);
    drawThermosMockup(ctx, w, h, design, thermosLayoutOf(spec), thermosContentRange(doc.surfaces[0]!), look.thermos, background);
    return;
  }
  if (look.fabric) {
    const design = renderPreviewCanvas(doc, spec, assets, Math.min(1000, Math.ceil(w * 0.7)), scratch, false, true);
    drawPillowMockup(ctx, w, h, design, look.fabric, pillowSideOf(spec), background);
    return;
  }
  if (look.kind === "pen") {
    const design = renderPreviewCanvas(doc, spec, assets, Math.min(1400, Math.ceil(w * 0.7)), scratch, false, placeholders || !!look.gallery);
    drawPenMockup(ctx, w, h, design, print, look.color, background, look.penShape ?? "pen");
    return;
  }
  if (isFlatFileKind(look.kind)) {
    // The empty photo spots are marked (a template of photos alone is nothing but them).
    const design = renderPreviewCanvas(doc, spec, assets, Math.min(1600, Math.ceil(Math.max(w, h) * 1.1)), scratch, false, true);
    drawPuzzleMockup(ctx, w, h, design, flatMockupSpec(look.kind, spec), background);
    return;
  }
  if (look.kind === "card" || look.kind === "flyer") {
    // Template thumbnails show the samples (what the layout looks like filled in).
    const design = renderPreviewCanvas(doc, spec, assets, Math.ceil(Math.max(w, h) * 1.1), scratch);
    drawTrimmedCard(ctx, w, h, design, spec, background, cardFill);
    return;
  }
  // Notebook: the cover, flat, in its colour; in the gallery a light sheet with its photo spots marked.
  const design = renderPreviewCanvas(doc, spec, assets, Math.ceil(Math.max(w, h)), scratch, false, placeholders || !!look.gallery);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = background ?? "#ffffff";
  ctx.fillRect(0, 0, w, h);
  const k: number = Math.min((w * 0.84) / design.width, (h * 0.88) / design.height);
  const dw: number = design.width * k;
  const dh: number = design.height * k;
  const x: number = (w - dw) / 2;
  const y: number = (h - dh) / 2;
  if (look.sheet) {
    // A sheet of paper: white, a soft shadow and a hairline edge.
    ctx.shadowColor = "rgba(20,33,61,0.12)";
    ctx.shadowBlur = Math.round(w * 0.025);
    ctx.shadowOffsetY = Math.round(w * 0.006);
    ctx.fillStyle = GALLERY_SURFACE;
    ctx.fillRect(x, y, dw, dh);
    ctx.shadowColor = "transparent";
    ctx.drawImage(design, x, y, dw, dh);
    ctx.strokeStyle = "rgba(20,33,61,0.14)";
    ctx.lineWidth = Math.max(1, Math.round(w / 320));
    ctx.strokeRect(x + 0.5, y + 0.5, dw - 1, dh - 1);
    return;
  }
  ctx.shadowColor = "rgba(20,33,61,0.25)";
  ctx.shadowBlur = Math.round(w * 0.03);
  ctx.shadowOffsetY = Math.round(w * 0.01);
  ctx.fillStyle = look.color;
  ctx.fillRect(x, y, dw, dh);
  ctx.shadowColor = "transparent";
  ctx.drawImage(design, x, y, dw, dh);
}

/** Where the mug and the flat wrap stand in a `w × h` mug thumbnail (pure). */
export function mugThumbLayout(w: number, h: number, spec: Pick<StudioSurfaceSpec, "widthMm" | "heightMm">): { mug: { y: number; w: number; h: number }; wrap: { x: number; y: number; w: number; h: number } } {
  const pad: number = Math.round(w * 0.035);
  const k: number = Math.min((w * 0.86) / spec.widthMm, (h * 0.4) / spec.heightMm);
  const sw: number = Math.round(spec.widthMm * k);
  const sh: number = Math.round(spec.heightMm * k);
  const y: number = h - sh - pad;
  // The mug's box runs a little behind the wrap, so its shadow fades out and is not cut.
  return { mug: { y: -Math.round(pad * 0.75), w, h: y + pad }, wrap: { x: Math.round((w - sw) / 2), y, w: sw, h: sh } };
}

/** The place of the 3D mug while it loads: its faint outline, about where it will stand. */
function drawMugPlace(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const bh: number = h * 0.72;
  const bw: number = bh * 0.86;
  const x: number = (w - bw) / 2;
  const y: number = (h - bh) / 2;
  ctx.save();
  ctx.fillStyle = "#e9e6e1";
  ctx.strokeStyle = "#e9e6e1";
  ctx.lineWidth = bw * 0.09;
  ctx.beginPath();
  ctx.ellipse(x + bw, y + bh * 0.48, bw * 0.2, bh * 0.26, 0, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(x, y, bw, bh, [bw * 0.06, bw * 0.06, bw * 0.12, bw * 0.12]);
  ctx.fill();
  ctx.restore();
}

/**
 * A mug thumbnail: the mug and below it the whole wrap laid flat (a long text
 * or a row of photos runs round the mug, its front shows a part), the empty
 * photo spots marked. `mug`: the picture of the 3D mug, `"drawn"` for the 2D
 * drawing, `"place"` while the 3D loads.
 */
function drawMugThumb(ctx: CanvasRenderingContext2D, w: number, h: number, doc: StudioDoc, spec: StudioSurfaceSpec, assets: StudioRenderAssets, look: StudioProductLook, scratch: HTMLCanvasElement, centerMm: number | undefined, mug: HTMLCanvasElement | "drawn" | "place"): void {
  const at = mugThumbLayout(w, h, spec);
  ctx.fillStyle = PICTURE_BG;
  ctx.fillRect(0, 0, w, h);
  if (mug === "place") drawMugPlace(ctx, at.mug.w, at.wrap.y);
  else if (mug === "drawn") {
    const c = document.createElement("canvas");
    drawProductPicture(c, at.mug.w, at.mug.h, doc, spec, assets, look, scratch, PICTURE_BG, centerMm, undefined, true);
    ctx.drawImage(c, 0, at.mug.y);
  } else {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(mug, 0, at.mug.y, at.mug.w, at.mug.h);
  }
  const { x, y, w: sw, h: sh } = at.wrap;
  const flat = renderPreviewCanvas(doc, spec, assets, Math.max(sw, sh), scratch, false, true);
  ctx.fillStyle = look.color;
  ctx.fillRect(x, y, sw, sh);
  ctx.drawImage(flat, x, y, sw, sh);
  ctx.strokeStyle = "rgba(20,33,61,0.18)";
  ctx.strokeRect(x + 0.5, y + 0.5, sw - 1, sh - 1);
}

/** Wrap point (mm) facing the viewer in a thumbnail: as «Оформление» opens; with no photo at all the marked empty spots count too. */
export function mugThumbCenter(doc: StudioDoc, wrapWidthMm: number, radiusMm: number): number {
  const layers = doc.surfaces[0]?.layers ?? [];
  const bare: boolean = !layers.some((l) => l.kind === "image" && l.src);
  return bestMugViewCenter(bare ? layers.map((l) => (l.kind === "image" ? { ...l, src: true } : l)) : layers, wrapWidthMm, radiusMm);
}

/**
 * Cart thumbnail as a small JPEG data URL: a mug or thermos with the print on it, a pen's
 * print area on the barrel colour; null for other products (the caller keeps
 * the flat print). The bare print of a pen in white ink was invisible on the
 * cart's light background.
 */
export function productThumbnail(
  design: HTMLCanvasElement,
  spec: StudioSurfaceSpec,
  look: StudioProductLook,
  doc: StudioDoc,
  width = 320,
  qualities: readonly number[] = [0.85, 0.7, 0.55],
): string | null {
  if (look.kind === "notebook" || (look.kind === "mug" && !look.mug)) return null;
  try {
    const c = document.createElement("canvas");
    if (look.kind === "card" || look.kind === "flyer") {
      // The front as cut, on the cart's white.
      c.width = width;
      c.height = Math.round(width / PICTURE_ASPECT[look.kind]);
      const ctx = c.getContext("2d");
      if (!ctx) return null;
      drawTrimmedCard(ctx, c.width, c.height, design, spec, "#ffffff", 0.92);
      for (const q of qualities) {
        const url: string = c.toDataURL("image/jpeg", q);
        if (url.length <= 75_000) return url;
      }
      return null;
    }
    if (isFlatFileKind(look.kind)) {
      // The puzzle (the mouse pad) as it comes out, lying or upright, on the cart's white.
      const ratio: number = spec.widthMm / spec.heightMm;
      c.width = width;
      c.height = Math.round(ratio >= 1 ? width / Math.min(ratio * 1.04, 1.6) : width);
      const ctx = c.getContext("2d");
      if (!ctx) return null;
      drawPuzzleMockup(ctx, c.width, c.height, design, flatMockupSpec(look.kind, spec), "#ffffff", 0.94);
      for (const q of qualities) {
        const url: string = c.toDataURL("image/jpeg", q);
        if (url.length <= 75_000) return url;
      }
      return null;
    }
    const print = { widthMm: spec.widthMm, heightMm: spec.heightMm };
    if (look.kind === "mug" && look.mug) {
      c.width = width;
      c.height = Math.round(width / PICTURE_ASPECT.mug);
      const ctx = c.getContext("2d");
      if (!ctx) return null;
      drawMugMockup(ctx, c.width, c.height, spec.whiteAs ? overBody(design, spec.whiteAs) : design, print, look.mug, "#ffffff", pictureCenterMm(doc, spec, look));
    } else if (look.thermos) {
      c.width = width;
      c.height = Math.round(width / PICTURE_ASPECT.thermos);
      const ctx = c.getContext("2d");
      if (!ctx) return null;
      drawThermosMockup(ctx, c.width, c.height, design, thermosLayoutOf(spec), thermosContentRange(doc.surfaces[0]!), look.thermos, PICTURE_BG);
    } else if (look.fabric) {
      c.width = width;
      c.height = width;
      const ctx = c.getContext("2d");
      if (!ctx) return null;
      drawPillowMockup(ctx, width, width, design, look.fabric, pillowSideOf(spec), PICTURE_BG);
    } else {
      // A whole pen is too thin to read in a cart thumbnail: the print area on the barrel colour, like the magnified view.
      const pad: number = Math.round(width * 0.06);
      const dw: number = width - pad * 2;
      const dh: number = Math.round((dw * print.heightMm) / print.widthMm);
      c.width = width;
      c.height = dh + pad * 2;
      const ctx = c.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = look.color;
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(design, pad, pad, dw, dh);
    }
    for (const q of qualities) {
      const url: string = c.toDataURL("image/jpeg", q);
      if (url.length <= 75_000) return url;
    }
    return null;
  } catch {
    return null;
  }
}

// ─── Thumbnail queue + cache ──────────────────────────────────────────────

const CACHE_MAX = 160;
const cache = new Map<string, string>();
let queue: Promise<void> = Promise.resolve();
let scratchCanvas: HTMLCanvasElement | null = null;

export function cachedPicture(key: string): string | null {
  const v = cache.get(key);
  if (v == null) return null;
  cache.delete(key);
  cache.set(key, v);
  return v;
}

function remember(key: string, url: string): void {
  cache.set(key, url);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
}

const idle = (): Promise<void> =>
  new Promise((r) => {
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
    };
    if (w.requestIdleCallback) w.requestIdleCallback(() => r(), { timeout: 120 });
    else window.setTimeout(r, 0);
  });

/**
 * Render a picture in the queue (one at a time, yielding between): `make`
 * builds the document; null when cancelled meanwhile.
 */
export function queuePicture(
  key: string,
  make: () => Promise<StudioDoc>,
  opts: {
    w: number;
    h: number;
    spec: StudioSurfaceSpec;
    assets: StudioRenderAssets;
    look: StudioProductLook;
    isCancelled: () => boolean;
    /** Mug: turn towards the customer's photos / texts instead of the middle of the wrap. */
    turnToContent?: boolean;
    /** Business card: share of the picture the cut card fills (1 = the card alone). */
    cardFill?: number;
    /** Asked after drawing: false keeps the picture out of the cache (e.g. drawn before its fonts arrived). */
    cacheable?: () => boolean;
    /** Mark the empty photo spots. */
    placeholders?: boolean;
    /** A mug's template thumbnail (`drawMugThumb`): on the 3D mug, or drawn. */
    mugThumb?: "3d" | "drawn";
  },
): Promise<{ url: string; /** Shown until the 3D mug is there: ask again then. */ interim: boolean } | null> {
  const run = async (): Promise<{ url: string; interim: boolean } | null> => {
    const hit = cachedPicture(key);
    if (hit) return { url: hit, interim: false };
    if (opts.isCancelled()) return null;
    await idle();
    if (opts.isCancelled()) return null;
    const doc: StudioDoc = await make();
    if (opts.look.fabric) await loadPillowBlank(opts.look.fabric, pillowSideOf(opts.spec));
    if (opts.isCancelled()) return null;
    const out = document.createElement("canvas");
    scratchCanvas ??= document.createElement("canvas");
    const radiusMm: number | undefined = opts.look.wrapRadiusMm;
    let interim = false;
    if (opts.mugThumb) {
      const { w, h, spec, assets, look } = opts;
      const center: number | undefined = radiusMm ? mugThumbCenter(doc, spec.widthMm, radiusMm) : undefined;
      let mug: HTMLCanvasElement | "drawn" | "place" = "drawn";
      if (opts.mugThumb === "3d" && look.mug) {
        const at = mugThumbLayout(w, h, spec).mug;
        // About as many design pixels as the mug shows, a little more for sharp letters.
        const side: number = Math.min(1024, Math.max(384, Math.ceil(w * 1.9)));
        const k: number = side / Math.max(spec.widthMm, spec.heightMm);
        const shot = await takeMugShot({
          look: look.mug,
          w: at.w,
          h: at.h,
          designW: Math.max(1, Math.round(spec.widthMm * k)),
          designH: Math.max(1, Math.round(spec.heightMm * k)),
          paint: (c) => void renderPreviewCanvas(doc, spec, assets, side, c, false, true),
          u: center != null ? center / spec.widthMm : 0.5,
        });
        if (opts.isCancelled()) return null;
        const now = mugShotsState();
        interim = !shot && now !== "off";
        mug = shot ?? (now === "loading" || now === "ready" ? "place" : "drawn");
      }
      out.width = w;
      out.height = h;
      const ctx = out.getContext("2d");
      if (ctx) drawMugThumb(ctx, w, h, doc, spec, assets, look, scratchCanvas, center, mug);
    } else {
      const center: number | undefined = radiusMm && opts.turnToContent ? bestMugViewCenter(doc.surfaces[0]?.layers ?? [], opts.spec.widthMm, radiusMm) : undefined;
      drawProductPicture(out, opts.w, opts.h, doc, opts.spec, opts.assets, opts.look, scratchCanvas, PICTURE_BG, center, opts.cardFill, opts.placeholders);
    }
    const url: string = out.toDataURL("image/jpeg", 0.86);
    if (!interim && photosReady(doc, opts.assets) && (opts.cacheable?.() ?? true)) remember(key, url);
    return { url, interim };
  };
  const p = queue.then(run, run);
  queue = p.then(
    () => undefined,
    () => undefined,
  );
  return p;
}

/** Resolves when the pictures asked for so far are drawn. */
export const picturesDrawn = (): Promise<void> => queue;

/** Device pixels for a CSS width: at most 2× (phones), never 0. */
export function pictureSize(cssW: number, aspect: number): { w: number; h: number } {
  const dpr: number = typeof window === "undefined" ? 1 : Math.min(2, window.devicePixelRatio || 1);
  const w: number = Math.max(80, Math.round(cssW * dpr));
  return { w, h: Math.round(w / aspect) };
}

/**
 * Live picture of a document (the «Personalizează» preview): redrawn on the
 * next frame after a change, at its CSS width × 2 at most.
 */
export function StudioLivePicture({
  doc,
  spec,
  assets,
  look,
  version,
  className,
  label,
  centerMm,
}: {
  doc: StudioDoc;
  spec: StudioSurfaceSpec;
  assets: StudioRenderAssets;
  look: StudioProductLook;
  version: number;
  className?: string;
  label: string;
  centerMm?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scratch = useRef<HTMLCanvasElement | null>(null);
  const [cssW, setCssW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const on = () => setCssW(el.clientWidth);
    on();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Cushion: drawn once more when the picture of its bare cover has arrived.
  const [blankN, setBlankN] = useState(0);
  const { fabric } = look;
  const side: PillowSide = pillowSideOf(spec);
  useEffect(() => {
    if (!fabric) return;
    let gone = false;
    void loadPillowBlank(fabric, side).then(() => !gone && setBlankN((n) => n + 1));
    return () => {
      gone = true;
    };
  }, [fabric, side]);
  useEffect(() => {
    const el = ref.current;
    if (!el || cssW <= 0) return;
    const id = window.requestAnimationFrame(() => {
      const { w, h } = pictureSize(cssW, PICTURE_ASPECT[look.kind]);
      scratch.current ??= document.createElement("canvas");
      drawProductPicture(el, w, h, doc, spec, assets, look, scratch.current, PICTURE_BG, centerMm);
    });
    return () => window.cancelAnimationFrame(id);
  }, [doc, spec, assets, look, version, cssW, centerMm, blankN]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label}
      data-studio-live-picture
      className={`block w-full rounded-2xl ${className ?? ""}`}
      style={{
        aspectRatio: String(PICTURE_ASPECT[look.kind]),
        background: PICTURE_BG,
      }}
    />
  );
}
