"use client";

import { useMemo, useState, type ReactElement } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { BusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import { POSTCARD_BLEED_CM } from "@/lib/postcard/postcard";
import type { PostcardPackSheet } from "@/lib/postcard/postcardPack";
import type { CardPackDraft, CardPackFile } from "@/lib/postcard/postcardPackDraft";
import { placedSheetArtwork } from "@/lib/sheetProduct/sheetArtworkPlacement";
import { usePackThumbs } from "./packThumbs";

/**
 * The distinct sheets of the pack, one at a time: which design sits in which
 * cell, turned in its slot as the sheet raster turns it. «Оборот» shows the
 * back of the very card in each cell, not the mirrored back of the sheet.
 */
export function PostcardPackSheetPreview({
  draft,
  layout,
  sheets,
  trim,
  t,
}: {
  draft: CardPackDraft;
  layout: BusinessCardSheetLayout;
  sheets: readonly PostcardPackSheet[];
  trim: { widthCm: number; heightCm: number };
  t: TranslationDictionary;
}): ReactElement | null {
  const p = t.postcardPack;
  const [page, setPage] = useState(0);
  const [back, setBack] = useState(false);
  const twoSided = draft.cards.some((c) => c.back != null);
  const showBack = back && twoSided;
  const at = Math.min(page, sheets.length - 1);
  const sheet = sheets[at];
  const cells = useMemo((): (CardPackFile | null)[] => {
    if (!sheet) return [];
    const byKey = new Map(draft.files.map((f) => [f.key, f]));
    return sheet.cells.map((i) => {
      const card = i == null ? null : draft.cards[i];
      const key = card ? (showBack ? card.back : card.front) : null;
      return key ? (byKey.get(key) ?? null) : null;
    });
  }, [sheet, draft, showBack]);
  const wanted = useMemo(() => [...new Set(cells.filter((f): f is CardPackFile => f != null))], [cells]);
  const thumbs = usePackThumbs(wanted);
  if (!sheet) return null;

  const button = "flex h-8 w-8 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-700 hover:border-gray-300 disabled:opacity-40";
  return (
    <div className="flex w-full max-w-xs flex-col items-center gap-2" data-testid="card-pack-preview">
      <svg
        viewBox={`0 0 ${layout.sheetWidthCm} ${layout.sheetHeightCm}`}
        className="h-64 w-auto max-w-full"
        role="img"
        aria-label={`${p.previewTitle}: ${p.sheetOf(at + 1, sheets.length)}`}
      >
        <rect x={0} y={0} width={layout.sheetWidthCm} height={layout.sheetHeightCm} fill="#fff" stroke="#6b7280" strokeWidth={0.1} />
        {layout.placements.map((slot, i) => {
          const file = cells[i] ?? null;
          const thumb = file ? thumbs.get(file.key) : undefined;
          const turn =
            thumb != null &&
            placedSheetArtwork(thumb.width, thumb.height, {
              placement: slot,
              trim,
              bleedCm: POSTCARD_BLEED_CM,
              artworkFit: "fill",
              generatesMissingBleed: true,
            }).turn;
          const empty = sheet.cells[i] == null;
          return (
            <g key={i}>
              <rect
                x={slot.xCm}
                y={slot.yCm}
                width={slot.widthCm}
                height={slot.heightCm}
                fill={empty ? "#f3f4f6" : "#fff"}
                stroke="#9ca3af"
                strokeWidth={0.06}
                strokeDasharray={empty ? "0.3 0.2" : undefined}
              />
              {thumb ? (
                <image
                  href={thumb.url}
                  width={turn ? slot.heightCm : slot.widthCm}
                  height={turn ? slot.widthCm : slot.heightCm}
                  preserveAspectRatio="none"
                  // Counter-clockwise, as printed.
                  transform={turn ? `translate(${slot.xCm} ${slot.yCm + slot.heightCm}) rotate(-90)` : `translate(${slot.xCm} ${slot.yCm})`}
                />
              ) : file ? (
                <text
                  x={slot.xCm + slot.widthCm / 2}
                  y={slot.yCm + slot.heightCm / 2}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={Math.min(1.2, slot.widthCm / 5)}
                  fill="#6b7280"
                >
                  {file.name.slice(0, 12)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-gray-700">
        <button type="button" className={button} aria-label={p.prevSheet} disabled={at === 0} onClick={() => setPage(at - 1)}>
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </button>
        <span className="text-center tabular-nums">
          {p.sheetOf(at + 1, sheets.length)} · {p.sheetTimes(sheet.count)}
          {sheet.group ? <span className="block max-w-48 truncate text-gray-500">{p.setTitle(sheet.group)}</span> : null}
        </span>
        <button
          type="button"
          className={button}
          aria-label={p.nextSheet}
          disabled={at >= sheets.length - 1}
          onClick={() => setPage(at + 1)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden />
        </button>
      </div>
      {twoSided ? (
        <div className="flex gap-1">
          {([false, true] as const).map((side) => (
            <button
              key={String(side)}
              type="button"
              aria-pressed={showBack === side}
              onClick={() => setBack(side)}
              className={cn(
                "rounded-md border px-2 py-1 text-xs font-medium",
                showBack === side ? "border-gold bg-amber-50 text-amber-950" : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
              )}
            >
              {side ? p.previewBack : p.previewFront}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
