import type { DesignDoc } from "./doc";

/**
 * Photos placed in a Design Studio design (`srcKind: "upload"`) are part of
 * the saved design / template, so they live under `designs/photos/…` in the
 * main bucket: outside the expiring `uploads/` (180 days) and `layouts/`
 * (30 days) prefixes, kept for good. New photos are uploaded there directly
 * (upload scope `designPhoto`); designs saved before 2026-12 still point at
 * `uploads/…` keys, which the server copies here on save
 * (`designPhotosServer.ts`) while the object still exists.
 *
 * Never deleted by the render cleanup (`renderCleanup.ts` skips this prefix).
 * Pure (client-safe, unit-tested).
 */
export const DESIGN_PHOTO_PREFIX = "designs/photos/";

const UPLOADS_PREFIX = "uploads/";

function normaliseKey(key: string): string {
  return key.replace(/^\/+/, "");
}

export function isDesignPhotoKey(key: string | null | undefined): boolean {
  return typeof key === "string" && normaliseKey(key).startsWith(DESIGN_PHOTO_PREFIX);
}

/** An expiring order-scope upload key (`uploads/…`). */
export function isExpiringUploadKey(key: string | null | undefined): boolean {
  if (typeof key !== "string") return false;
  const k = normaliseKey(key);
  return k.startsWith(UPLOADS_PREFIX) && k.length > UPLOADS_PREFIX.length;
}

/**
 * Permanent key of a design photo copied out of `uploads/`:
 * `uploads/<ts>-<id>-<name>` → `designs/photos/<ts>-<id>-<name>`. Deterministic,
 * so saving the same design twice reuses one copy.
 */
export function designPhotoKeyFor(uploadKey: string): string {
  const k = normaliseKey(uploadKey);
  if (!isExpiringUploadKey(k)) throw new Error("Not an uploads/ key");
  return DESIGN_PHOTO_PREFIX + k.slice(UPLOADS_PREFIX.length);
}

/** Distinct `uploads/…` keys of the design's image elements (in document order). */
export function expiringDesignPhotoKeys(doc: Pick<DesignDoc, "elements"> | null | undefined): string[] {
  const out = new Set<string>();
  // Stored documents are JSON: tolerate a malformed one (no elements array, odd entries).
  const elements: unknown = doc?.elements;
  if (!Array.isArray(elements)) return [];
  for (const el of elements as Array<Partial<DesignDoc["elements"][number]> | null>) {
    if (el?.kind === "image" && isExpiringUploadKey(el.fileKey)) out.add(el.fileKey!);
  }
  return [...out];
}

/**
 * The document with image keys replaced per `moved` (old key → new key).
 * Keys not in the map stay as they are; returns the same object when nothing changes.
 */
export function rewriteDesignPhotoKeys<T extends Pick<DesignDoc, "elements">>(
  doc: T,
  moved: ReadonlyMap<string, string>,
): T {
  if (moved.size === 0 || !Array.isArray(doc.elements)) return doc;
  let changed = false;
  const elements = doc.elements.map((el) => {
    if (el?.kind !== "image") return el;
    const next = moved.get(el.fileKey);
    if (!next || next === el.fileKey) return el;
    changed = true;
    return { ...el, fileKey: next };
  });
  return changed ? { ...doc, elements } : doc;
}
