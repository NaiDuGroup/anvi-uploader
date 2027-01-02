"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X, AlertTriangle, Download, RotateCcw, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { resolveEffectivePrintableWidthMeters } from "@/lib/largeFormat/largeFormatRollConstants";
import {
  packGroupTiles,
  GROUP_TILE_PACK_DEFAULT_GAP_CM,
  type GroupTilePackResult,
} from "@/lib/largeFormat/groupTilePack";
import { lineLayoutBorderCm, prepareTiles, type PreparedTile } from "@/lib/largeFormat/layoutTiles";
import {
  evaluateLfRollOptions,
  type LfRollEvaluation,
} from "@/lib/largeFormat/lfRollChoice";
import type { LfRollCandidate } from "@/lib/workshopBoard/types";
import {
  applyOrientationPins,
  isSquareTile,
  toggleOrientationPin,
  withPinRotatedFlags,
  type OrientationPin,
} from "@/lib/largeFormat/layoutOrientationPins";
import type { WorkshopBoardGroup, WorkshopBoardLine } from "@/lib/workshopBoard/types";
import { formatOrderLineItemRef } from "@/app/admin/_lib/orderLines";
import { boardLineStatus } from "@/lib/orderStatusFromLines";
import { defaultPickedLineIds, heldForLayoutCount, lfPlannerLines } from "@/lib/workshopBoard/productionPick";
import { buildRollLayoutPdfFileName } from "@/lib/largeFormat/rollLayoutPdfFileName";
import { ROLL_LAYOUT_MAX_PAGE_CM, splitRollLayoutParts } from "@/lib/largeFormat/rollLayoutParts";
import { CanvasEdgePanel, canvasEdgeAskCount, useCanvasEdgeLines } from "./workshopBoard/CanvasEdgeLines";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import {
  CUT_FRAME_TILE_PREFIX,
  CutFilesPanel,
  clickDownload,
  postCutFrame,
  useCutFrameTiles,
} from "./workshopBoard/CutFramesOnRoll";
import { FillerTileDialog, FillerTiles, FillersPanel } from "./workshopBoard/LayoutFillers";
import { useLayoutFillers } from "./workshopBoard/useLayoutFillers";
import { fillerErrorText } from "./library/fillers/fillersClient";
import { DownloadMovedNotice, useDownloadMarksPrinting } from "./workshopBoard/useDownloadMarksPrinting";
import { rollLayoutLineIds } from "@/lib/workshopBoard/downloadMarksPrinting";
import {
  ArtworkStretchPanel,
  ArtworkStretchReminder,
  LineStretchSize,
  StretchBadge,
  stretchColor,
  useLayoutArtworkStretch,
} from "./workshopBoard/ArtworkStretch";
import { BannerEyeletsPanel } from "./workshopBoard/BannerEyeletsPanel";

// ─── Colour palette for tiles (cycled by order number) ────────────────────────

export const TILE_COLORS = [
  { fill: "#dbeafe", stroke: "#3b82f6", text: "#1e40af" },
  { fill: "#dcfce7", stroke: "#22c55e", text: "#15803d" },
  { fill: "#fef9c3", stroke: "#eab308", text: "#854d0e" },
  { fill: "#fce7f3", stroke: "#ec4899", text: "#9d174d" },
  { fill: "#ede9fe", stroke: "#8b5cf6", text: "#5b21b6" },
  { fill: "#ffedd5", stroke: "#f97316", text: "#9a3412" },
  { fill: "#ccfbf1", stroke: "#14b8a6", text: "#115e59" },
  { fill: "#e0e7ff", stroke: "#6366f1", text: "#3730a3" },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Stable colour assignment per order number. Built from the *full* group line
 * list (not the filtered selection) so tile colours don't shift when lines are
 * unchecked in the selection panel.
 */
export function buildOrderColorMap(lines: WorkshopBoardLine[]): ReadonlyMap<number, number> {
  const orderNumbers = [...new Set(lines.map((l) => l.orderNumber))];
  return new Map(orderNumbers.map((n, i) => [n, i % TILE_COLORS.length]));
}

function parseTileId(tileId: string): { orderLineId: string; copy: number } {
  const sep = tileId.lastIndexOf("::");
  return {
    orderLineId: tileId.slice(0, sep),
    copy: parseInt(tileId.slice(sep + 2), 10),
  };
}

function resolveTileFileId(line: WorkshopBoardLine, copy: number): string | null {
  const { files } = line;
  if (files.length === 0) return null;
  if (copy >= 1 && copy <= files.length) return files[copy - 1]!.id;
  return files[0]!.id;
}

export function buildTileFileEntries(
  lines: WorkshopBoardLine[],
  tiles: PreparedTile[],
): Array<{ tileId: string; fileId: string }> {
  const lineById = new Map(lines.map((l) => [l.orderLineId, l]));
  const entries: Array<{ tileId: string; fileId: string }> = [];
  for (const tile of tiles) {
    const { orderLineId, copy } = parseTileId(tile.id);
    const line = lineById.get(orderLineId);
    if (!line) continue;
    const fileId = resolveTileFileId(line, copy);
    if (fileId) entries.push({ tileId: tile.id, fileId });
  }
  return entries;
}

/**
 * Naïve total: what the algorithm would produce if every tile were laid out
 * on its own row of the roll (no side-by-side sharing). Uses the same gapCm
 * inflation as packGroupTiles, so savings ≥ 0 whenever any tiles share a row.
 */
function naiveLengthCm(
  tiles: PreparedTile[],
  printableWidthCm: number,
  gapCm: number,
): number {
  return tiles.reduce((sum, tile) => {
    let h = tile.heightCm;
    if (tile.widthCm + gapCm > printableWidthCm + 1e-6 && tile.allowRotate) {
      h = tile.widthCm;
    }
    return sum + h + gapCm;
  }, 0);
}

// ─── SVG preview ──────────────────────────────────────────────────────────────

const MIN_LABEL_WIDTH_CM = 8;
/** Bounds on rendered preview size — keep the roll compact even for short layouts. */
const SVG_MAX_RENDER_WIDTH_PX = 460;
const SVG_MAX_RENDER_HEIGHT_PX = 720;
const SVG_MIN_RENDER_HEIGHT_PX = 220;

interface LayoutSvgPreviewProps {
  result: GroupTilePackResult;
  tiles: PreparedTile[];
  /** Nominal roll width in cm (e.g. 127 for 1.27 m). Used to render dead-zone margins. */
  rollWidthCm: number;
  orientationPins: ReadonlyMap<string, OrientationPin>;
  onTileClick?: (tileId: string) => void;
  rotateHint?: string;
  /** «Белый край» on a canvas piece with white sides. */
  whiteEdgeLabel: string;
  /** Drawn over the client tiles («Для остатков»). */
  overlay?: (geometry: { leftMarginCm: number; baseFontCm: number }) => React.ReactNode;
  /** Tiles whose file the PDF will stretch noticeably: stretch in %. */
  stretchByTileId?: ReadonlyMap<string, number>;
  /** Tooltip on such a tile. */
  stretchTileText?: (label: string, pct: number) => string;
}

function LayoutSvgPreview({
  result,
  tiles,
  rollWidthCm,
  orientationPins,
  onTileClick,
  rotateHint,
  whiteEdgeLabel,
  overlay,
  stretchByTileId,
  stretchTileText,
}: LayoutSvgPreviewProps) {
  const { placements, printableWidthCm, totalAlongCm, gapCm } = result;
  const tileMap = useMemo(
    () => new Map(tiles.map((t) => [t.id, t])),
    [tiles],
  );

  // Render dead-zone margins (between roll edge and printable area).
  // Default: split trim evenly across both edges so the printable area is centred.
  const trimCm = Math.max(0, rollWidthCm - printableWidthCm);
  const leftMarginCm = trimCm / 2;
  const rightMarginCm = trimCm / 2;
  const viewWidthCm = printableWidthCm + trimCm;
  const viewHeightCm = Math.max(totalAlongCm, 8);

  // Scale view to fit comfortably in the modal: width-first, then cap height.
  const widthScale = SVG_MAX_RENDER_WIDTH_PX / viewWidthCm;
  const heightScale = SVG_MAX_RENDER_HEIGHT_PX / viewHeightCm;
  const scale = Math.min(widthScale, heightScale);
  const renderW = viewWidthCm * scale;
  const renderH = Math.max(viewHeightCm * scale, SVG_MIN_RENDER_HEIGHT_PX);

  // Choose font size as a fraction of the diagonal — readable but never huge.
  const baseFontCm = Math.max(1.4, Math.min(viewWidthCm, viewHeightCm) * 0.025);

  return (
    <div className="relative overflow-auto rounded-lg border border-gray-200 bg-gradient-to-br from-slate-50 to-slate-100 p-3">
      <svg
        viewBox={`0 0 ${viewWidthCm} ${viewHeightCm}`}
        width={renderW}
        height={renderH}
        style={{ display: "block", maxWidth: "100%" }}
        aria-label="Roll layout preview"
      >
        {/* Dead-zone (unprintable) margins on each side of the roll */}
        {leftMarginCm > 0 && (
          <rect
            x={0}
            y={0}
            width={leftMarginCm}
            height={viewHeightCm}
            fill="url(#deadZonePattern)"
            opacity={0.5}
          />
        )}
        {rightMarginCm > 0 && (
          <rect
            x={leftMarginCm + printableWidthCm}
            y={0}
            width={rightMarginCm}
            height={viewHeightCm}
            fill="url(#deadZonePattern)"
            opacity={0.5}
          />
        )}

        <defs>
          <pattern id="deadZonePattern" patternUnits="userSpaceOnUse" width={2} height={2}>
            <rect width={2} height={2} fill="#e2e8f0" />
            <path d="M0,2 L2,0" stroke="#cbd5e1" strokeWidth={0.4} />
          </pattern>
        </defs>

        {/* Printable area background */}
        <rect
          x={leftMarginCm}
          y={0}
          width={printableWidthCm}
          height={viewHeightCm}
          fill="#ffffff"
          stroke="#cbd5e1"
          strokeWidth={0.25}
        />

        {/* Tiles */}
        {placements.map((p) => {
          const tile = tileMap.get(p.tileId);
          const colorIdx = tile?.colorIdx ?? 0;
          const { fill, stroke, text } = TILE_COLORS[colorIdx % TILE_COLORS.length]!;
          const showLabel = Math.min(p.widthCm, p.heightCm) >= MIN_LABEL_WIDTH_CM;
          const px = p.xCm + leftMarginCm;
          // Both the white border (BANNER MATT) and the gallery-wrap (canvas)
          // inset the visible face by the same margin; show it dashed. A white
          // canvas edge is drawn white around a coloured face.
          const marginCm = (tile?.borderCm ?? 0) + (tile?.galleryWrapCm ?? 0);
          const isWhiteEdge = (tile?.galleryWrapCm ?? 0) > 0 && tile?.canvasEdge === "white";
          const isGalleryWrap = (tile?.galleryWrapCm ?? 0) > 0 && !isWhiteEdge;
          const showPrintArea =
            marginCm > 0 &&
            p.widthCm - 2 * marginCm > 0 &&
            p.heightCm - 2 * marginCm > 0;
          const pinned = orientationPins.has(p.tileId);
          const canRotate =
            Boolean(onTileClick) && tile != null && !isSquareTile(tile);
          const stretchPct = stretchByTileId?.get(p.tileId) ?? 0;
          const flagColor = stretchColor(stretchByTileId?.get(p.tileId));

          return (
            <g
              key={p.tileId}
              data-stretch-pct={flagColor ? Math.round(stretchPct) : undefined}
              onClick={canRotate ? () => onTileClick?.(p.tileId) : undefined}
              className={canRotate ? "outline-none focus:outline-none" : undefined}
              style={canRotate ? { cursor: "pointer", outline: "none" } : undefined}
              role={canRotate ? "button" : undefined}
              tabIndex={canRotate ? 0 : undefined}
              onKeyDown={
                canRotate
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onTileClick?.(p.tileId);
                      }
                    }
                  : undefined
              }
            >
              {flagColor && stretchTileText && (
                <title>{stretchTileText(tile?.label ?? p.label, Math.round(stretchPct))}</title>
              )}
              <rect
                x={px}
                y={p.yCm}
                width={p.widthCm}
                height={p.heightCm}
                fill={isWhiteEdge ? "#ffffff" : fill}
                stroke={flagColor ?? stroke}
                strokeWidth={flagColor ? 0.8 : 0.35}
                rx={0.4}
              />
              {showPrintArea && (
                <rect
                  x={px + marginCm}
                  y={p.yCm + marginCm}
                  width={p.widthCm - 2 * marginCm}
                  height={p.heightCm - 2 * marginCm}
                  fill={isWhiteEdge ? fill : isGalleryWrap ? "none" : "#ffffff"}
                  fillOpacity={isGalleryWrap || isWhiteEdge ? undefined : 0.55}
                  stroke={stroke}
                  strokeWidth={0.3}
                  strokeDasharray="1 0.8"
                />
              )}
              {showLabel && (
                <>
                  <text
                    x={px + p.widthCm / 2}
                    y={p.yCm + p.heightCm / 2 - baseFontCm * 0.2}
                    textAnchor="middle"
                    dominantBaseline="auto"
                    fontSize={Math.min(baseFontCm, p.heightCm * 0.22, p.widthCm * 0.13)}
                    fontFamily="system-ui, sans-serif"
                    fontWeight="600"
                    fill={text}
                    style={{ userSelect: "none", pointerEvents: "none" }}
                  >
                    {tile?.label ?? p.label}
                  </text>
                  <text
                    x={px + p.widthCm / 2}
                    y={p.yCm + p.heightCm / 2 + baseFontCm * 1.2}
                    textAnchor="middle"
                    dominantBaseline="auto"
                    fontSize={Math.min(baseFontCm * 0.75, p.heightCm * 0.18, p.widthCm * 0.1)}
                    fontFamily="system-ui, sans-serif"
                    fill={text}
                    opacity={0.78}
                    style={{ userSelect: "none", pointerEvents: "none" }}
                  >
                    {`${p.widthCm}×${p.heightCm}`}
                    {p.rotated ? " ↻" : ""}
                    {pinned ? " ✦" : ""}
                    {flagColor && (
                      <tspan fill={flagColor} fontWeight="700">{` ⚠ +${Math.round(stretchPct)}%`}</tspan>
                    )}
                  </text>
                  {isWhiteEdge && showPrintArea && (
                    <text
                      x={px + p.widthCm / 2}
                      y={p.yCm + marginCm / 2}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={Math.min(baseFontCm * 0.75, marginCm * 0.7, p.widthCm * 0.1)}
                      fontFamily="system-ui, sans-serif"
                      fontWeight="600"
                      fill={text}
                      style={{ userSelect: "none", pointerEvents: "none" }}
                    >
                      {whiteEdgeLabel}
                    </text>
                  )}
                </>
              )}
              {flagColor && (
                <StretchBadge
                  xCm={px}
                  yCm={p.yCm}
                  widthCm={p.widthCm}
                  heightCm={p.heightCm}
                  baseFontCm={baseFontCm}
                  color={flagColor}
                />
              )}
            </g>
          );
        })}

        {overlay?.({ leftMarginCm, baseFontCm })}

        {/* Roll-edge ticks (top + bottom) */}
        <line
          x1={leftMarginCm}
          y1={0}
          x2={leftMarginCm + printableWidthCm}
          y2={0}
          stroke="#64748b"
          strokeWidth={0.25}
        />
        <line
          x1={leftMarginCm}
          y1={viewHeightCm}
          x2={leftMarginCm + printableWidthCm}
          y2={viewHeightCm}
          stroke="#64748b"
          strokeWidth={0.25}
          strokeDasharray="1 1"
        />

        {/* Width tick label (top of printable area) */}
        <text
          x={leftMarginCm + 0.4}
          y={baseFontCm}
          fontSize={baseFontCm * 0.85}
          fontFamily="system-ui, sans-serif"
          fill="#475569"
          style={{ userSelect: "none" }}
        >
          {`${printableWidthCm} cm`}
        </text>

        {/* Length tick label (bottom of printable area) */}
        {totalAlongCm > 0 && (
          <text
            x={leftMarginCm + 0.4}
            y={viewHeightCm - 0.4}
            fontSize={baseFontCm * 0.85}
            fontFamily="system-ui, sans-serif"
            fill="#475569"
            style={{ userSelect: "none" }}
          >
            {`${(totalAlongCm / 100).toFixed(2)} m`}
          </text>
        )}

        {/* Gap annotation */}
        {gapCm > 0 && (
          <text
            x={leftMarginCm + printableWidthCm - 0.4}
            y={baseFontCm}
            textAnchor="end"
            fontSize={baseFontCm * 0.75}
            fontFamily="system-ui, sans-serif"
            fill="#64748b"
            style={{ userSelect: "none" }}
          >
            {`↕ ${gapCm}`}
          </text>
        )}
      </svg>
      {rotateHint && (
        <p className="mt-2 text-[11px] leading-snug text-gray-500">{rotateHint}</p>
      )}
    </div>
  );
}

// ─── Line selection panel ─────────────────────────────────────────────────────

interface LineSelectionPanelProps {
  lines: WorkshopBoardLine[];
  selectedLineIds: ReadonlySet<string>;
  orderColorMap: ReadonlyMap<number, number>;
  onToggle: (orderLineId: string) => void;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  /** Lines whose file the roll PDF will stretch: largest stretch in %. */
  stretchByLineId?: ReadonlyMap<string, number>;
}

export function LineSelectionPanel({
  lines,
  selectedLineIds,
  orderColorMap,
  onToggle,
  onSelectAll,
  onDeselectAll,
  stretchByLineId,
}: LineSelectionPanelProps) {
  const { t } = useLanguageStore();
  const wb = t.workshopBoard;

  const statusLabel = (status: string): string =>
    status in t.statuses
      ? t.statuses[status as keyof typeof t.statuses]
      : status;

  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50 p-3">
      <div className="flex items-center justify-between gap-2 pb-2">
        <span className="text-[12px] font-semibold text-gray-700">
          {wb.layoutLinesTitle(selectedLineIds.size, lines.length)}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onSelectAll}
            disabled={selectedLineIds.size === lines.length}
            className="rounded px-1.5 py-0.5 text-[11px] font-medium text-sky-700 hover:bg-sky-100 disabled:cursor-default disabled:opacity-40"
          >
            {wb.layoutSelectAll}
          </button>
          <button
            type="button"
            onClick={onDeselectAll}
            disabled={selectedLineIds.size === 0}
            className="rounded px-1.5 py-0.5 text-[11px] font-medium text-gray-500 hover:bg-gray-200 disabled:cursor-default disabled:opacity-40"
          >
            {wb.layoutDeselectAll}
          </button>
        </div>
      </div>
      <div className="max-h-48 space-y-0.5 overflow-y-auto">
        {lines.map((line) => {
          if (line.facts.kind !== "lf") return null;
          const { widthCm, heightCm } = line.facts.data;
          const checked = selectedLineIds.has(line.orderLineId);
          const colorIdx = orderColorMap.get(line.orderNumber) ?? 0;
          const { stroke } = TILE_COLORS[colorIdx % TILE_COLORS.length]!;
          const ref = formatOrderLineItemRef(
            line.orderNumber,
            line.lineIndex,
            line.totalLines,
          );
          return (
            <label
              key={line.orderLineId}
              className={
                "flex cursor-pointer select-none items-center gap-2 rounded-lg px-1.5 py-1.5 hover:bg-white " +
                (checked ? "" : "opacity-55")
              }
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onToggle(line.orderLineId)}
                className="h-4 w-4 shrink-0 cursor-pointer rounded border-gray-300 accent-sky-600"
              />
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: stroke }}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-gray-800">
                {ref}
              </span>
              <LineStretchSize refLabel={ref} pct={stretchByLineId?.get(line.orderLineId)}>
                {widthCm}×{heightCm}
              </LineStretchSize>
              <span
                className="max-w-[6.5rem] shrink-0 truncate text-[10px] text-gray-400"
                title={statusLabel(boardLineStatus(line.status, line.lineStatus))}
              >
                {statusLabel(boardLineStatus(line.status, line.lineStatus))}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

// ─── Modal ────────────────────────────────────────────────────────────────────

export interface LayoutPlannerModalProps {
  group: WorkshopBoardGroup;
  /** Active LF catalog rolls; the picker offers those of the group's family. */
  rollCandidates?: LfRollCandidate[];
  /** Called after a confirmed print moved stock between rolls (refetch board). */
  onStockChanged?: () => void;
  onClose: () => void;
}

export function LayoutPlannerModal({
  group,
  rollCandidates,
  onStockChanged,
  onClose,
}: LayoutPlannerModalProps) {
  useBodyScrollLock();
  const { t } = useLanguageStore();
  const wb = t.workshopBoard;
  const confirmInFlightRef = useRef(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  // Catalog rolls this family can be printed on (e.g. ORACAL MATT 1.27 / 1.62).
  const familyCandidates = useMemo(() => {
    const familyKey = group.meta.familyKey;
    if (!familyKey || !rollCandidates) return [];
    return rollCandidates.filter((c) => c.familyKey === familyKey);
  }, [rollCandidates, group.meta.familyKey]);

  /** With ≥2 rolls in the family the modal compares costs and lets admins switch. */
  const hasRollChoice = familyCandidates.length >= 2;

  // Legacy width source (single-roll families): widest line snapshot of the group.
  const metaPrintableWidthCm = useMemo(() => {
    const m = resolveEffectivePrintableWidthMeters({
      printableWidthMeters: group.meta.printableWidthMeters,
      rollWidthMeters: group.meta.rollWidthMeters ?? "0",
    });
    return Math.round(m * 100);
  }, [group.meta]);

  // «Нужен макет» lines are left out of the roll until their file is replaced.
  const plannerLines = useMemo(() => lfPlannerLines(group.lines), [group.lines]);
  // «Край холста» may be switched here, line by line.
  const canvasEdges = useCanvasEdgeLines(plannerLines, onStockChanged);
  const lfLines = canvasEdges.lines;
  const heldCount = useMemo(() => heldForLayoutCount(group.lines), [group.lines]);

  // Colours are assigned from the full line list so they stay stable while
  // lines are checked / unchecked.
  const orderColorMap = useMemo(() => buildOrderColorMap(lfLines), [lfLines]);

  // Lines already printing / printed stay visible but unticked (as on the DTF film).
  const [selectedLineIds, setSelectedLineIds] = useState<ReadonlySet<string>>(
    () => defaultPickedLineIds(lfLines),
  );

  const toggleLine = useCallback((orderLineId: string) => {
    setSelectedLineIds((prev) => {
      const next = new Set(prev);
      if (next.has(orderLineId)) next.delete(orderLineId);
      else next.add(orderLineId);
      return next;
    });
  }, []);

  const selectAllLines = useCallback(() => {
    setSelectedLineIds(new Set(lfLines.map((l) => l.orderLineId)));
  }, [lfLines]);

  const deselectAllLines = useCallback(() => {
    setSelectedLineIds(new Set());
  }, []);

  const filteredLines = useMemo(
    () => lfLines.filter((l) => selectedLineIds.has(l.orderLineId)),
    [lfLines, selectedLineIds],
  );

  // Max white border the group's materials prescribe (0 = no border rule).
  // Derived from the lines, not from tiles, so the checkbox stays
  // visible after the user switches the border off.
  const materialBorderCm = useMemo(
    () =>
      lfLines.reduce(
        (max, l) =>
          l.facts.kind === "lf"
            ? Math.max(max, lineLayoutBorderCm(l.facts.data))
            : max,
        0,
      ),
    [lfLines],
  );

  const [includeBorder, setIncludeBorder] = useState(true);
  const [orientationPins, setOrientationPins] = useState<
    ReadonlyMap<string, OrientationPin>
  >(() => new Map());

  // «Резка по контуру» lines go on the roll as their cut frames (one tile each).
  const cutFrames = useCutFrameTiles(filteredLines, orderColorMap, wb.cutLayout);
  const tiles = useMemo(
    () => [...prepareTiles(filteredLines, orderColorMap, includeBorder), ...cutFrames.tiles],
    [filteredLines, orderColorMap, includeBorder, cutFrames.tiles],
  );

  // Drop pins for tiles that are no longer in the selection / qty set.
  useEffect(() => {
    const alive = new Set(tiles.map((t) => t.id));
    setOrientationPins((prev) => {
      let changed = false;
      const next = new Map<string, OrientationPin>();
      for (const [id, pin] of prev) {
        if (alive.has(id)) next.set(id, pin);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [tiles]);

  const packingTiles = useMemo(
    () => applyOrientationPins(tiles, orientationPins),
    [tiles, orientationPins],
  );

  // ── Roll choice: pack the same tiles on every family roll and price them ──
  const rollChoice = useMemo(
    () =>
      hasRollChoice
        ? evaluateLfRollOptions(
            packingTiles,
            familyCandidates,
            GROUP_TILE_PACK_DEFAULT_GAP_CM,
          )
        : null,
    [hasRollChoice, packingTiles, familyCandidates],
  );

  // Explicit admin pick; null → follow the cheapest fitting roll as tiles change.
  const [userRollMaterialId, setUserRollMaterialId] = useState<string | null>(null);

  const selectedRollEvaluation = useMemo((): LfRollEvaluation | null => {
    if (!rollChoice) return null;
    const chosen = userRollMaterialId
      ? rollChoice.evaluations.find(
          (e) => e.option.materialId === userRollMaterialId,
        )
      : undefined;
    return chosen ?? rollChoice.best ?? rollChoice.evaluations[0] ?? null;
  }, [rollChoice, userRollMaterialId]);

  const selectedRoll = selectedRollEvaluation?.option ?? null;

  /** Savings of the recommended roll vs the next fitting alternative (MDL). */
  const bestSavingsMdl = useMemo(() => {
    const best = rollChoice?.best;
    if (!best) return 0;
    const runnerUp = rollChoice.evaluations.find((e) => e.fits && e !== best);
    return runnerUp ? Math.max(0, runnerUp.costMdl - best.costMdl) : 0;
  }, [rollChoice]);

  const printableWidthCm = selectedRoll
    ? selectedRoll.printableWidthCm
    : metaPrintableWidthCm;

  const rollWidthCm = useMemo(() => {
    if (selectedRoll) {
      return Math.max(
        selectedRoll.printableWidthCm,
        Math.round(selectedRoll.rollWidthMeters * 100),
      );
    }
    const raw = Number(group.meta.rollWidthMeters);
    if (!Number.isFinite(raw) || raw <= 0) return metaPrintableWidthCm;
    return Math.max(metaPrintableWidthCm, Math.round(raw * 100));
  }, [selectedRoll, group.meta.rollWidthMeters, metaPrintableWidthCm]);

  /** Label for the modal title and the PDF: the actual roll the workshop loads. */
  const rollLabel = selectedRoll ? selectedRoll.name : group.label;

  const result = useMemo(
    () =>
      withPinRotatedFlags(
        packGroupTiles(
          packingTiles,
          printableWidthCm,
          GROUP_TILE_PACK_DEFAULT_GAP_CM,
        ),
        orientationPins,
      ),
    [packingTiles, printableWidthCm, orientationPins],
  );

  const handleTileOrientClick = useCallback(
    (tileId: string) => {
      const tile = tiles.find((t) => t.id === tileId);
      if (!tile || isSquareTile(tile)) return;

      const placement = result.placements.find((p) => p.tileId === tileId);
      if (!placement) return;

      setOrientationPins((prev) => {
        const nextPin = toggleOrientationPin(
          prev.get(tileId),
          placement.rotated,
          tile,
          printableWidthCm,
          GROUP_TILE_PACK_DEFAULT_GAP_CM,
        );
        const next = new Map(prev);
        if (nextPin === undefined) next.delete(tileId);
        else next.set(tileId, nextPin);
        return next;
      });
    },
    [tiles, result.placements, printableWidthCm],
  );

  const resetOrientationPins = useCallback(() => {
    setOrientationPins(new Map());
  }, []);

  const naiveCm = useMemo(
    () => naiveLengthCm(tiles, printableWidthCm, GROUP_TILE_PACK_DEFAULT_GAP_CM),
    [tiles, printableWidthCm],
  );
  const naiveM = naiveCm / 100;
  const currentM = result.totalAlongCm / 100;
  const savedM = naiveM - currentM;
  const savedPct = naiveM > 0 ? (savedM / naiveM) * 100 : 0;

  const tileFileEntries = useMemo(
    () => buildTileFileEntries(filteredLines, tiles),
    [filteredLines, tiles],
  );

  // ── Preflight: will the PDF stretch any file? (same turn rule as the PDF) ──
  const stretch = useLayoutArtworkStretch({
    placements: result.placements,
    tiles,
    tileFileEntries,
  });

  const borderCmByTileId = useMemo(() => {
    const map = new Map<string, number>();
    for (const tile of tiles) {
      if (tile.borderCm > 0) map.set(tile.id, tile.borderCm);
    }
    return map;
  }, [tiles]);

  const eyeletMarksByTileId = useMemo(
    () => new Map(tiles.flatMap((t) => (t.eyeletMarks ? [[t.id, t.eyeletMarks] as const] : []))),
    [tiles],
  );

  const layoutBorderCm = useMemo(
    () => tiles.reduce((max, t) => Math.max(max, t.borderCm), 0),
    [tiles],
  );

  const whiteEdgePieces = useMemo(
    () => tiles.filter((t) => t.galleryWrapCm > 0 && t.canvasEdge === "white").length,
    [tiles],
  );
  const mirrorEdgePieces = useMemo(
    () => tiles.filter((t) => t.galleryWrapCm > 0 && t.canvasEdge !== "white").length,
    [tiles],
  );
  const whiteEdgeAskCount = canvasEdgeAskCount(filteredLines);

  const layoutGalleryWrapCm = useMemo(
    () => tiles.reduce((max, t) => Math.max(max, t.galleryWrapCm), 0),
    [tiles],
  );

  /** Canvas (mirrored pixels need sharp, the edge is read from the order) → build PDF on the server. */
  const usesGalleryWrap = layoutGalleryWrapCm > 0;

  const fileNamesById = useMemo(() => {
    const map = new Map<string, string>();
    for (const line of group.lines) {
      for (const f of line.files) {
        map.set(f.id, f.fileName);
      }
    }
    return map;
  }, [group.lines]);

  const canDownloadPdf =
    tiles.length > 0 &&
    cutFrames.ready &&
    canvasEdges.busyLineId === null &&
    result.unplacedTileIds.length === 0 &&
    tileFileEntries.length + cutFrames.tiles.length === tiles.length;
  const [pdfProgress, setPdfProgress] = useState<string | null>(null);

  // Longer than one PDF page (5 m): separate files, slices of this one plan.
  const layoutParts = useMemo(
    () =>
      splitRollLayoutParts(
        result.placements,
        printableWidthCm,
        result.totalAlongCm,
        ROLL_LAYOUT_MAX_PAGE_CM,
        GROUP_TILE_PACK_DEFAULT_GAP_CM,
      ),
    [result.placements, printableWidthCm, result.totalAlongCm],
  );
  const partCount = layoutParts.length;
  const [busyPart, setBusyPart] = useState<number | "all" | null>(null);

  // «Для остатков»: own pieces in the free spots (oracal, canvas and photo paper rolls only).
  const fillers = useLayoutFillers({
    materialLabel: rollLabel,
    result,
    layoutParts,
    orderLineIds: filteredLines.map((l) => l.orderLineId),
  });
  const [fillerTileId, setFillerTileId] = useState<string | null>(null);

  // A downloaded part moves its waiting lines to «Печатается» (owner, 2026-12-19).
  const printing = useDownloadMarksPrinting();

  /** Downloads the given parts (all of them for a ≤ 5 m layout: one file). */
  const downloadParts = async (partIndexes: readonly number[]) => {
    if (!canDownloadPdf) return;
    setPdfError(null);
    setPdfLoading(true);
    const downloaded: number[] = [];
    try {
      const cutPlan = cutFrames.plan;
      const count = layoutParts.length;
      const orderNumbers = filteredLines.map((l) => l.orderNumber);
      const inParts = new Set(partIndexes.flatMap((i) => layoutParts[i]!.placements.map((p) => p.tileId)));
      if (cutPlan) {
        // Every frame's PRINT is built first, one call each (cached), so the
        // layout call only embeds them.
        const frames = cutPlan.frames.filter((f) => inParts.has(`${CUT_FRAME_TILE_PREFIX}${f.index}`));
        for (let i = 0; i < frames.length; i++) {
          setPdfProgress(wb.cutLayout.framesPreparing(i + 1, frames.length));
          await postCutFrame({
            kind: "print",
            orderLineIds: cutFrames.cutLineIds,
            frameLengthMm: cutPlan.frameLengthMm,
            frameIndex: frames[i]!.index,
          });
        }
        setPdfProgress(null);
      }
      for (let n = 0; n < partIndexes.length; n++) {
        const index = partIndexes[n]!;
        const part = layoutParts[index]!;
        const partInfo = count > 1 ? { index, count } : null;
        const mine = new Set(part.placements.map((p) => p.tileId));
        const partFillers = fillers.onPart(index);
        const placements = partFillers.length > 0
          ? [...part.placements, ...partFillers]
          : part.placements;
        const partTiles = tileFileEntries.filter((t) => mine.has(t.tileId));
        const partFrames = cutPlan
          ? cutPlan.frames.filter((f) => mine.has(`${CUT_FRAME_TILE_PREFIX}${f.index}`))
          : [];
        if (count > 1) setPdfProgress(wb.layoutPartDownload(index + 1, count, part.heightCm / 100));
        if (n > 0) await new Promise((r) => setTimeout(r, 600));
        if (usesGalleryWrap || cutPlan) {
          // Canvas needs real mirrored pixels (sharp), cut frames their PRINT
          // pdfs — assemble on the server, which stores the PDF and returns a
          // download URL.
          const res = await fetch("/api/workshop-board/layout-pdf", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              materialLabel: rollLabel,
              orderNumbers,
              printableWidthCm,
              totalAlongCm: part.heightCm,
              placements,
              tiles: partTiles,
              ...(partFillers.length > 0
                ? { fillers: partFillers.map((f) => ({ tileId: f.tileId, designId: f.designId })) }
                : {}),
              ...(partInfo ? { part: partInfo } : {}),
              ...(cutPlan && partFrames.length > 0
                ? {
                    cutFrames: {
                      orderLineIds: cutFrames.cutLineIds,
                      frameLengthMm: cutPlan.frameLengthMm,
                      frames: partFrames.map((f) => ({ tileId: `${CUT_FRAME_TILE_PREFIX}${f.index}`, frameIndex: f.index })),
                    },
                  }
                : {}),
            }),
          });
          if (!res.ok) {
            const data = (await res.json().catch(() => null)) as
              | { error?: string; message?: string; fillerTitle?: string | null }
              | null;
            if (data?.error?.startsWith("filler_")) {
              const code = data.error.slice("filler_".length);
              const title = data.fillerTitle;
              if (code === "file_missing" && title) throw new Error(t.lfFillers.fileFailed(title));
              throw new Error(`${title ? `«${title}»: ` : ""}${fillerErrorText(t.lfFillers, code)}`);
            }
            throw new Error(
              data?.error === "cut_frames_not_ready"
                ? wb.cutLayout.errFramesNotReady
                : (data?.message ?? data?.error ?? wb.layoutPdfError),
            );
          }
          const { downloadUrl } = (await res.json()) as { downloadUrl: string };
          clickDownload(downloadUrl);
          downloaded.push(index);
          continue;
        }

        const { buildRollLayoutPdfInBrowser, FillerFileLoadError } = await import(
          "@/lib/largeFormat/buildRollLayoutPdfClient"
        );
        const pdfBytes = await buildRollLayoutPdfInBrowser({
          printableWidthCm,
          totalAlongCm: part.heightCm,
          placements,
          tiles: partTiles,
          fileNamesById,
          borderCmByTileId,
          eyeletMarksByTileId,
          fillers: partFillers.map((f) => ({
            tileId: f.tileId,
            designId: f.designId,
            title: f.label,
            fileName: fillers.designById.get(f.designId)!.fileName,
          })),
        }).catch((err: unknown) => {
          throw err instanceof FillerFileLoadError ? new Error(t.lfFillers.fileFailed(err.title)) : err;
        });
        const fileName = buildRollLayoutPdfFileName(rollLabel, orderNumbers, new Date(), partInfo);
        const blob = new Blob([Uint8Array.from(pdfBytes)], { type: "application/pdf" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = fileName;
        anchor.click();
        URL.revokeObjectURL(url);
        downloaded.push(index);
      }
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : wb.layoutPdfError);
    } finally {
      if (downloaded.length > 0) fillers.markDownloaded(downloaded);
      setPdfLoading(false);
      setPdfProgress(null);
      setBusyPart(null);
    }
    if (downloaded.length > 0) {
      // The order lines on the downloaded parts (a line on several parts moves with the first one downloaded;
      // a cut frame stands for the lines on it; own filler pictures are no order lines).
      const lineIds = rollLayoutLineIds(
        downloaded.flatMap((i) => layoutParts[i]!.placements.map((p) => p.tileId)),
        cutFrames.plan
          ? {
              prefix: CUT_FRAME_TILE_PREFIX,
              lineIdsByFrame: new Map(cutFrames.plan.frames.map((f) => [f.index, f.orderLineIds])),
            }
          : null,
      );
      await printing.markDownloaded(filteredLines.filter((l) => lineIds.has(l.orderLineId)));
    }
  };

  const handleDownloadPdf = () => {
    setBusyPart("all");
    void downloadParts(layoutParts.map((_, i) => i));
  };

  const handleDownloadPart = (index: number) => {
    setBusyPart(index);
    void downloadParts([index]);
  };

  // ── Confirm print: move stock attribution onto the actually used roll ─────
  const canConfirmRoll =
    rollChoice !== null &&
    selectedRoll !== null &&
    tiles.length > 0 &&
    result.unplacedTileIds.length === 0;

  const handleConfirmRoll = useCallback(async () => {
    if (confirmInFlightRef.current) return;
    if (!canConfirmRoll || !selectedRoll) return;
    confirmInFlightRef.current = true;
    setConfirmError(null);
    setConfirmMessage(null);
    setConfirmBusy(true);
    try {
      const res = await fetch("/api/workshop-board/confirm-roll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetMaterialId: selectedRoll.materialId,
          orderLineIds: [...selectedLineIds],
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(data?.error ?? wb.layoutConfirmRollError);
      }
      const data = (await res.json()) as {
        movedCount: number;
        skippedCount: number;
        targetStockAfterLm: number | null;
        negativeStock: boolean;
      };
      let message = wb.layoutConfirmRollDone(data.movedCount, data.skippedCount);
      if (data.negativeStock) {
        message += ` ${wb.layoutConfirmRollNegativeStock(selectedRoll.name)}`;
      }
      setConfirmMessage(message);
      if (data.movedCount > 0) onStockChanged?.();
    } catch (err) {
      setConfirmError(
        err instanceof Error ? err.message : wb.layoutConfirmRollError,
      );
    } finally {
      confirmInFlightRef.current = false;
      setConfirmBusy(false);
    }
  }, [
    canConfirmRoll,
    selectedRoll,
    selectedLineIds,
    onStockChanged,
    wb,
  ]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={wb.layoutModalTitle(group.label)}
    >
      <div className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-black/10">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-gray-100 px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-gray-900 truncate">
              {wb.layoutModalTitle(group.label)}
            </h2>
            <div className="mt-1 flex flex-wrap gap-3 text-[12px] text-gray-500">
              {printableWidthCm > 0 && (
                <span>{wb.layoutPrintableWidth(printableWidthCm)}</span>
              )}
              <span>{wb.layoutGap(GROUP_TILE_PACK_DEFAULT_GAP_CM)}</span>
              <span>{wb.layoutTilesCount(tiles.length)}</span>
              {layoutBorderCm > 0 && (
                <span className="font-medium text-sky-600">
                  {wb.layoutWhiteBorder(layoutBorderCm)}
                </span>
              )}
              {mirrorEdgePieces > 0 && (
                <span className="font-medium text-emerald-600">
                  {wb.layoutGalleryWrap(layoutGalleryWrapCm)}
                </span>
              )}
              {whiteEdgePieces > 0 && (
                <span className="font-medium text-gray-900" data-testid="lf-layout-white-edge">
                  {t.canvasEdge.layoutWhite(layoutGalleryWrapCm, whiteEdgePieces)}
                </span>
              )}
              {cutFrames.cutLineIds.length > 0 && !cutFrames.ready && !cutFrames.error && (
                <span className="font-medium text-sky-600">{wb.cutLayout.framesLoading}</span>
              )}
              {cutFrames.error && <span className="font-medium text-red-600">{cutFrames.error}</span>}
              {heldCount > 0 && (
                <span data-testid="lf-planner-held-for-layout">{t.layoutIssue.heldInLayout(heldCount)}</span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
            aria-label={wb.layoutClose}
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-6 lg:flex-row">
          {/* SVG preview */}
          <div className="min-w-0 flex-1">
            {tiles.length === 0 ? (
              <div className="flex h-32 items-center justify-center rounded-lg border border-dashed border-gray-200 text-sm text-gray-400">
                {lfLines.length > 0
                  ? wb.layoutNoLinesSelected
                  : "Нет макетов для раскладки"}
              </div>
            ) : (
              <LayoutSvgPreview
                result={result}
                tiles={tiles}
                rollWidthCm={rollWidthCm}
                orientationPins={orientationPins}
                onTileClick={handleTileOrientClick}
                rotateHint={wb.layoutRotateHint}
                whiteEdgeLabel={t.canvasEdge.whiteBadge}
                stretchByTileId={stretch.byTileId}
                stretchTileText={wb.layoutStretchTile}
                overlay={(geometry) => (
                  <FillerTiles fillers={fillers} {...geometry} onSelect={setFillerTileId} />
                )}
              />
            )}
          </div>

          {/* Metrics panel */}
          <div className="flex w-full shrink-0 flex-col gap-3 lg:w-72">
            {lfLines.length > 0 && (
              <LineSelectionPanel
                lines={lfLines}
                selectedLineIds={selectedLineIds}
                orderColorMap={orderColorMap}
                onToggle={toggleLine}
                onSelectAll={selectAllLines}
                onDeselectAll={deselectAllLines}
                stretchByLineId={stretch.byLineId}
              />
            )}
            <ArtworkStretchPanel stretch={stretch} lines={lfLines} fileNamesById={fileNamesById} />
            <CanvasEdgePanel
              lines={lfLines}
              busyLineId={canvasEdges.busyLineId}
              error={canvasEdges.error}
              onSetEdge={canvasEdges.setEdge}
            />
            {cutFrames.plan && cutFrames.plan.frames.length > 0 && (
              <CutFilesPanel
                plan={cutFrames.plan}
                cutLineIds={cutFrames.cutLineIds}
                placements={result.placements}
                c={wb.cutLayout}
              />
            )}
            {rollChoice && (
              <div className="rounded-xl border border-gray-100 bg-gray-50 p-3">
                <p className="pb-2 text-[12px] font-semibold text-gray-700">
                  {wb.layoutRollPickerTitle}
                </p>
                <div className="space-y-1.5" role="radiogroup" aria-label={wb.layoutRollPickerTitle}>
                  {rollChoice.evaluations.map((ev) => {
                    const isSelected =
                      ev.option.materialId === selectedRoll?.materialId;
                    const isBest = rollChoice.best === ev;
                    const disabled = !ev.fits && !isSelected;
                    return (
                      <button
                        key={ev.option.materialId}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => setUserRollMaterialId(ev.option.materialId)}
                        disabled={disabled}
                        className={
                          "block w-full rounded-lg border px-2.5 py-2 text-left transition-colors " +
                          (isSelected
                            ? "border-sky-400 bg-white ring-1 ring-sky-300"
                            : disabled
                              ? "cursor-not-allowed border-gray-200 bg-gray-100 opacity-60"
                              : "border-gray-200 bg-white hover:border-sky-300 hover:bg-sky-50")
                        }
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span
                            className="min-w-0 truncate text-[12px] font-medium text-gray-800"
                            title={ev.option.name}
                          >
                            {ev.option.name}
                          </span>
                          {isBest && ev.fits && (
                            <span className="shrink-0 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-emerald-700">
                              {wb.layoutRollBest}
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 block text-[11px] tabular-nums text-gray-500">
                          {ev.fits
                            ? wb.layoutRollCost(ev.linearMeters, ev.costMdl)
                            : wb.layoutRollDoesNotFit}
                        </span>
                        {isBest && ev.fits && bestSavingsMdl > 0 && (
                          <span className="mt-0.5 block text-[11px] font-medium text-emerald-700">
                            {wb.layoutRollSavings(bestSavingsMdl)}
                          </span>
                        )}
                        {ev.fits && !ev.enoughStock && (
                          <span className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-amber-700">
                            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />
                            {wb.layoutRollLowStock(ev.option.stockLinearMeters)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <FillersPanel fillers={fillers} disabled={!canDownloadPdf || pdfLoading} />
            {materialBorderCm > 0 && (
              <label className="flex cursor-pointer select-none items-center gap-2 rounded-xl border border-gray-100 bg-gray-50 px-4 py-3">
                <input
                  type="checkbox"
                  checked={includeBorder}
                  onChange={(e) => setIncludeBorder(e.target.checked)}
                  className="h-4 w-4 shrink-0 cursor-pointer rounded border-gray-300 accent-sky-600"
                />
                <span className="text-[12px] text-gray-700">
                  {wb.layoutIncludeBorder(materialBorderCm)}
                </span>
              </label>
            )}
            <BannerEyeletsPanel lines={filteredLines} tiles={tiles} placements={result.placements} turnedByTileId={stretch.turnedByTileId} />
            {orientationPins.size > 0 && (
              <button
                type="button"
                onClick={resetOrientationPins}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-[12px] font-medium text-gray-700 hover:bg-gray-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                {wb.layoutResetPins}
              </button>
            )}
            <div className="rounded-xl border border-gray-100 bg-gray-50 p-4 space-y-3">
              <MetricRow
                label={wb.layoutCurrentLength(currentM)}
                highlight={false}
              />
              <MetricRow
                label={wb.layoutNaiveLength(naiveM)}
                highlight={false}
              />
              {savedM > 0 && (
                <MetricRow
                  label={wb.layoutSaved(savedM, savedPct)}
                  highlight
                />
              )}
            </div>

            {/* Unplaced tiles warning */}
            {result.unplacedTileIds.length > 0 && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[12px] text-amber-700">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>{wb.layoutUnplaced(result.unplacedTileIds.length)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-col gap-2 border-t border-gray-100 px-6 py-3">
          {pdfError && (
            <p className="text-[12px] text-red-600" role="alert">
              {pdfError}
            </p>
          )}
          <ArtworkStretchReminder stretch={stretch} />
          {whiteEdgeAskCount > 0 && (
            <p className="text-[12px] font-medium text-amber-700" data-testid="lf-layout-white-edge-reminder">
              {t.canvasEdge.layoutReminder(whiteEdgeAskCount)}
            </p>
          )}
          {partCount > 1 && (
            <p className="text-[12px] font-medium text-amber-700" data-testid="lf-layout-parts-notice">
              {wb.layoutPartsNotice(partCount)}
              {pdfProgress && busyPart !== "all" ? ` · ${pdfProgress}` : ""}
            </p>
          )}
          {confirmError && (
            <p className="text-[12px] text-red-600" role="alert">
              {confirmError}
            </p>
          )}
          {confirmMessage && (
            <p className="text-[12px] font-medium text-emerald-700" role="status">
              {confirmMessage}
            </p>
          )}
          <DownloadMovedNotice moved={printing.moved} />
          <div className="flex flex-wrap items-center justify-end gap-2">
            {rollChoice && (
              <Button
                type="button"
                variant="outline"
                onClick={handleConfirmRoll}
                className="disabled:pointer-events-auto disabled:cursor-not-allowed"
                disabled={!canConfirmRoll || confirmBusy}
                title={
                  tiles.length === 0
                    ? wb.layoutNoLinesSelected
                    : result.unplacedTileIds.length > 0
                      ? wb.layoutPdfUnplacedBlocked
                      : undefined
                }
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden />
                {confirmBusy ? wb.layoutConfirmRollBusy : wb.layoutConfirmRollCta}
              </Button>
            )}
{partCount > 1 &&
              layoutParts.map((part, i) => (
                <Button
                  key={i}
                  type="button"
                  variant="outline"
                  data-testid={`lf-layout-part-${i + 1}`}
                  onClick={() => handleDownloadPart(i)}
                  className="disabled:pointer-events-auto disabled:cursor-not-allowed"
                  disabled={!canDownloadPdf || pdfLoading}
                >
                  <Download className="h-4 w-4" aria-hidden />
                  {wb.layoutPartDownload(i + 1, partCount, part.heightCm / 100)}
                </Button>
              ))}
            <Button
              type="button"
              data-testid="lf-layout-download"
              onClick={handleDownloadPdf}
              className="disabled:pointer-events-auto disabled:cursor-not-allowed"
              disabled={!canDownloadPdf || pdfLoading}
              title={
                tiles.length === 0
                  ? wb.layoutNoLinesSelected
                  : result.unplacedTileIds.length > 0
                    ? wb.layoutPdfUnplacedBlocked
                    : undefined
              }
            >
              <Download className="h-4 w-4" aria-hidden />
              {busyPart === "all" && pdfProgress
                ? pdfProgress
                : pdfLoading && busyPart === "all"
                  ? wb.layoutGeneratingPdf
                  : partCount > 1
                    ? wb.layoutPartsDownloadAll
                    : wb.layoutDownloadPdf}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
            >
              {wb.layoutClose}
            </Button>
          </div>
        </div>
      </div>
      {fillerTileId && (
        <FillerTileDialog key={fillerTileId} fillers={fillers} tileId={fillerTileId} onClose={() => setFillerTileId(null)} />
      )}
    </div>
  );
}

// ─── Small metric row ─────────────────────────────────────────────────────────

export function MetricRow({ label, highlight }: { label: string; highlight: boolean }) {
  return (
    <p
      className={
        highlight
          ? "text-[13px] font-semibold text-emerald-700"
          : "text-[12px] text-gray-600"
      }
    >
      {label}
    </p>
  );
}
