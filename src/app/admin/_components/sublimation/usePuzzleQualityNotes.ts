"use client";

import { useEffect, useState } from "react";
import type { FileMetaJson } from "@/lib/files/fileMetaFormat";
import { STAFF_FILE_META_ENDPOINT } from "@/lib/files/useFileMeta";
import { exactSheetDict } from "@/lib/i18n/puzzles";
import type { ExactFlatSheetKind } from "@/lib/sublimation/flatSheet";
import type { PuzzleTile } from "@/lib/puzzle/puzzleBatch";
import { puzzleArtworkTexts } from "@/lib/puzzle/puzzleText";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** «Пазлы» dialog: the same warnings for every picture of the batch, loaded once when it opens. */
export function usePuzzleQualityNotes(
  tiles: readonly PuzzleTile[],
  kind: ExactFlatSheetKind = "puzzle",
): { key: string; orderNumber: number; fileName: string; text: string }[] {
  const { locale } = useLanguageStore();
  const p = exactSheetDict(kind, locale);
  const [metas, setMetas] = useState<Record<string, FileMetaJson>>({});
  const ids: string = [...new Set(tiles.map((x) => x.file.id))].join(",");
  useEffect(() => {
    if (!ids) return;
    let alive = true;
    void fetch(STAFF_FILE_META_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: ids.split(",").slice(0, 200) }),
    })
      .then(async (res) => (res.ok ? ((await res.json()) as { meta?: Record<string, FileMetaJson> }).meta ?? {} : {}))
      .then((meta) => alive && setMetas(meta))
      // Advice only: the run checks every file again.
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ids]);
  const seen = new Set<string>();
  return tiles.flatMap((tile) => {
    const id = `${tile.orderLineId}:${tile.file.id}`;
    if (seen.has(id)) return [];
    seen.add(id);
    return puzzleArtworkTexts(metas[tile.file.id], tile.printSize, p, locale, { shape: tile.shape, kind }).map((text, i) => ({
      key: `${id}:${i}`,
      orderNumber: tile.orderNumber,
      fileName: tile.file.fileName,
      text,
    }));
  });
}
