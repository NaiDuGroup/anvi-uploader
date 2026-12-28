import { PHOTO_BAND_SHAPE, PHOTO_EDGE_SHAPE, layerBounds, type Rect, type StudioImageLayer, type StudioLayer, type StudioSurface, type StudioTextLayer } from "./document";
import { NOTEBOOK_COVER_PREFIX } from "./notebookCoverTemplates";
import type { StudioSurfaceSpec } from "./surfaces";
import { INITIAL_MARK } from "./thermosText";

/**
 * What a walk-in page prints (`StudioSurfaceSpec.walkIn`): a template's sample
 * text nobody replaced («Ваш текст», «Семья Поповых») is a hint in the form
 * and nothing else — not in the picture, the 3D or the print file. Greetings
 * of a template («С Новым годом!») are its point and stay. Pure.
 */

/**
 * Untouched samples are left out of the picture, the 3D and the print file:
 * on a walk-in page, and on anvi.md for the notebook covers (`nb-*`, owner QA
 * 2026-12-16: «MEDIC STOMATOLOG» must not print under a typed name). An
 * explicit `walkIn: false` (gallery thumbnails) keeps them.
 */
export function samplesNotPrinted(spec: Pick<StudioSurfaceSpec, "walkIn"> | null | undefined, templateId: string | null | undefined): boolean {
  return spec?.walkIn ?? templateId?.startsWith(NOTEBOOK_COVER_PREFIX) === true;
}

/** Template ids of the old photo layouts (`photoLayouts.ts`). */
export const PHOTO_LAYOUT_PREFIX = "foto-";
export const isPhotoLayoutId = (id: string | null | undefined): boolean => id?.startsWith(PHOTO_LAYOUT_PREFIX) === true;

const hasPhoto = (l: StudioLayer | undefined): boolean => l?.kind === "image" && !l.hidden && l.src != null;

/** A sample nobody replaced, or words wiped out again (the same thing); the monogram of no name is one too. */
export function isSampleText(l: StudioLayer, surface: Pick<StudioSurface, "layers">): l is StudioTextLayer {
  if (l.kind !== "text" || l.hidden) return false;
  return l.placeholder === true || l.text.trim() === "" || (l.name === INITIAL_MARK && !surface.layers.some((x) => x.kind === "text" && x.bind === "name" && !x.hidden && x.placeholder !== true && x.text.trim() !== ""));
}

/** The surface as printed: without samples, and without what only serves something that is not there (the polaroid card of no photo, the band of no caption or no photo). */
export function printedSurface(surface: StudioSurface): StudioSurface {
  const anyPhoto: boolean = surface.layers.some(hasPhoto);
  const words: Rect[] = surface.layers.filter((l) => l.kind === "text" && !l.hidden && !isSampleText(l, surface)).map((l) => layerBounds(l));
  const captioned: boolean = surface.layers.some((l) => l.kind === "text" && l.room != null && !l.hidden && !isSampleText(l, surface));
  const serves = (band: StudioLayer): boolean => {
    const b: Rect = layerBounds(band);
    if (anyPhoto && captioned) return true;
    return anyPhoto && words.some((w) => w.x < b.x + b.w && b.x < w.x + w.w && w.y < b.y + b.h && b.y < w.y + w.h);
  };
  // The small texts of a template («loyal customer:») are nothing by themselves.
  const small = (l: StudioLayer): boolean => l.kind === "text" && l.extra === true && l.by !== "visitor";
  const alone: boolean = !anyPhoto && !surface.layers.some((l) => l.kind === "text" && !l.hidden && !small(l) && !isSampleText(l, surface));
  const layers = surface.layers.filter((l, i) => !isSampleText(l, surface) && !(alone && small(l)) && !(l.name === PHOTO_EDGE_SHAPE && !hasPhoto(surface.layers[i + 1])) && !(l.name === PHOTO_BAND_SHAPE && !serves(l)));
  return layers.length === surface.layers.length ? surface : { ...surface, layers };
}

/** Documents saved before the marks: template words that end in a comma wait for the next text. */
const oldHalf = (l: StudioTextLayer): boolean => l.by == null && l.bind == null && /[,:]$/.test(l.text.trim());

/**
 * The text that must be written: without it nothing of the customer's is
 * printed (a bare pattern), or what stays is half a sentence («С днём
 * рождения,»). Null when the design is fine without. Words whose ending was
 * deleted altogether are returned themselves.
 */
export function neededSample(surface: StudioSurface, hasQr: (l: StudioLayer) => boolean = (l) => l.kind === "qr"): StudioTextLayer | null {
  const samples = surface.layers.filter((l): l is StudioTextLayer => isSampleText(l, surface) && l.name !== INITIAL_MARK);
  const needed: StudioTextLayer | undefined = samples.find((l) => l.needed);
  if (needed) return needed;
  const printed: StudioLayer[] = printedSurface(surface).layers.filter((l) => !l.hidden);
  const words = printed.filter((l): l is StudioTextLayer => l.kind === "text" && l.text.trim() !== "");
  for (const l of words) {
    if (l.by === "template" && l.half && !words.some((x) => x.id === l.half)) return samples.find((x) => x.id === l.half) ?? l;
    if (oldHalf(l) && samples.length) return samples[0]!;
  }
  const content: boolean = words.length > 0 || printed.some((l) => hasPhoto(l) || hasQr(l) || l.kind === "art");
  return content ? null : (samples[0] ?? null);
}

/** Empty photo spots that stop the order: none where a caption or another photo is printed anyway (photo layouts). */
export function blockingPhotoSpots(surface: StudioSurface, layout: boolean): StudioImageLayer[] {
  const empty = surface.layers.filter((l): l is StudioImageLayer => l.kind === "image" && !l.hidden && l.src == null);
  if (!layout) return empty;
  const printed = printedSurface(surface).layers;
  return printed.some((l) => hasPhoto(l) || (l.kind === "art" && !l.hidden) || (l.kind === "text" && !l.hidden && l.text.trim() !== "")) ? [] : empty.slice(0, 1);
}

/** Ids of what a photo layout itself placed: photos, their cards and hearts, the caption while nobody moved it. Printed there always, so never «too close to the edge». */
export function layoutOwnLayers(surface: StudioSurface): string[] {
  const near = (l: StudioTextLayer): boolean => Math.hypot(l.x + l.w / 2 - l.room!.cx * surface.widthMm, l.y + l.h / 2 - l.room!.cy * surface.heightMm) < 0.6;
  return surface.layers.filter((l) => l.kind === "image" || l.name === PHOTO_EDGE_SHAPE || (l.kind === "shape" && l.shape === "heart") || (l.kind === "text" && l.room != null && near(l))).map((l) => l.id);
}
