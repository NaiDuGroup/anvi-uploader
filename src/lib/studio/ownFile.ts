import { STUDIO_PHOTO_MAX_BYTES, STUDIO_PHOTO_TYPES } from "./assets";
import { addLayer, emptyStudioDoc, type StudioDoc, type StudioImageSrc, type StudioKind } from "./document";
import { newImageLayer } from "./layerFactory";
import { initialSurfaceBases, thermosSpecs, type StudioSurfaceSpec } from "./surfaces";
import type { OwnFileStudioKind } from "@/lib/storefront/ownFileLine";

/**
 * «Încarcă fișierul tău» on a mug / notebook / pen / thermos product page: the
 * file is not sent as it is (the workshop would have to fit it) but opened in
 * the Studio over the whole print area. The customer frames it there
 * («Personalizează»: drag, zoom, whole or filled), sees it on the product in
 * 3D, approves it, and the cart line is an ordinary Studio line — the print
 * PNG at the area's size and dpi plus the layout JSON.
 *
 * The product page hands the picked file to the Studio page in memory
 * (client-side navigation keeps this module): a reload loses it, and the
 * Studio then simply opens on its start screen.
 */

export { OWN_FILE_STUDIO_KINDS, isOwnFileStudioKind, type OwnFileStudioKind } from "@/lib/storefront/ownFileLine";

/** What the product page's picker takes: the Studio's pictures, and a PDF (its first page). */
export const OWN_FILE_STUDIO_ACCEPT = `${STUDIO_PHOTO_TYPES.join(",")},application/pdf,.jpg,.jpeg,.png,.webp,.pdf`;

export function isOwnFilePdf(file: { type: string; name: string }): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

/** The Studio can open it: a JPG / PNG / WEBP or a PDF, at most 40 MB. */
export function ownFileOpens(file: { type: string; name: string; size: number }): boolean {
  if (file.size > STUDIO_PHOTO_MAX_BYTES) return false;
  return isOwnFilePdf(file) || (STUDIO_PHOTO_TYPES as readonly string[]).includes(file.type);
}

/** A hand-off older than this is not taken (the customer went elsewhere meanwhile). */
const HANDOFF_TTL_MS = 10 * 60 * 1000;

let pending: { kind: string; slug: string; file: File; at: number } | null = null;

/** The product page: this file goes to the Studio page of `kind` / `slug` opened next. */
export function handOwnFileToStudio(kind: OwnFileStudioKind, slug: string, file: File, now: number = Date.now()): void {
  pending = { kind, slug, file, at: now };
}

/** The Studio page: the file handed to it (once), or null. */
export function takeOwnFileForStudio(kind: string, slug: string, now: number = Date.now()): File | null {
  const p = pending;
  if (!p || p.kind !== kind || p.slug !== slug) return null;
  pending = null;
  return now - p.at <= HANDOFF_TTL_MS ? p.file : null;
}

/**
 * The document of an own file: the picture over the whole print area («cover», ready to drag / zoom,
 * or to be shown whole on the next step). Thermos: a tall picture stands on it, a wide one lies along it.
 * Pens are laid out by their form instead (the file as the logo). Pure.
 */
export function ownFileDoc(kind: StudioKind, productSpecs: readonly StudioSurfaceSpec[], photo: StudioImageSrc): StudioDoc {
  const specs: readonly StudioSurfaceSpec[] = kind === "thermos" ? thermosSpecs(productSpecs, photo.naturalH > photo.naturalW * 1.5 ? "across" : "along") : productSpecs;
  const d: StudioDoc = emptyStudioDoc(kind, initialSurfaceBases(specs));
  const s = d.surfaces[0]!;
  return addLayer(d, s.id, { ...newImageLayer(s, photo), x: 0, y: 0, w: s.widthMm, h: s.heightMm, rotation: 0 });
}
