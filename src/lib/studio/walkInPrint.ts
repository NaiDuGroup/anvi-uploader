import { PHOTO_BAND_SHAPE, PHOTO_EDGE_SHAPE, type StudioImageLayer, type StudioLayer, type StudioSurface, type StudioTextLayer } from "./document";
import { INITIAL_MARK } from "./thermosText";

/**
 * What a walk-in page prints (`StudioSurfaceSpec.walkIn`): a template's sample
 * text nobody replaced («Ваш текст», «Семья Поповых») is a hint in the form
 * and nothing else — not in the picture, the 3D or the print file. Greetings
 * of a template («С Новым годом!») are its point and stay. Pure.
 */

/** Template ids of the old photo layouts (`photoLayouts.ts`). */
export const PHOTO_LAYOUT_PREFIX = "foto-";
export const isPhotoLayoutId = (id: string | null | undefined): boolean => id?.startsWith(PHOTO_LAYOUT_PREFIX) === true;

const hasPhoto = (l: StudioLayer | undefined): boolean => l?.kind === "image" && !l.hidden && l.src != null;

/** A sample nobody replaced; the monogram of a sample name is one too. */
export function isSampleText(l: StudioLayer, surface: Pick<StudioSurface, "layers">): l is StudioTextLayer {
  if (l.kind !== "text" || l.hidden) return false;
  return l.placeholder === true || (l.name === INITIAL_MARK && surface.layers.some((x) => x.kind === "text" && x.bind === "name" && x.placeholder === true));
}

/** The surface as printed: without samples, and without what only serves a photo that is not there (the polaroid card, the band under a caption). */
export function printedSurface(surface: StudioSurface): StudioSurface {
  const anyPhoto: boolean = surface.layers.some(hasPhoto);
  const layers = surface.layers.filter((l, i) => !isSampleText(l, surface) && !(l.name === PHOTO_EDGE_SHAPE && !hasPhoto(surface.layers[i + 1])) && !(l.name === PHOTO_BAND_SHAPE && !anyPhoto));
  return layers.length === surface.layers.length ? surface : { ...surface, layers };
}

/**
 * The sample that must be replaced: without it nothing of the customer's is
 * printed (a bare pattern), or what stays is half a sentence («С днём
 * рождения,»). Null when the design is fine without.
 */
export function neededSample(surface: StudioSurface, hasQr: (l: StudioLayer) => boolean = (l) => l.kind === "qr"): StudioTextLayer | null {
  const samples = surface.layers.filter((l): l is StudioTextLayer => isSampleText(l, surface));
  const first: StudioTextLayer | undefined = samples.find((l) => l.needed) ?? samples[0];
  if (!first) return null;
  const printed: StudioLayer[] = printedSurface(surface).layers.filter((l) => !l.hidden);
  const words = printed.filter((l): l is StudioTextLayer => l.kind === "text" && l.text.trim() !== "");
  const content: boolean = words.length > 0 || printed.some((l) => hasPhoto(l) || hasQr(l));
  const half: boolean = first.needed === true || words.some((l) => /[,:]$/.test(l.text.trim()) && l.bind == null);
  return !content || half ? first : null;
}

/** Empty photo spots that stop the order: none where a caption or another photo is printed anyway (photo layouts). */
export function blockingPhotoSpots(surface: StudioSurface, layout: boolean): StudioImageLayer[] {
  const empty = surface.layers.filter((l): l is StudioImageLayer => l.kind === "image" && !l.hidden && l.src == null);
  if (!layout) return empty;
  const printed = printedSurface(surface).layers;
  return printed.some((l) => hasPhoto(l) || (l.kind === "text" && !l.hidden && l.text.trim() !== "")) ? [] : empty.slice(0, 1);
}

/** Ids of what a photo layout itself placed: photos, their cards and hearts, the caption while nobody moved it. Printed there always, so never «too close to the edge». */
export function layoutOwnLayers(surface: StudioSurface): string[] {
  const near = (l: StudioTextLayer): boolean => Math.hypot(l.x + l.w / 2 - l.room!.cx * surface.widthMm, l.y + l.h / 2 - l.room!.cy * surface.heightMm) < 0.6;
  return surface.layers.filter((l) => l.kind === "image" || l.name === PHOTO_EDGE_SHAPE || (l.kind === "shape" && l.shape === "heart") || (l.kind === "text" && l.room != null && near(l))).map((l) => l.id);
}
