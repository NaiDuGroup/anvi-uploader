"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import type { FileMetaJson } from "@/lib/files/fileMetaFormat";
import { STAFF_FILE_META_ENDPOINT, useFileMeta } from "@/lib/files/useFileMeta";
import { useLocalFileMeta } from "@/lib/files/useLocalFileMeta";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { checkPillowArtwork } from "@/lib/pillow/pillowArtwork";
import type { PillowTile } from "@/lib/pillow/pillowBatch";
import { useLanguageStore } from "@/stores/useLanguageStore";

type Size = { widthCm: number; heightCm: number };

/** What is wrong with a picture at this print size, in words; empty = fine or not known. */
export function pillowArtworkTexts(
  meta: Pick<FileMetaJson, "pixelWidth" | "pixelHeight"> | null | undefined,
  size: Size,
  t: TranslationDictionary,
  locale: string,
): string[] {
  const check = checkPillowArtwork({ width: meta?.pixelWidth ?? 0, height: meta?.pixelHeight ?? 0 }, size);
  if (!check) return [];
  const a = t.pillows.artwork;
  const num = (n: number): string => n.toLocaleString(locale, { maximumFractionDigits: 1 });
  const sizeText = `${num(size.widthCm)}×${num(size.heightCm)} ${t.uv.editor.cm}`;
  return [
    ...(check.lowRes ? [a.lowRes(check.dpi, sizeText)] : []),
    ...(check.white === "ratio" ? [a.ratio(sizeText, num(check.whiteCm))] : []),
    ...(check.white === "edge" ? [a.edge(num(check.whiteCm * 10))] : []),
  ];
}

/** Order form: warnings under the picture of one side (picked file, or one already on the order). */
export function PillowArtworkNotes({
  file,
  fileId,
  size,
  metaEndpoint,
}: {
  file: File | null;
  fileId: string | null;
  size: Size;
  metaEndpoint?: string;
}) {
  const { t, locale } = useLanguageStore();
  const local = useLocalFileMeta(file);
  const stored = useFileMeta(file ? null : fileId, metaEndpoint);
  return (
    <>
      {pillowArtworkTexts(file ? local : stored, size, t, locale).map((text) => (
        <p key={text} className="flex items-start gap-1 text-[11px] leading-snug text-amber-700" data-testid="pillow-artwork-note">
          <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
          {text}
        </p>
      ))}
    </>
  );
}

/** A3 dialog: the same warnings for every picture of the batch, loaded once when it opens. */
export function usePillowQualityNotes(
  tiles: readonly PillowTile[],
): { key: string; orderNumber: number; fileName: string; text: string }[] {
  const { t, locale } = useLanguageStore();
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
    return pillowArtworkTexts(metas[tile.file.id], tile.printSize, t, locale).map((text, i) => ({
      key: `${id}:${i}`,
      orderNumber: tile.orderNumber,
      fileName: tile.file.fileName,
      text,
    }));
  });
}
