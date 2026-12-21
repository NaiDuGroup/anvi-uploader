"use client";

import { AlertTriangle } from "lucide-react";
import { exactSheetDict } from "@/lib/i18n/puzzles";
import { puzzleSheetCapacity } from "@/lib/puzzle/puzzleSheet";
import {
  FLAT_SHEET_ATTR,
  FLAT_SHEET_FORMATS,
  FLAT_SHEET_SIZES,
  flatSheetCardSpec,
  printFileSizeCm,
  sizeNumbersText,
  type ExactFlatSheetKind,
  type FlatSheetFormat,
  type SizeCm,
} from "@/lib/sublimation/flatSheet";
import { UV_PRINT_HEIGHT_KEY, UV_PRINT_WIDTH_KEY } from "@/lib/uv/uvConstants";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** The puzzle fields of the stock card as typed. */
export interface PuzzleCardDraft {
  blankW: string;
  blankH: string;
  bleedMm: string;
  sheet: FlatSheetFormat;
}

const str = (n: number | null | undefined): string => (n == null ? "" : String(n));

export function puzzleCardDraft(attributes: unknown): PuzzleCardDraft {
  const spec = flatSheetCardSpec(attributes);
  return {
    blankW: str(spec.blank?.widthCm),
    blankH: str(spec.blank?.heightCm),
    bleedMm: str(spec.bleedMm),
    sheet: spec.sheet,
  };
}

const num = (v: string): number => Number.parseFloat(v.replace(",", "."));

/** Blank and bleed as typed, or null while either is incomplete. */
function typedSizes(d: PuzzleCardDraft): { blank: SizeCm; bleedMm: number } | null {
  const w = num(d.blankW);
  const h = num(d.blankH);
  const bleed = d.bleedMm.trim() === "" ? 0 : num(d.bleedMm);
  if (!(w > 0 && h > 0) || !(Number.isFinite(bleed) && bleed >= 0 && bleed <= 50)) return null;
  return { blank: { widthCm: w, heightCm: h }, bleedMm: bleed };
}

/**
 * Writes the puzzle fields into the card attributes: blank, bleed, sheet and —
 * from them — the print file size as the item's print area. An incomplete size
 * leaves the stored sizes as they are.
 */
export function applyPuzzleCard(next: Record<string, unknown>, d: PuzzleCardDraft): void {
  next[FLAT_SHEET_ATTR.sheet] = d.sheet;
  const sizes = typedSizes(d);
  if (!sizes) return;
  const file = printFileSizeCm(sizes.blank, sizes.bleedMm);
  next[FLAT_SHEET_ATTR.blankWidth] = sizes.blank.widthCm;
  next[FLAT_SHEET_ATTR.blankHeight] = sizes.blank.heightCm;
  next[FLAT_SHEET_ATTR.bleedMm] = sizes.bleedMm;
  next[UV_PRINT_WIDTH_KEY] = file.widthCm;
  next[UV_PRINT_HEIGHT_KEY] = file.heightCm;
}

export function puzzleCardDraftChanged(d: PuzzleCardDraft, attributes: unknown): boolean {
  const was = puzzleCardDraft(attributes);
  return d.blankW !== was.blankW || d.blankH !== was.blankH || d.bleedMm !== was.bleedMm || d.sheet !== was.sheet;
}

/** «Пазл: размер и лист» («Ёлочный шар: вставка и лист», «Коврик: размер и лист») on the stock card. Sheet buttons, no native select. */
export function PuzzleCardSection({
  draft,
  onChange,
  disabled,
  dealerPriceMissing,
  kind = "puzzle",
}: {
  draft: PuzzleCardDraft;
  onChange: (d: PuzzleCardDraft) => void;
  disabled: boolean;
  dealerPriceMissing: boolean;
  /** Puzzles (default), Christmas balls or mouse pads: whose words. */
  kind?: ExactFlatSheetKind;
}) {
  const { locale } = useLanguageStore();
  const p = exactSheetDict(kind, locale).stock;
  const sizes = typedSizes(draft);
  const file: SizeCm | null = sizes ? printFileSizeCm(sizes.blank, sizes.bleedMm) : null;
  const unit: string = locale === "ru" ? "см" : "cm";
  const fits: boolean = file == null || puzzleSheetCapacity(file, draft.sheet) > 0;
  const input = "h-7 w-14 rounded-md border border-gray-200 px-1.5 text-center tabular-nums";
  return (
    <div className="mt-2 rounded-lg border border-gray-200 bg-gray-50/60 p-2.5" data-testid="puzzle-card">
      <p className="mb-1.5 font-semibold text-gray-700">{p.title}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium">{p.blankSize}</span>
        <input
          aria-label={`${p.blankSize} — W`}
          inputMode="decimal"
          placeholder="—"
          value={draft.blankW}
          onChange={(e) => onChange({ ...draft, blankW: e.target.value })}
          disabled={disabled}
          className={input}
        />
        <span className="text-gray-400">×</span>
        <input
          aria-label={`${p.blankSize} — H`}
          inputMode="decimal"
          placeholder="—"
          value={draft.blankH}
          onChange={(e) => onChange({ ...draft, blankH: e.target.value })}
          disabled={disabled}
          className={input}
        />
        <span className="text-gray-400">{unit}</span>
        <span className="ml-3 font-medium">{p.bleed}</span>
        <input
          aria-label={p.bleed}
          inputMode="decimal"
          placeholder="0"
          value={draft.bleedMm}
          onChange={(e) => onChange({ ...draft, bleedMm: e.target.value })}
          disabled={disabled}
          className={input}
        />
        <span className="text-gray-400">{p.bleedUnit}</span>
      </div>
      <p className="mt-1 text-[11px] text-gray-600" data-testid="puzzle-card-file">
        {file ? p.fileSize(`${sizeNumbersText(file, locale)} ${unit}`) : p.fileSizeMissing}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="font-medium">{p.sheet}</span>
        <div className="inline-flex overflow-hidden rounded-md border border-gray-200" role="group" aria-label={p.sheet}>
          {FLAT_SHEET_FORMATS.map((f) => {
            const sz = FLAT_SHEET_SIZES[f];
            const on: boolean = draft.sheet === f;
            return (
              <button
                key={f}
                type="button"
                aria-pressed={on}
                data-puzzle-sheet={f}
                disabled={disabled}
                onClick={() => onChange({ ...draft, sheet: f })}
                className={
                  on
                    ? "bg-gray-900 px-2.5 py-1 text-[11px] font-semibold text-white"
                    : "bg-white px-2.5 py-1 text-[11px] text-gray-700 hover:bg-gray-100"
                }
              >
                {sz.label} · {sizeNumbersText(sz, locale)}
              </button>
            );
          })}
        </div>
      </div>
      {!fits && (
        <p className="mt-1 flex items-start gap-1 text-[11px] font-medium text-amber-800" data-testid="puzzle-card-too-big">
          <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
          {p.sheetTooSmall(FLAT_SHEET_SIZES[draft.sheet].label)}
        </p>
      )}
      <p className="mt-0.5 text-[11px] text-gray-400">{p.sheetHint}</p>
      {dealerPriceMissing && <p className="mt-1 text-[11px] text-amber-700">{p.dealerPending}</p>}
    </div>
  );
}
