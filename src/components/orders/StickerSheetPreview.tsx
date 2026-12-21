"use client";

import { useEffect, useState, type ReactElement } from "react";
import {
  FRAME_NUMBER_BASELINE_MM,
  MARK_CIRCLE_DIAMETER_MM,
  MARK_SQUARE_MM,
  markCentresMm,
} from "@/lib/cutContour/marks";
import { isCutArtworkSwapped } from "@/lib/sheetProduct/sheetArtworkPlacement";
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
 * Stickers: a picture stored the other way round than the ordered size is
 * turned 90° counter-clockwise into it first, as the PRINT pdf turns it
 * (`isCutArtworkSwapped`) — on a turned grid the two turns cancel. Its pixel
 * size is `artPx`, else read from the image itself. Postcards
 * (`turnCounterClockwise` set, true or false) follow their sheet raster's own
 * turn only.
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
  artPx = null,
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
  /** Pixel size of `imageUrl` as seen (EXIF applied), when the caller knows it; else it is read from the image. */
  artPx?: { width: number; height: number } | null;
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

  const arts = cells.map((c) => ({ ...c, art: cellArt ? cellArt(c.index) : { imageUrl: imageUrl ?? null, cutPathD: cutPathD ?? null } }));
  // Stickers: the picture's own pixel size decides the turn into the ordered size, as in the PRINT pdf.
  const swapRule = !artPlaced && data.turnCounterClockwise === undefined;
  const measured = useImagePx(swapRule ? arts.map((a) => a.art?.imageUrl ?? null) : []);
  const pxOf = (url: string): { width: number; height: number } | null =>
    (url === imageUrl && artPx && artPx.width > 0 && artPx.height > 0 ? artPx : null) ?? measured[url] ?? null;
  const swapped = (url: string): boolean => {
    const p = swapRule ? pxOf(url) : null;
    return p != null && isCutArtworkSwapped(p.width, p.height, artW, artH);
  };

  const shapes = arts.map(({ key, x, y, art }) => {
    if (!art) return null;
    return <g key={key}>{cellShape(key, x, y, art.imageUrl, art.cutPathD)}</g>;
  });

  function cellShape(key: string, x: number, y: number, imageUrl: string | null, cutPathD: string | null): ReactElement {
    const traced = (data.shape === "contour" || artPlaced) && !!cutPathD;
    // Stored the other way round: drawn in its own proportions, turned counter-clockwise into the ordered box.
    const turnIn = imageUrl ? swapped(imageUrl) : false;
    return (
    <>
      {imageUrl ? (
        <g clipPath={clipArt ? `url(#${clipId}-${key})` : undefined}>
          <image
            href={imageUrl}
            x={0}
            y={0}
            width={turnIn ? artH : artW}
            height={turnIn ? artW : artH}
            preserveAspectRatio="none"
            transform={turnIn ? `${artTransform(x, y)} translate(0 ${artH}) rotate(-90)` : artTransform(x, y)}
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
      ) : data.shape === "contour" && (imageUrl || data.cutMode === "each") ? (
        // A ready sheet is cut inside, never around: no red line on its edge.
        <rect x={x} y={y} width={slotW} height={slotH} fill={imageUrl ? "none" : fillColor} stroke={imageUrl ? "#d1d5db" : "#9ca3af"} strokeWidth={0.4} strokeDasharray="2 2" />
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

/**
 * Natural pixel size of each image URL (the browser applies EXIF orientation),
 * read once per URL in the browser; empty until the images have loaded.
 */
function useImagePx(urls: readonly (string | null)[]): Record<string, { width: number; height: number }> {
  const [sizes, setSizes] = useState<Record<string, { width: number; height: number }>>({});
  const wanted = [...new Set(urls.filter((u): u is string => !!u))];
  const key = wanted.map((u) => `${u.length}:${u.slice(0, 48)}:${u.slice(-48)}`).join("|");
  useEffect(() => {
    if (typeof Image === "undefined") return;
    let alive = true;
    for (const url of wanted) {
      if (sizes[url]) continue;
      const img = new Image();
      img.onload = () => {
        if (alive && img.naturalWidth > 0 && img.naturalHeight > 0) {
          setSizes((prev) => (prev[url] ? prev : { ...prev, [url]: { width: img.naturalWidth, height: img.naturalHeight } }));
        }
      };
      img.src = url;
    }
    return () => {
      alive = false;
    };
    // `key` stands for `wanted`; `sizes` is read only to skip known URLs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return sizes;
}
