import { nanoid } from "nanoid";
import {
  getObjectMeta,
  getPresignedDownloadUrl,
  getPresignedUploadUrl,
  isLocalObjectStorage,
  putObjectBuffer,
  type BucketKind,
} from "@/lib/r2";
import { readLocalFile, saveLocalFile } from "@/lib/local-storage";
import { GOR_FACTORY_IMAGE_HOST } from "./gorFactory";
import { hasDotSegment } from "@/lib/uploads/keyPath";

/**
 * Import documents live in the long-lived catalog bucket under
 * `private/imports/<id>/` — a prefix nothing lists or links to; files are
 * served only through the admin route `/api/admin/imports/[id]/documents/[docId]/file`.
 *
 * Older documents (before 2026-12-01) sit in the main («uploads») bucket under
 * `imports/<id>/`; a former bucket-wide 7-day lifecycle rule removed most of
 * them. The key prefix tells which bucket a document is in.
 */
export const IMPORT_DOCUMENT_PREFIX = "private/imports/";
const LEGACY_IMPORT_DOCUMENT_PREFIX = "imports/";

export function importDocumentKey(importId: string, fileName: string): string {
  const safe: string = fileName.replace(/[^\p{L}\p{N}._ -]+/gu, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "file";
  return `${IMPORT_DOCUMENT_PREFIX}${importId}/${Date.now()}-${nanoid(6)}-${safe}`;
}

/** A key the browser may register for this import (new uploads only: the catalog-bucket prefix). */
export function isImportDocumentKey(importId: string, key: string): boolean {
  return key.startsWith(`${IMPORT_DOCUMENT_PREFIX}${importId}/`) && !hasDotSegment(key);
}

/** Bucket of a stored document key: `private/imports/…` → catalog, legacy `imports/…` → uploads. */
export function importDocumentBucket(key: string): BucketKind {
  return key.startsWith(IMPORT_DOCUMENT_PREFIX) ? "catalog" : "uploads";
}

/** URL the browser PUTs the file to (local dev: the app's own `/api/upload-url`). */
export async function importUploadUrl(key: string, contentType: string, origin: string): Promise<string> {
  if (isLocalObjectStorage()) return `${origin}/api/upload-url?key=${encodeURIComponent(key)}`;
  return getPresignedUploadUrl(key, contentType || "application/octet-stream", importDocumentBucket(key));
}

export async function readImportDocument(key: string): Promise<Buffer | null> {
  if (isLocalObjectStorage()) return readLocalFile(key);
  const res = await fetch(await getPresignedDownloadUrl(key, importDocumentBucket(key)));
  if (!res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}

/**
 * Whether each document file still exists (one HEAD each, in parallel).
 * A storage error counts as «exists»: the page must not call a file lost on a hiccup.
 */
export async function importDocumentsExist(keys: readonly string[]): Promise<Map<string, boolean>> {
  const out = new Map<string, boolean>();
  await Promise.all(
    [...new Set(keys)].map(async (key) => {
      try {
        if (isLocalObjectStorage()) out.set(key, (await readLocalFile(key)) != null);
        else out.set(key, (await getObjectMeta(key, importDocumentBucket(key))) != null);
      } catch (e) {
        console.error("import document HEAD:", key, e);
        out.set(key, true);
      }
    }),
  );
  return out;
}

/**
 * Copy a legacy document (uploads bucket) to the catalog bucket; returns the
 * new key, or null when the old file is gone. Used by the one-off move script.
 */
export async function moveLegacyImportDocument(
  importId: string,
  doc: { fileKey: string; fileName: string; contentType: string | null },
): Promise<string | null> {
  const key: string = doc.fileKey;
  if (!key.startsWith(LEGACY_IMPORT_DOCUMENT_PREFIX)) return null;
  const data: Buffer | null = await readImportDocument(key);
  if (!data) return null;
  const newKey: string = importDocumentKey(importId, doc.fileName);
  if (isLocalObjectStorage()) await saveLocalFile(newKey, data);
  else await putObjectBuffer(newKey, data, doc.contentType || "application/octet-stream", { kind: "catalog" });
  return newKey;
}

/** Copy a supplier photo into the catalog bucket; returns its key, or null when it cannot be fetched. */
export async function copySupplierPhotoToCatalog(url: string, code: string): Promise<string | null> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== GOR_FACTORY_IMAGE_HOST) return null;
  const res = await fetch(parsed, { signal: AbortSignal.timeout(15_000) });
  const type: string = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength === 0 || buf.byteLength > 10 * 1024 * 1024) return null;
  const ext: string = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
  const key = `catalog/stock/${Date.now()}-${code.replace(/[^A-Za-z0-9_-]/g, "")}.${ext}`;
  if (isLocalObjectStorage()) await saveLocalFile(key, buf);
  else await putObjectBuffer(key, buf, type, { kind: "catalog" });
  return key;
}
