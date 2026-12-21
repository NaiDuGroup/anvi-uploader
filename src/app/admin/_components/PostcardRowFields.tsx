"use client";

import type { ReactElement } from "react";
import { useEffect, useId, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { AdminSheetPaperJson } from "@/lib/businessCard/toAdminSheetPaperJson";
import type { BusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import {
  POSTCARD_BLEED_CM,
  POSTCARD_LAMINATIONS,
  POSTCARD_MAX_CREASE_LINES,
  POSTCARD_PURPOSES,
  POSTCARD_SHEET_FORMATS,
  POSTCARD_SHEET_FORMAT_SPECS,
  type PostcardLamination,
  type PostcardSettings,
  type PostcardSheetFormat,
  postcardSheetPreview,
} from "@/lib/postcard/postcard";
import { isPostcardCalendar, type PostcardAssemblyFacts } from "@/lib/postcard/postcardPack";
import type { PostcardDraft } from "@/lib/postcard/postcardDraft";
import { useLocalFileMeta } from "@/lib/files/useLocalFileMeta";
import { StickerSheetPreview } from "@/components/orders/StickerSheetPreview";
import type { SheetLinePricing } from "@/lib/sheetProduct/sheetPrice";
import { SheetPriceBlock } from "./SheetPriceBlock";

export interface PostcardRowPricing {
  sheetsUsed: number;
  /** 0 = the paper has no price. */
  pricePerSheetMdl: number;
  totalSellPriceMdl: number;
  quantity: number;
  /** What the calculated price consists of (absent while the stored sold price is shown). */
  sheetPricing?: SheetLinePricing | null;
  /** A3+-only paper without a two-side price. */
  twoSidesRateFallback?: boolean;
}

function Toggle<T extends string | number | boolean>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
}): ReactElement {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map(([v, label]) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "rounded-md border px-2 py-1 text-xs font-medium transition-colors",
            value === v
              ? "border-gold bg-amber-50 text-amber-950"
              : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Check({ checked, label, onChange }: { checked: boolean; label: string; onChange: (v: boolean) => void }): ReactElement {
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-gray-800">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-3.5 w-3.5 rounded border-gray-300 accent-amber-600"
      />
      {label}
    </label>
  );
}

const Label = ({ children }: { children: string }) => (
  <label className="mb-1 block text-[11px] font-medium text-gray-600">{children}</label>
);

/** What is printed — shown above paper / size / sides. */
export function PostcardPurposeFields({
  draft,
  onChange,
  t,
}: {
  draft: PostcardDraft;
  onChange: (next: PostcardDraft) => void;
  t: TranslationDictionary;
}): ReactElement {
  const p = t.admin.postcard;
  return (
    <div className="max-w-md py-0.5 text-sm">
      <Label>{p.purposeLabel}</Label>
      <Toggle
        value={draft.purpose}
        options={POSTCARD_PURPOSES.map((id) => [id, p.purposes[id]] as const)}
        onChange={(purpose) => onChange({ ...draft, purpose })}
      />
    </div>
  );
}

/**
 * «Доп. работы»: creasing, rounded corners, «лист целиком» (with its sheet).
 * Folded away until one of them is set — also from outside the form (a folded
 * A5 is creased, a stored line).
 */
function ExtraWork({
  draft,
  a3Only,
  hideWholeSheet,
  set,
  t,
}: {
  draft: PostcardDraft;
  a3Only: boolean;
  hideWholeSheet: boolean;
  set: (patch: Partial<PostcardDraft>) => void;
  t: TranslationDictionary;
}): ReactElement {
  const p = t.admin.postcard;
  const used = draft.creaseLines > 0 || draft.roundedCorners || draft.wholeSheet;
  const [open, setOpen] = useState(used);
  const [wasUsed, setWasUsed] = useState(used);
  if (used !== wasUsed) {
    setWasUsed(used);
    if (used) setOpen(true);
  }
  const panelId = useId();
  return (
    <div className="rounded-md border border-gray-200">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left text-xs font-medium text-gray-700"
        data-testid="extra-work-toggle"
      >
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-gray-500 transition-transform", !open && "-rotate-90")} aria-hidden />
        {p.extraWork}
        {used && !open ? <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden /> : null}
      </button>
      {open ? (
        <div id={panelId} className="space-y-2 border-t border-gray-100 p-2">
          <div>
            <Label>{p.creaseLabel}</Label>
            <Toggle
              value={draft.creaseLines}
              options={Array.from({ length: POSTCARD_MAX_CREASE_LINES + 1 }, (_, n) => [n, String(n)] as const)}
              onChange={(creaseLines) => set({ creaseLines })}
            />
          </div>
          {draft.wholeSheet ? null : (
            <Check checked={draft.roundedCorners} label={p.roundedCorners} onChange={(roundedCorners) => set({ roundedCorners })} />
          )}
          {hideWholeSheet ? null : (
            <div>
              <Check checked={draft.wholeSheet} label={p.wholeSheet} onChange={(wholeSheet) => set({ wholeSheet })} />
              {draft.wholeSheet ? (
                <div className="mt-1 space-y-1">
                  <p className="text-[10px] text-gray-500">{p.wholeSheetHint}</p>
                  <Label>{p.wholeSheetFormat}</Label>
                  <Toggle
                    value={a3Only ? "A3+" : draft.format}
                    options={POSTCARD_SHEET_FORMATS.filter((f) => !a3Only || f === "A3+").map(
                      (f) =>
                        [f, `${f} ${POSTCARD_SHEET_FORMAT_SPECS[f].widthCm * 10}×${POSTCARD_SHEET_FORMAT_SPECS[f].heightCm * 10}`] as const,
                    )}
                    onChange={(format) => set({ format })}
                  />
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Lamination, «Доп. работы» and the price of a postcard row. The sheet is not
 * asked: the price picks the cheaper of A4+ / A3+ (`sheetPrice.ts`). The staff
 * see it in the price line and in the small to-scale preview.
 */
export function PostcardFinishingFields({
  draft,
  format,
  layout,
  pricing,
  paper,
  settings,
  artworkFile,
  onChange,
  t,
  dealerView = false,
  manualTotalMdl = null,
  isPack = false,
  sizeMissing = false,
  books = null,
}: {
  draft: PostcardDraft;
  /** Sheet the row prints on. */
  format: PostcardSheetFormat;
  layout: BusinessCardSheetLayout | null;
  pricing: PostcardRowPricing | null;
  paper: AdminSheetPaperJson | null;
  settings: PostcardSettings;
  artworkFile?: File | null;
  onChange: (next: PostcardDraft) => void;
  t: TranslationDictionary;
  dealerView?: boolean;
  manualTotalMdl?: number | null;
  /** «Пакет файлов» shows its own sheets, and is never a whole sheet. */
  isPack?: boolean;
  /** The finished size is not typed yet. */
  sizeMissing?: boolean;
  /** «Собрать в календарь / блок»: priced per calendar, not per page. */
  books?: PostcardAssemblyFacts | null;
}): ReactElement {
  const p = t.admin.postcard;
  const artUrl = useMemo(
    () => (artworkFile && artworkFile.type.startsWith("image/") ? URL.createObjectURL(artworkFile) : null),
    [artworkFile],
  );
  useEffect(() => () => {
    if (artUrl) URL.revokeObjectURL(artUrl);
  }, [artUrl]);
  // Upright pixels (EXIF applied): the preview turns the picture as the sheet will.
  const artMeta = useLocalFileMeta(artUrl ? artworkFile : null);
  const artPx =
    artMeta?.pixelWidth && artMeta.pixelHeight ? { widthPx: artMeta.pixelWidth, heightPx: artMeta.pixelHeight } : null;

  const set = (patch: Partial<PostcardDraft>) => onChange({ ...draft, ...patch });
  // A3+-only paper (textured, 32×45): always A3+, stock counted in A3+ sheets.
  const a3Only = paper?.a3Native === true;
  const fits = layout != null && layout.cardsPerSheet > 0;

  return (
    <div className="max-w-md space-y-2 py-0.5 text-sm">
      {a3Only ? <p className="text-[10px] font-medium text-amber-800">{p.a3OnlyHint}</p> : null}
      <LaminationToggle value={draft.lamination} onChange={(lamination) => set({ lamination })} t={t} />
      <ExtraWork draft={draft} a3Only={a3Only} hideWholeSheet={isPack} set={set} t={t} />

      {!fits ? (
        <p className="rounded-lg border border-gray-100 bg-gray-50/80 p-2 text-[11px] font-medium text-amber-800">
          {sizeMissing ? t.postcardPack.sizeMissing : p.doesNotFit}
        </p>
      ) : pricing ? (
        <SheetPriceBlock
          totalMdl={pricing.totalSellPriceMdl}
          priced={pricing.pricePerSheetMdl > 0}
          quantity={pricing.quantity}
          pricing={pricing.sheetPricing}
          sheets={{ count: pricing.sheetsUsed, format }}
          manualTotalMdl={manualTotalMdl}
          dealerView={dealerView}
          perPiece={!draft.wholeSheet}
          perBook={books && { count: books.books * books.titles, text: (mdl) => t.postcardPack.assembly.perBook(mdl, isPostcardCalendar(books)) }}
          stock={
            paper
              ? {
                  have: paper.stockSheets,
                  need: pricing.sheetsUsed * (a3Only ? 1 : POSTCARD_SHEET_FORMAT_SPECS[format].a4Equivalent),
                  unit: a3Only ? "A3+" : "A4+",
                }
              : null
          }
          note={pricing.twoSidesRateFallback ? <p className="text-[10px] font-medium text-amber-800">{p.twoSidesFallback}</p> : null}
          preview={
            isPack ? null : (
              <StickerSheetPreview
                data={postcardSheetPreview({
                  format,
                  // The grid's footprint is trim + bleed (turned with the grid).
                  trimWidthCm: (layout.rotated ? layout.slotHeightCm : layout.slotWidthCm) - 2 * POSTCARD_BLEED_CM,
                  trimHeightCm: (layout.rotated ? layout.slotWidthCm : layout.slotHeightCm) - 2 * POSTCARD_BLEED_CM,
                  wholeSheet: draft.wholeSheet,
                  // Guillotine / Purcell is the workshop's choice on the board, not the order's.
                  figuredCut: false,
                  roundedCorners: draft.roundedCorners,
                  layout,
                  settings,
                  artwork: artPx,
                })}
                imageUrl={artUrl}
                fillColor="#ffe4e6"
                maxHeightPx={140}
                className="shrink-0"
              />
            )
          }
          t={t}
        />
      ) : null}
    </div>
  );
}

function LaminationToggle({
  value,
  onChange,
  t,
}: {
  value: PostcardLamination;
  onChange: (next: PostcardLamination) => void;
  t: TranslationDictionary;
}): ReactElement {
  const p = t.admin.postcard;
  return (
    <div>
      <Label>{p.laminationLabel}</Label>
      <Toggle
        value={value}
        options={POSTCARD_LAMINATIONS.map(
          (l) => [l, l === "gloss" ? p.laminationGloss : l === "matte" ? p.laminationMatte : p.laminationNone] as const,
        )}
        onChange={onChange}
      />
    </div>
  );
}

/** Flyers: the same lamination, per printed sheet at the postcard rates (owner 2026-12-15). */
export function FlyerLaminationField(props: {
  value: PostcardLamination;
  onChange: (next: PostcardLamination) => void;
  t: TranslationDictionary;
}): ReactElement {
  return (
    <div className="max-w-md py-0.5 text-sm">
      <LaminationToggle {...props} />
    </div>
  );
}
