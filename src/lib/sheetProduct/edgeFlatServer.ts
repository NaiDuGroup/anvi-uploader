/**
 * Cached edge verdicts ({@link detectEdgeFlatColour}) of stored order files,
 * per (version, file, trim, bleed) under `layouts/edge-flat/` (30-day
 * lifecycle with the other layouts). Server-only (sharp).
 */
import { createHash } from "node:crypto";
import { readOrderFileBuffer } from "@/lib/largeFormat/readOrderFileBuffer";
import { readStoredLayoutFile, storeLayoutFile } from "@/lib/largeFormat/storeRollLayoutPdf";
import type { TrimSizeCm } from "./addMissingBleed";
import { EDGE_FLAT_VERSION, detectEdgeFlatColour, type EdgeFlatResult } from "./edgeFlatColour";

function cacheKey(fileUrl: string, trim: TrimSizeCm, bleedCm: number): string {
  const payload = JSON.stringify([EDGE_FLAT_VERSION, fileUrl, trim.widthCm, trim.heightCm, bleedCm]);
  return `layouts/edge-flat/${createHash("sha256").update(payload).digest("hex").slice(0, 40)}.json`;
}

/** Edge verdict of one stored file; `buffer` when already loaded (the layout route). */
export async function cachedEdgeFlat(
  file: { fileUrl: string },
  sizes: { trim: TrimSizeCm; bleedCm: number },
  buffer?: Buffer | null,
): Promise<EdgeFlatResult> {
  const key = cacheKey(file.fileUrl, sizes.trim, sizes.bleedCm);
  const cached = await readStoredLayoutFile(key).catch(() => null);
  if (cached) {
    try {
      return JSON.parse(cached.toString("utf8")) as EdgeFlatResult;
    } catch {
      /* rebuild */
    }
  }
  const bytes = buffer ?? (await readOrderFileBuffer(file.fileUrl).catch(() => null));
  if (!bytes || bytes.byteLength === 0) {
    // Not cached: the file may come back (a storage hiccup).
    return { flat: false, colour: null, reason: "unreadable", hasBleed: false };
  }
  const result = await detectEdgeFlatColour(bytes, sizes);
  await storeLayoutFile(Buffer.from(JSON.stringify(result)), "edge-flat.json", "application/json", { key }).catch((error) =>
    console.error("[edge-flat] cache write failed", error),
  );
  return result;
}
