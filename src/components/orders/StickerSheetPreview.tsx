import type { ReactElement } from "react";
import {
  FRAME_NUMBER_BASELINE_MM,
  MARK_CIRCLE_DIAMETER_MM,
  MARK_SQUARE_MM,
  markCentresMm,
} from "@/lib/cutContour/marks";
import { stickerCornerRadiusMm, type StickerSheetPreviewData } from "@/lib/stickerSheet/stickerSheet";

/**
 * Sticker sheet to scale: the sheet, the 4 CameraCut marks where the PRINT
 * pdf puts them (yellow 9 mm square under a black Ø5 mm circle, centres
 * 10 mm from the edges) with the sheet number bottom-centre, and the sticker
 * grid with its real shapes, margins and gap — cells kept clear of the marks
 * stay empty. Optional artwork fills every sticker (turned like on the
 * sheet, postcards as their sheet raster turns them); `cutPathD`
 * (piece-local mm) draws the traced cut line.
 * `artPlaced`: the artwork and cut line are already in the slot's own
 * orientation (Purcell postcards: one card as the sheet places it), drawn
 * without a turn, and the cut line is drawn for any shape.
 */
export function StickerSheetPreview({
  data,
  imageUrl,
  cutPathD,
  className,
  maxHeightPx = 180,
  fillColor = "#ecfccb",
  cellArt,
  artPlaced = false,
}: {
  data: StickerSheetPreviewData;
  imageUrl?: string | null;
  /** Traced cut line of one sticker, SVG `d` in its own mm (artwork orientation). */
  cutPathD?: string | null;
  /** «Пакет файлов»: the artwork / cut line of the sticker at page index `i` (overrides the single one; null = empty cell). */
  cellArt?: (index: number) => { imageUrl: string | null; cutPathD: string | null } | null;
  className?: string;
  maxHeightPx?: number;
  /** Piece fill without artwork (postcards use their own tint). */
  fillColor?: string;
  /** Artwork / cut line given in the slot's orientation (no turn); the cut line is drawn for any shape. */
  artPlaced?: boolean;
}): ReactElement {
  // Work in millimetres.
  const W = data.sheetWidthCm * 10;
  const H = data.sheetHeightCm * 10;
  const margin = Math.max(0, data.marginMm);
  const slotW = data.slotWidthCm * 10;
  const slotH = data.slotHeightCm * 10;
  const gap = data.gapCm * 10;
  const x0 = data.marginXCm * 10;
  const y0 = data.marginYCm * 10;
  const rotated = data.rotated === true && !artPlaced;
  // Sticker as ordered (artwork orientation).
  const artW = rotated ? slotH : slotW;
  const artH = rotated ? slotW : slotH;
  const skipped = new Set(data.skippedCells ?? []);
  const clipId = `sticker-clip-${data.shape}-${Math.round(slotW * 10)}-${Math.round(slotH * 10)}`;
  const radius =
    data.shape === "rounded"
      ? stickerCornerRadiusMm(slotW, slotH)
      : data.shape === "contour" && !cutPathD && !imageUrl
        ? Math.min(slotW, slotH) * 0.3
        : 0;
  const stroke = data.cut ? "#e11d48" : "#9ca3af";
  // Contour without a traced line: the artwork's own transparency shows the shape.
  const clipArt = data.shape !== "contour";

  const cells: Array<{ key: string; x: number; y: number; index: number }> = [];
  if (data.pagePlacements && data.pagePlacements.length > 0) {
    data.pagePlacements.forEach((p, i) => cells.push({ key: `p${i}`, x: p.xMm, y: p.yMm, index: i }));
  } else {
    for (let r = 0; r < data.rows; r++) {
      for (let c = 0; c < data.columns; c++) {
        if (skipped.has(r * data.columns + c)) continue;
        cells.push({ key: `${r}-${c}`, x: x0 + c * (slotW + gap), y: y0 + r * (slotH + gap), index: cells.length });
      }
    }
  }
  const halves = data.format === "A4+" && data.halves !== false;
  const kayma = Math.max(0, data.kaymaMm ?? 0);

  const slotShape = (x: number, y: number, props: Record<string, unknown>) =>
    data.shape === "circle" ? (
      <ellipse cx={x + slotW / 2} cy={y + slotH / 2} rx={slotW / 2} ry={slotH / 2} {...props} />
    ) : (
      <rect x={x} y={y} width={slotW} height={slotH} rx={radius} {...props} />
    );
  // Artwork (u, v) → sheet: turned 90° clockwise when the grid is rotated; postcards counter-clockwise, as printed.
  const artTransform = (x: number, y: number) =>
    !rotated
      ? `translate(${x} ${y})`
      : data.turnCounterClockwise
        ? `translate(${x} ${y + slotH}) rotate(-90)`
        : `translate(${x + slotW} ${y}) rotate(90)`;

  const shapes = cells.map(({ key, x, y, index }) => {
    const art = cellArt ? cellArt(index) : { imageUrl: imageUrl ?? null, cutPathD: cutPathD ?? null };
    if (!art) return null;
    return <g key={key}>{cellShape(key, x, y, art.imageUrl, art.cutPathD)}</g>;
  });

  function cellShape(key: string, x: number, y: number, imageUrl: string | null, cutPathD: string | null): ReactElement {
    const traced = (data.shape === "contour" || artPlaced) && !!cutPathD;
    return (
    <>
      {imageUrl ? (
        <g clipPath={clipArt ? `url(#${clipId}-${key})` : undefined}>
          <image
            href={imageUrl}
            x={0}
            y={0}
            width={artW}
            height={artH}
            preserveAspectRatio="none"
            transform={artTransform(x, y)}
          />
        </g>
      ) : null}
      {traced ? (
        <path
          d={cutPathD!}
          transform={artTransform(x, y)}
          fill={imageUrl ? "none" : fillColor}
          stroke={stroke}
          strokeWidth={0.6}
          vectorEffect="non-scaling-stroke"
        />
      ) : data.shape === "contour" && imageUrl ? (
        <rect x={x} y={y} width={slotW} height={slotH} fill="none" stroke="#d1d5db" strokeWidth={0.4} strokeDasharray="2 2" />
      ) : (
        slotShape(x, y, { fill: imageUrl ? "none" : fillColor, stroke, strokeWidth: 0.6 })
      )}
      {kayma > 0 && !traced ? (
        // «Одним контуром»: the cut runs outside the artwork by the kayma.
        <rect
          x={x - kayma}
          y={y - kayma}
          width={slotW + 2 * kayma}
          height={slotH + 2 * kayma}
          rx={kayma}
          fill="none"
          stroke={stroke}
          strokeWidth={0.6}
          strokeDasharray="2 1.5"
        />
      ) : null}
    </>
    );
  }

  const clips =
    (imageUrl || cellArt) && clipArt
      ? cells.map(({ key, x, y }) => (
          <clipPath key={key} id={`${clipId}-${key}`}>
            {slotShape(x, y, {})}
          </clipPath>
        ))
      : [];

  const half = MARK_SQUARE_MM / 2;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={className}
      style={{ maxHeight: maxHeightPx, height: maxHeightPx, width: "auto" }}
      role="img"
      aria-label={`${data.format}: ${cells.length}`}
    >
      {clips.length > 0 ? <defs>{clips}</defs> : null}
      <rect x={0} y={0} width={W} height={H} fill="#ffffff" stroke="#6b7280" strokeWidth={1} />
      {margin > 0 ? (
        <rect
          x={margin}
          y={margin}
          width={W - 2 * margin}
          height={H - 2 * margin}
          fill="none"
          stroke="#d1d5db"
          strokeWidth={0.5}
          strokeDasharray="3 3"
        />
      ) : null}
      {shapes}
      {halves ? (
        // A4+: two sheets per A3 page, cut apart on the middle line.
        <line x1={0} y1={H / 2} x2={W} y2={H / 2} stroke="#9ca3af" strokeWidth={0.6} strokeDasharray="4 3" />
      ) : null}
      {margin > 0 && data.cut
        ? markCentresMm(W, H).map((c, i) => (
            <g key={i}>
              <rect x={c.x - half} y={c.y - half} width={MARK_SQUARE_MM} height={MARK_SQUARE_MM} fill="#facc15" />
              <circle cx={c.x} cy={c.y} r={MARK_CIRCLE_DIAMETER_MM / 2} fill="#111827" />
            </g>
          ))
        : null}
      {margin > 0 && data.cut ? (
        // The sheet number «11669-2 1/10» is printed here.
        <rect x={W / 2 - 10} y={H - FRAME_NUMBER_BASELINE_MM - 2.2} width={20} height={2.6} rx={0.6} fill="#9ca3af" />
      ) : null}
    </svg>
  );
}
