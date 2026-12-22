"use client";

import { useMemo, useState, type ReactElement } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { BusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import { POSTCARD_BLEED_CM } from "@/lib/postcard/postcard";
import { POSTCARD_SPIRAL_ZONE_MM, type PostcardPackSheet } from "@/lib/postcard/postcardPack";
import type { CardPackDraft, CardPackFile } from "@/lib/postcard/postcardPackDraft";
import type { PackFileFact } from "@/lib/postcard/postcardPackCheck";
import { fileRealSizeMm } from "@/lib/sheetProduct/wholeSheet";
import { PackCardPicture, packCardPlacement, type PackCardLaying } from "./PackCardPicture";
import { usePackThumbs } from "./packThumbs";

/** Edge of the spiral zone in a slot (sheet cm): `edge` is an edge of the page as read; a turned page lies a quarter turn counter-clockwise. */
export function spiralLine(
  slot: { xCm: number; yCm: number; widthCm: number; heightCm: number },
  edge: "top" | "left",
  turned: boolean,
): { x1: number; y1: number; x2: number; y2: number } {
  const inset = POSTCARD_BLEED_CM + POSTCARD_SPIRAL_ZONE_MM / 10;
  const [left, top, right, bottom] = [slot.xCm, slot.yCm, slot.xCm + slot.widthCm, slot.yCm + slot.heightCm];
  const side = !turned ? edge : edge === "top" ? "left" : "bottom";
  if (side === "top") return { x1: left, y1: top + inset, x2: right, y2: top + inset };
  if (side === "bottom") return { x1: left, y1: bottom - inset, x2: right, y2: bottom - inset };
  return { x1: left + inset, y1: top, x2: left + inset, y2: bottom };
}

/**
 * The distinct sheets of the pack, one at a time: which design sits in which
 * cell, turned in its slot as the sheet raster turns it. «Оборот» shows the
 * back of the very card in each cell, not the mirrored back of the sheet, and
 * loose cards stand there as they are printed: head up or upside down. In a
 * calendar / block every cell says which page of the book it is, and a dashed
 * line shows where the spiral goes (here only, never in the print).
 */
export function PostcardPackSheetPreview({
  draft,
  layout,
  sheets,
  trim,
  factOf,
  t,
}: {
  draft: CardPackDraft;
  layout: BusinessCardSheetLayout;
  sheets: readonly PostcardPackSheet[];
  trim: { widthCm: number; heightCm: number };
  /** What is known of each file: its real size tells a nearly square trim from one with the bleed. */
  factOf?: (f: CardPackFile) => PackFileFact | undefined;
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
  const { assembly } = draft;
  /** Page number of every card in its own book. */
  const pageOf = useMemo(() => {
    const n = new Map<string, number>();
    return draft.cards.map((c) => {
      n.set(c.group, (n.get(c.group) ?? 0) + 1);
      return n.get(c.group)!;
    });
  }, [draft.cards]);
  if (!sheet) return null;
  const laying: PackCardLaying = {
    trim,
    bleedCm: POSTCARD_BLEED_CM,
    exactSize: draft.exactSize === true,
    headUpBacks: draft.headUpBacks === true,
    assembled: assembly != null,
  };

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
          const sizeMm = file ? fileRealSizeMm(factOf?.(file)?.meta) : null;
          const turn = thumb != null && packCardPlacement(thumb, slot, laying, sizeMm).turn;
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
                <PackCardPicture picture={thumb} slot={slot} laying={laying} sizeMm={sizeMm} isBack={showBack} />
              ) : file && !assembly ? (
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
              {!assembly && !empty ? (
                // The cut.
                <rect
                  x={slot.xCm + POSTCARD_BLEED_CM}
                  y={slot.yCm + POSTCARD_BLEED_CM}
                  width={slot.widthCm - 2 * POSTCARD_BLEED_CM}
                  height={slot.heightCm - 2 * POSTCARD_BLEED_CM}
                  fill="none"
                  stroke="#0284c7"
                  strokeWidth={0.05}
                  strokeDasharray="0.3 0.2"
                />
              ) : null}
              {assembly && !empty ? (
                <>
                  <text
                    x={slot.xCm + slot.widthCm / 2}
                    y={slot.yCm + slot.heightCm / 2}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fontSize={Math.min(slot.widthCm, slot.heightCm) / 5}
                    fontWeight={700}
                    fill="#111827"
                    stroke="#ffffff"
                    strokeWidth={0.4}
                    paintOrder="stroke"
                  >
                    {pageOf[sheet.cells[i]!]}
                  </text>
                  {assembly.binding === "spiral" ? (
                    // Without a picture yet the page stands in its slot as the grid does. White under red: seen on any picture.
                    <g data-testid="card-pack-spiral-zone">
                      <line {...spiralLine(slot, assembly.edge, thumb ? turn : slot.rotated)} stroke="#ffffff" strokeWidth={0.4} />
                      <line {...spiralLine(slot, assembly.edge, thumb ? turn : slot.rotated)} stroke="#dc2626" strokeWidth={0.22} strokeDasharray="0.7 0.45" />
                    </g>
                  ) : null}
                </>
              ) : null}
            </g>
          );
        })}
      </svg>
      {assembly?.binding === "spiral" ? (
        <p className="flex items-center gap-1.5 text-xs text-gray-600">
          <span className="w-5 border-t border-dashed border-red-600" aria-hidden />
          {p.assembly.spiralZone}
        </p>
      ) : null}
      {assembly ? null : (
        <p className="flex items-center gap-1.5 text-xs text-gray-600">
          <span className="w-5 border-t border-dashed border-sky-600" aria-hidden />
          {p.cutLine}
        </p>
      )}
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
        <div className="flex flex-wrap justify-center gap-1">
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
          {showBack && !assembly ? <p className="basis-full text-center text-xs text-gray-600">{p.previewBackHint}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
