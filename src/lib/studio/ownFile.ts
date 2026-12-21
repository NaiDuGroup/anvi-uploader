import { STUDIO_PHOTO_MAX_BYTES, STUDIO_PHOTO_TYPES } from "./assets";
import { addLayer, emptyStudioDoc, isFlatFileKind, type StudioDoc, type StudioImageSrc, type StudioKind } from "./document";
import { newImageLayer } from "./layerFactory";
import { orientedSize } from "./photoEdit";
import { initialSurfaceBases, puzzleSpecs, thermosSpecs, type StudioSurfaceSpec } from "./surfaces";
import type { OwnFileStudioKind } from "@/lib/storefront/ownFileLine";

/**
 * «Încarcă fișierul tău» on a mug / notebook / pen / thermos / mouse pad product page: the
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

export function isOwnFilePdf(file: { type: string; name: string }): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

const TYPE_BY_EXTENSION: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" };

/** The type the Studio reads the file as: its own, else by its extension (a phone's «.jpg» without a type). */
export function ownFileType(file: { type: string; name: string }): string | null {
  if ((STUDIO_PHOTO_TYPES as readonly string[]).includes(file.type) || file.type === "application/pdf") return file.type;
  if (file.type) return null;
  return TYPE_BY_EXTENSION[/\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? ""] ?? null;
}

/** The Studio can open it: a JPG / PNG / WEBP or a PDF (also without a type, by its extension), at most 40 MB. */
export function ownFileOpens(file: { type: string; name: string; size: number }): boolean {
  return file.size <= STUDIO_PHOTO_MAX_BYTES && ownFileType(file) != null;
}

/** The file as the Studio takes it (its type filled in from the extension); null when it cannot open it. */
export function ownFileForStudio(file: File): File | null {
  if (!ownFileOpens(file)) return null;
  const type = ownFileType(file)!;
  return file.type === type ? file : new File([file], file.name, { type, lastModified: file.lastModified });
}

/** A hand-off older than this is not taken (the customer went elsewhere meanwhile). */
const HANDOFF_TTL_MS = 10 * 60 * 1000;

/** The print area the product page checked the file against (`variant.layoutCm`), when it had one. */
export type OwnFileLayoutCm = { widthCm: number; heightCm: number } | null;

let pending: { kind: string; slug: string; file: File; layoutCm: OwnFileLayoutCm; at: number } | null = null;

/** The product page: this file goes to the Studio page of `kind` / `slug` opened next, with the size it was checked against. */
export function handOwnFileToStudio(kind: OwnFileStudioKind, slug: string, file: File, layoutCm: OwnFileLayoutCm = null, now: number = Date.now()): void {
  pending = { kind, slug, file, layoutCm, at: now };
}

/** The Studio page: the file handed to it (once) and the page's size, or null. */
export function takeOwnFileForStudio(kind: string, slug: string, now: number = Date.now()): { file: File; layoutCm: OwnFileLayoutCm } | null {
  const p = pending;
  if (!p || p.kind !== kind || p.slug !== slug) return null;
  pending = null;
  return now - p.at <= HANDOFF_TTL_MS ? { file: p.file, layoutCm: p.layoutCm } : null;
}

/**
 * The Studio's print area is the size the product page refused the file for (either way round, 1 %): the
 * page and the Studio read the same card (`catalogLayoutCm` / `printOfItem`). Pure.
 */
export function ownFileZoneMatches(layoutCm: OwnFileLayoutCm, spec: { widthMm: number; heightMm: number }): boolean {
  if (!layoutCm) return true;
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= b * 0.01;
  const w: number = layoutCm.widthCm * 10;
  const h: number = layoutCm.heightCm * 10;
  return (near(spec.widthMm, w) && near(spec.heightMm, h)) || (near(spec.widthMm, h) && near(spec.heightMm, w));
}

/**
 * The document of an own file: the picture over the whole print area («cover», ready to drag / zoom,
 * or to be shown whole on the next step). Thermos: a tall picture stands on it, a wide one lies along it.
 * Mouse pad: it stands or lies as the picture does.
 * Pens are laid out by their form instead (the file as the logo). Pure.
 */
export function ownFileDoc(kind: StudioKind, productSpecs: readonly StudioSurfaceSpec[], photo: StudioImageSrc): StudioDoc {
  const specs: readonly StudioSurfaceSpec[] = kind === "thermos" ? thermosSpecs(productSpecs, photo.naturalH > photo.naturalW * 1.5 ? "across" : "along") : isFlatFileKind(kind) ? puzzleSpecs(productSpecs, orientedSize(photo).h > orientedSize(photo).w ? "tall" : "wide") : productSpecs;
  const d: StudioDoc = emptyStudioDoc(kind, initialSurfaceBases(specs));
  const s = d.surfaces[0]!;
  return addLayer(d, s.id, { ...newImageLayer(s, photo), x: 0, y: 0, w: s.widthMm, h: s.heightMm, rotation: 0 });
}
