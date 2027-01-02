"use client";

import React, { useMemo } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { formatOrderLineItemRef } from "@/app/admin/_lib/orderLines";
import { sizeAt300, sizeCm, type FileMetaJson, type FileMetaText } from "@/lib/files/fileMetaFormat";
import { useFileMetaMap } from "@/lib/files/useFileMeta";
import type { ArtworkSlot } from "@/lib/largeFormat/artworkTurn";
import type { PreparedTile } from "@/lib/largeFormat/layoutTiles";
import { layoutArtworkFits, lfStretchLevel, type LfStretchLevel } from "@/lib/largeFormat/lfArtworkFit";
import type { WorkshopBoardLine } from "@/lib/workshopBoard/types";
import { useLanguageStore } from "@/stores/useLanguageStore";

/**
 * Preflight shared by the roll and the sheet layout planners: the PDF stretches
 * every file over its tile, so a file whose proportions differ from the order
 * comes out distorted. Flags such tiles on the preview, in the line list and in
 * a panel, before anything is downloaded (see `lfArtworkFit`).
 */

/** Red from 10 % stretch, amber below. */
export const STRETCH_COLORS: Record<Exclude<LfStretchLevel, "none">, string> = {
  warn: "#d97706",
  strong: "#dc2626",
};

/** Flag colour for a stretch (%), or null when the tile is fine. */
export function stretchColor(pct: number | undefined): string | null {
  if (pct === undefined) return null;
  const level = lfStretchLevel(pct);
  return level === "none" ? null : STRETCH_COLORS[level];
}

export interface LayoutArtworkStretch {
  /** Tiles the PDF will stretch noticeably: stretch in %. */
  byTileId: ReadonlyMap<string, number>;
  /** Measured tiles: does the file get a quarter turn in its tile? */
  turnedByTileId: ReadonlyMap<string, boolean>;
  /** Largest stretch per order line. */
  byLineId: ReadonlyMap<string, number>;
  /** One row per line + file, the largest stretch among its copies. */
  rows: ReadonlyArray<{ orderLineId: string; fileId: string; pct: number }>;
  fileMetaById: ReadonlyMap<string, FileMetaJson | null>;
  /** Some file facts are still loading. */
  checking: boolean;
  /** Tiles whose file was measured. */
  checkedTiles: number;
  /** Files whose proportions cannot be read. */
  uncheckedFiles: number;
  /** The layout has files at all. */
  hasFiles: boolean;
}

function orderLineIdOf(tileId: string): string {
  return tileId.slice(0, tileId.lastIndexOf("::"));
}

export function useLayoutArtworkStretch(input: {
  placements: ReadonlyArray<ArtworkSlot & { tileId: string }>;
  tiles: readonly PreparedTile[];
  tileFileEntries: ReadonlyArray<{ tileId: string; fileId: string }>;
}): LayoutArtworkStretch {
  const { placements, tiles, tileFileEntries } = input;
  const fileIdByTileId = useMemo(
    () => new Map(tileFileEntries.map((e) => [e.tileId, e.fileId])),
    [tileFileEntries],
  );
  const fileIds = useMemo(
    () => [...new Set(tileFileEntries.map((e) => e.fileId))],
    [tileFileEntries],
  );
  const fileMetaById = useFileMetaMap(fileIds);
  const fits = useMemo(
    () =>
      layoutArtworkFits({
        placements,
        tiles: new Map(tiles.map((tile) => [tile.id, tile])),
        fileIdByTileId,
        metaByFileId: fileMetaById,
      }),
    [placements, tiles, fileIdByTileId, fileMetaById],
  );

  return useMemo(() => {
    const byTileId = new Map<string, number>();
    for (const [tileId, fit] of fits.byTileId) {
      if (lfStretchLevel(fit.stretchPct) !== "none") byTileId.set(tileId, fit.stretchPct);
    }
    const rowsByKey = new Map<string, { orderLineId: string; fileId: string; pct: number }>();
    const byLineId = new Map<string, number>();
    for (const [tileId, pct] of byTileId) {
      const fileId = fileIdByTileId.get(tileId);
      if (!fileId) continue;
      const orderLineId = orderLineIdOf(tileId);
      const key = `${orderLineId}|${fileId}`;
      const prev = rowsByKey.get(key);
      if (!prev || pct > prev.pct) rowsByKey.set(key, { orderLineId, fileId, pct });
      byLineId.set(orderLineId, Math.max(byLineId.get(orderLineId) ?? 0, pct));
    }
    return {
      byTileId,
      turnedByTileId: new Map([...fits.byTileId].map(([tileId, fit]) => [tileId, fit.turned])),
      byLineId,
      rows: [...rowsByKey.values()],
      fileMetaById,
      checking: fits.loadingFileIds.size > 0,
      checkedTiles: fits.byTileId.size,
      uncheckedFiles: fits.uncheckedFileIds.size,
      hasFiles: fileIds.length > 0,
    };
  }, [fits, fileIdByTileId, fileMetaById, fileIds.length]);
}

/** «!» badge in a flagged tile's top-right corner (SVG, preview units = cm). */
export function StretchBadge({
  xCm,
  yCm,
  widthCm,
  heightCm,
  baseFontCm,
  color,
}: {
  xCm: number;
  yCm: number;
  widthCm: number;
  heightCm: number;
  baseFontCm: number;
  color: string;
}) {
  const r = Math.max(0.9, Math.min(baseFontCm * 0.7, Math.min(widthCm, heightCm) * 0.18));
  const cx = xCm + widthCm - r - 0.4;
  const cy = yCm + r + 0.4;
  return (
    <g style={{ pointerEvents: "none" }} aria-hidden>
      <circle cx={cx} cy={cy} r={r} fill={color} />
      <text
        x={cx}
        y={cy}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={r * 1.4}
        fontFamily="system-ui, sans-serif"
        fontWeight="700"
        fill="#ffffff"
        style={{ userSelect: "none" }}
      >
        !
      </text>
    </g>
  );
}

/**
 * A line's ordered size in the line list: flagged lines show it bold in the
 * flag colour (no extra column, so the line reference keeps its room).
 */
export function LineStretchSize({
  refLabel,
  pct,
  children,
}: {
  refLabel: string;
  pct: number | undefined;
  children: React.ReactNode;
}) {
  const { t } = useLanguageStore();
  const color = stretchColor(pct);
  if (!color || pct === undefined) {
    return <span className="shrink-0 whitespace-nowrap text-[11px] tabular-nums text-gray-500">{children}</span>;
  }
  const text = t.workshopBoard.layoutStretchTile(refLabel, Math.round(pct));
  return (
    <span
      className="shrink-0 whitespace-nowrap text-[11px] font-semibold tabular-nums"
      style={{ color }}
      title={text}
      data-testid="lf-layout-line-stretch"
    >
      {children}
      <span className="sr-only"> — {text}</span>
    </span>
  );
}

/** «60×40 см» when the file states its print size, else its size at 300 dpi. */
function describeArtworkSize(meta: FileMetaJson | null, text: FileMetaText, locale: string): string {
  if (!meta) return "";
  if (meta.widthMm && meta.heightMm) return sizeCm(meta.widthMm, meta.heightMm, text, locale);
  if (meta.pixelWidth && meta.pixelHeight) return sizeAt300(meta.pixelWidth, meta.pixelHeight, text, locale);
  return "";
}

/** Side panel: which lines will be stretched and by how much, or that all is fine. */
export function ArtworkStretchPanel({
  stretch,
  lines,
  fileNamesById,
}: {
  stretch: LayoutArtworkStretch;
  lines: readonly WorkshopBoardLine[];
  fileNamesById: ReadonlyMap<string, string>;
}) {
  const { t, locale } = useLanguageStore();
  const wb = t.workshopBoard;
  if (!stretch.hasFiles) return null;

  const notes = (
    <>
      {stretch.checking && <p className="text-[11px] text-gray-500">{wb.layoutStretchChecking}</p>}
      {stretch.uncheckedFiles > 0 && (
        <p className="text-[11px] text-gray-500">{wb.layoutStretchUnchecked(stretch.uncheckedFiles)}</p>
      )}
    </>
  );

  if (stretch.rows.length === 0) {
    return (
      <div className="space-y-0.5 px-1" data-testid="lf-layout-stretch-status">
        {!stretch.checking && stretch.checkedTiles > 0 && (
          <p className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {wb.layoutStretchAllOk}
          </p>
        )}
        {notes}
      </div>
    );
  }

  const strong = stretch.rows.some((r) => lfStretchLevel(r.pct) === "strong");
  return (
    <div
      className={
        "space-y-2 rounded-xl border px-3 py-2.5 text-[12px] " +
        (strong ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-800")
      }
      role="alert"
      data-testid="lf-layout-stretch-panel"
    >
      <p className="flex items-start gap-2 font-semibold">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span>{wb.layoutStretchTitle(stretch.rows.length)}</span>
      </p>
      <ul className="space-y-1">
        {stretch.rows.map((row) => {
          const line = lines.find((l) => l.orderLineId === row.orderLineId);
          const facts = line?.facts.kind === "lf" ? line.facts.data : null;
          const ref = line ? formatOrderLineItemRef(line.orderNumber, line.lineIndex, line.totalLines) : "";
          const fileSize = describeArtworkSize(stretch.fileMetaById.get(row.fileId) ?? null, t.fileMeta, locale);
          const orderSize = facts ? sizeCm(facts.widthCm * 10, facts.heightCm * 10, t.fileMeta, locale) : "";
          return (
            <li key={`${row.orderLineId}|${row.fileId}`} className="leading-snug" title={fileNamesById.get(row.fileId) ?? ""}>
              <span className="font-semibold">{ref}</span>
              {" · "}
              {wb.layoutStretchRow(fileSize, orderSize, Math.round(row.pct))}
            </li>
          );
        })}
      </ul>
      <p className="text-[11px] leading-snug opacity-80">{wb.layoutStretchHint}</p>
      {notes}
    </div>
  );
}

/** Short line above the download buttons. */
export function ArtworkStretchReminder({ stretch }: { stretch: LayoutArtworkStretch }) {
  const { t } = useLanguageStore();
  if (stretch.rows.length === 0) return null;
  return (
    <p className="flex items-center gap-1.5 text-[12px] font-medium text-amber-700" data-testid="lf-layout-stretch-reminder">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
      {t.workshopBoard.layoutStretchTitle(stretch.rows.length)}
    </p>
  );
}
