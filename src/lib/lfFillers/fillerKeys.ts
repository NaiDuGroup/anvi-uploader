import { LIBRARY_PREFIX } from "@/lib/library/libraryKeys";
import { sanitizeUploadFileName } from "@/lib/uploads/uploadScopePolicy";

/**
 * Files of «Для остатков» live in the library prefix: the storage deletes
 * `uploads/` after 180 days and `layouts/` after 30, `library/` never.
 */
export const LF_FILLER_KEY_PREFIX = `${LIBRARY_PREFIX}fillers/`;

export function buildFillerKey(fileName: string, id: string): string {
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(id)) throw new Error("Invalid filler key id");
  return `${LF_FILLER_KEY_PREFIX}${id}-${sanitizeUploadFileName(fileName)}`;
}
