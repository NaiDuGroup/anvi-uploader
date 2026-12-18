"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import type { FileMetaJson } from "@/lib/files/fileMetaFormat";
import { STAFF_FILE_META_ENDPOINT, useFileMeta } from "@/lib/files/useFileMeta";
import { useLocalFileMeta } from "@/lib/files/useLocalFileMeta";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { checkPillowArtwork, pillowFileShrink } from "@/lib/pillow/pillowArtwork";
import type { PillowTile } from "@/lib/pillow/pillowBatch";
import { useLanguageStore } from "@/stores/useLanguageStore";

type Px = Pick<FileMetaJson, "pixelWidth" | "pixelHeight"> | null | undefined;
type PxDpi = Pick<FileMetaJson, "pixelWidth" | "pixelHeight" | "dpi"> | null | undefined;

const checkOf = (meta: Px) => checkPillowArtwork({ width: meta?.pixelWidth ?? 0, height: meta?.pixelHeight ?? 0 });

function sizeText(size: { widthCm: number; heightCm: number }, t: TranslationDictionary, locale: string): string {
  const num = (n: number): string => n.toLocaleString(locale, { maximumFractionDigits: 1 });
  return `${num(size.widthCm)}×${num(size.heightCm)} ${t.uv.editor.cm}`;
}

/** What is wrong with a picture at the size it prints, in words; empty = fine or not known. */
export function pillowArtworkTexts(meta: Px, t: TranslationDictionary, locale: string): string[] {
  const check = checkOf(meta);
  return check?.lowRes ? [t.pillows.artwork.lowRes(check.dpi, sizeText(check.size, t, locale))] : [];
}

/** «Ваш файл 40×40 см будет напечатан 29×29 см»: a file larger than it prints; null = not larger or its size not known (no dpi). */
export function pillowShrinkText(meta: PxDpi, t: TranslationDictionary, locale: string): string | null {
  const s = pillowFileShrink(meta);
  return s?.shrunk ? t.pillows.artwork.shrunk(sizeText(s.fileCm, t, locale), sizeText(s.printCm, t, locale)) : null;
}

/** Order form, by the pillow's files: the largest print, always (a larger file is scaled down and centred). */
export function PillowMaxNote() {
  const { t } = useLanguageStore();
  return (
    <p className="text-[11px] leading-snug text-gray-500" data-testid="pillow-artwork-max-note">
      {t.pillows.artwork.maxNote}
    </p>
  );
}

/** Order form: the print size and warnings under the picture of one side (picked file, or one already on the order). */
export function PillowArtworkNotes({
  file,
  fileId,
  metaEndpoint,
}: {
  file: File | null;
  fileId: string | null;
  metaEndpoint?: string;
}) {
  const { t, locale } = useLanguageStore();
  const local = useLocalFileMeta(file);
  const stored = useFileMeta(file ? null : fileId, metaEndpoint);
  const meta = file ? local : stored;
  const check = checkOf(meta);
  const shrunk: string | null = pillowShrinkText(meta, t, locale);
  return (
    <>
      {check && (
        <p className="text-[11px] leading-snug text-gray-500" data-testid="pillow-artwork-size">
          {t.pillows.artwork.size(sizeText(check.size, t, locale))}
        </p>
      )}
      {shrunk && (
        <p className="flex items-start gap-1 text-[11px] leading-snug text-amber-700" data-testid="pillow-artwork-shrunk">
          <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
          {shrunk}
        </p>
      )}
      {pillowArtworkTexts(meta, t, locale).map((text) => (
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
    return pillowArtworkTexts(metas[tile.file.id], t, locale).map((text, i) => ({
      key: `${id}:${i}`,
      orderNumber: tile.orderNumber,
      fileName: tile.file.fileName,
      text,
    }));
  });
}
