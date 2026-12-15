import { randomBytes } from "node:crypto";
import { readLocalFile, saveLocalFile, statLocalFile } from "@/lib/local-storage";
import {
  getObjectMeta,
  getPresignedDownloadUrl,
  isLocalObjectStorage,
  putObjectBuffer,
} from "@/lib/r2";
import { readOrderFileBuffer } from "./readOrderFileBuffer";

export type LayoutFileContentType = "application/pdf" | "image/png" | "application/zip" | "application/json";

const EXTENSION_BY_CONTENT_TYPE: Record<LayoutFileContentType, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "application/zip": "zip",
  "application/json": "json",
};

export interface StoredLayoutFile {
  downloadUrl: string;
  fileName: string;
}

/**
 * Vercel caps function response bodies (~4.5 MB), so generated layouts are
 * stored and handed back as a download URL.
 */
export async function storeLayoutFile(
  bytes: Uint8Array,
  fileName: string,
  contentType: LayoutFileContentType,
  opts?: { /** Fixed key under `layouts/` (a cache); default = a fresh random key. */ key?: string },
): Promise<StoredLayoutFile> {
  const ext = EXTENSION_BY_CONTENT_TYPE[contentType];
  const key = opts?.key ?? `layouts/${Date.now()}-${randomBytes(8).toString("hex")}.${ext}`;
  if (!key.startsWith("layouts/")) throw new Error("layout key outside layouts/");
  const body = bytes instanceof Buffer ? bytes : Buffer.from(bytes);

  if (isLocalObjectStorage()) {
    await saveLocalFile(key, body);
    return storedLayoutFileUrl(key, fileName);
  }

  await putObjectBuffer(key, body, contentType, {
    contentDisposition: `attachment; filename="${encodeURIComponent(fileName)}"`,
  });
  return storedLayoutFileUrl(key, fileName);
}

/** Download URL of a layout file already stored under `key`. */
export async function storedLayoutFileUrl(key: string, fileName: string): Promise<StoredLayoutFile> {
  if (isLocalObjectStorage()) {
    return {
      downloadUrl: `/api/workshop-board/layout-pdf/download?key=${encodeURIComponent(key)}&name=${encodeURIComponent(fileName)}`,
      fileName,
    };
  }
  return { downloadUrl: await getPresignedDownloadUrl(key), fileName };
}

/** Bytes of a stored layout file, or null when it is not there (never built, or expired). */
export async function readStoredLayoutFile(key: string): Promise<Buffer | null> {
  if (isLocalObjectStorage()) return readLocalFile(key);
  if (!(await getObjectMeta(key))) return null;
  return readOrderFileBuffer(key);
}

/** True when a layout file is stored under `key`. */
export async function storedLayoutFileExists(key: string): Promise<boolean> {
  if (isLocalObjectStorage()) return (await statLocalFile(key)) != null;
  return (await getObjectMeta(key)) != null;
}

export async function storeRollLayoutPdf(
  pdfBytes: Uint8Array,
  fileName: string,
): Promise<StoredLayoutFile> {
  return storeLayoutFile(pdfBytes, fileName, "application/pdf");
}
