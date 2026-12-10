import { readLocalFile, saveLocalFile } from "@/lib/local-storage";
import { copyObject, getObjectMeta, isLocalObjectStorage } from "@/lib/r2";
import type { DesignDoc } from "./doc";
import { designPhotoKeyFor, expiringDesignPhotoKeys, rewriteDesignPhotoKeys } from "./designPhotos";

/**
 * Server side of `designPhotos.ts`: copy the `uploads/…` photos a design
 * still references to `designs/photos/…` (same bucket) and return the
 * document pointing at the copies. A photo already copied is reused; one
 * whose upload is gone (and was never copied) keeps its old key. Storage
 * errors never fail the save: the key just stays as it was.
 *
 * No `server-only` import: also used by `scripts/backfill-design-photos.ts`.
 */

async function exists(key: string): Promise<boolean> {
  if (isLocalObjectStorage()) return (await readLocalFile(key)) != null;
  return (await getObjectMeta(key)) != null;
}

async function copy(sourceKey: string, destKey: string): Promise<boolean> {
  if (isLocalObjectStorage()) {
    const data = await readLocalFile(sourceKey);
    if (!data) return false;
    await saveLocalFile(destKey, data);
    return true;
  }
  return copyObject(sourceKey, destKey);
}

export type DesignPhotoMove = { from: string; to: string | null; status: "copied" | "reused" | "missing" | "error" };

/** Make one key permanent; `to` is null when it cannot be (missing / storage error). */
export async function persistDesignPhotoKey(key: string): Promise<DesignPhotoMove> {
  const dest = designPhotoKeyFor(key);
  try {
    if (await exists(dest)) return { from: key, to: dest, status: "reused" };
    if (await copy(key, dest)) return { from: key, to: dest, status: "copied" };
    return { from: key, to: null, status: "missing" };
  } catch (error) {
    console.error("design photo copy failed:", key, error);
    return { from: key, to: null, status: "error" };
  }
}

export async function persistDesignPhotos<T extends Pick<DesignDoc, "elements">>(
  doc: T,
): Promise<{ doc: T; moves: DesignPhotoMove[] }> {
  const keys = expiringDesignPhotoKeys(doc);
  if (keys.length === 0) return { doc, moves: [] };
  const moves = await Promise.all(keys.map(persistDesignPhotoKey));
  const moved = new Map(moves.filter((m) => m.to).map((m) => [m.from, m.to!] as const));
  return { doc: rewriteDesignPhotoKeys(doc, moved), moves };
}
