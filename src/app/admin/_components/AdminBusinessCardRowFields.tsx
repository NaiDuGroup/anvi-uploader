"use client";

import type { WizardReusedFile } from "@/app/admin/_components/library/wizardReuse";
import type { ReactElement, ReactNode } from "react";
import { useMemo } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Upload, X } from "lucide-react";
import type { BusinessCardArtworkCheck } from "@/lib/businessCard/businessCardArtworkCheck";
import {
  MenuSelect,
  type MenuSelectOption,
} from "@/components/ui/MenuSelect";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { Input } from "@/components/ui/input";
import type { AdminSheetPaperJson } from "@/lib/businessCard/toAdminSheetPaperJson";
import type { BusinessCardSides } from "@/lib/businessCard/businessCardConstants";
import {
  sheetPaperDisplayName,
  sheetProductConfig,
  sheetProductPresetLabel,
  type SheetProductPresetId,
  type SheetProductType,
} from "@/lib/sheetProduct/sheetProductConfig";
import type { BusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import type { PrintSizeCm } from "@/lib/files/declaredPrintSize";
import { ArtworkSizeCheckLine } from "@/components/ArtworkSizeCheckLine";
import { BusinessCardSheetPreview } from "./BusinessCardSheetPreview";
import { cn } from "@/lib/utils";

/** Sheet-product fields of a wizard row: the subset of `SlotAssign` we own. */
export interface AdminBusinessCardRowAssign {
  copiesStr: string;
  bcSheetPaperId: string | null;
  bcSides: BusinessCardSides;
  bcPresetId: SheetProductPresetId;
  bcTrimWidthStr: string;
  bcTrimHeightStr: string;
  bcBackFile: File | null;
  /** Reverse already stored on the order; replaced as soon as `bcBackFile` is set. */
  bcBackExistingFile: { id: string; fileName: string } | null;
  /** «Повторить заказ»: reverse reused from storage / the library (no upload). */
  bcBackReuse?: WizardReusedFile | null;
}

export interface AdminBusinessCardRowPricing {
  layout: BusinessCardSheetLayout;
  sheetsUsed: number;
  cardsPerSheet: number;
  pricePerSheetMdl: number;
  /** Retail business cards: the shop's per-card rate; null = billed per sheet side. */
  pricePerCardMdl: number | null;
  totalSellPriceMdl: number;
  /** Run after rounding up to fill whole sheets. */
  quantity: number;
  /** Flyers: lamination per sheet included in the total (0 / absent = none). */
  laminationMdl?: number;
}

/** Bleed check of one artwork face, as far as the wizard has got with it. */
export type BusinessCardArtworkVerdict =
  | { kind: "checking" }
  /** The file could not be decoded — warn, but do not block on a guess. */
  | { kind: "unreadable" }
  | { kind: "checked"; check: BusinessCardArtworkCheck };

export interface AdminBusinessCardRowFieldsProps {
  /** Business cards or flyers: decides sizes, bleed handling and run picks. */
  productType: SheetProductType;
  assign: AdminBusinessCardRowAssign;
  papers: AdminSheetPaperJson[];
  /** Null when the row is not yet priceable (no paper / bad run / no fit). */
  pricing: AdminBusinessCardRowPricing | null;
  /**
   * Cards one sheet holds for the chosen paper and size (0 = not resolvable
   * yet). The run must be a multiple of it, so it drives the quick picks.
   */
  cardsPerSheet: number;
  /**
   * Retail business cards: the shop's packs (100, 200…), offered beside the
   * whole-sheet picks — billed per card, so they need not fill whole sheets.
   */
  packQuantities?: readonly number[];
  /** Re-fit the run to whole sheets once a custom size has been typed in. */
  onCustomSizeCommit: () => void;
  /** Null when there is no artwork for that face yet, or no valid size. */
  frontArtwork: BusinessCardArtworkVerdict | null;
  backArtwork: BusinessCardArtworkVerdict | null;
  onChange: (patch: Partial<AdminBusinessCardRowAssign>) => void;
  t: TranslationDictionary;
  /** Dealer cabinet: hide the paper stock balance. */
  hideStock?: boolean;
  /**
   * Dealer cabinet: a paper without a price per sheet shows «the studio sets
   * the price» instead of 0; staff get a hint to type the line price.
   */
  dealerView?: boolean;
  /** Staff «ручная цена» typed in the row's price field (null = calculated). */
  manualTotalMdl?: number | null;
  /** Postcards: own fields above paper / size (purpose, whole sheet)… */
  before?: ReactNode;
  /** …and below sides (sheet, finishing, own summary and preview). */
  after?: ReactNode;
  /** Whole sheet: no finished size to pick. */
  hideSize?: boolean;
  /** «Пакет файлов»: sides and backs are set design by design in its own table. */
  hideSides?: boolean;
  /**
   * Whole-sheet postcards: the exact size the reverse must have too (`lineArtwork.ts`),
   * checked under its file like the front's.
   */
  backExactSize?: PrintSizeCm | null;
  /** Where stored-file facts come from (the dealer wizard: the cabinet endpoint). */
  metaEndpoint?: string;
  /** The product renders its own run picks, summary and preview (`after`). */
  hideSummary?: boolean;
}

/**
 * Business-card / flyer options for one admin order row: sheet paper, one or two
 * printed sides, the reverse artwork, plus the resulting sheet count, stock
 * balance and layout preview. The run size comes from the row's shared
 * quantity field, so it is not repeated here.
 */
export function AdminBusinessCardRowFields({
  productType,
  assign,
  papers,
  pricing,
  cardsPerSheet,
  packQuantities = [],
  onCustomSizeCommit,
  frontArtwork,
  backArtwork,
  onChange,
  t,
  hideStock = false,
  dealerView = false,
  manualTotalMdl = null,
  before = null,
  after = null,
  hideSize = false,
  hideSides = false,
  hideSummary = false,
  backExactSize = null,
  metaEndpoint,
}: AdminBusinessCardRowFieldsProps): ReactElement {
  const tt = t.admin;
  const tt2 = t.cabinet.newOrder;
  const config = sheetProductConfig(productType);
  const backLabel = productType === "postcard" ? t.upload.fileKindPostcardBack : t.cabinet.newOrder.bcUploadLabelBack;
  const paper = papers.find((p) => p.id === assign.bcSheetPaperId) ?? null;
  /** A fresh upload wins over the stored reverse it is meant to replace. */
  const backArtworkName =
    assign.bcBackFile?.name ?? assign.bcBackExistingFile?.fileName ?? assign.bcBackReuse?.fileName ?? null;

  const paperOptions = useMemo(
    (): MenuSelectOption<string>[] =>
      papers.map((p) => ({
        value: p.id,
        label: `${sheetPaperDisplayName(p)} · ${p.sheetWidthCm}×${p.sheetHeightCm}`,
        description:
          productType === "business_card"
            ? tt.sheetPaperCatalogCardsPerSheet(p.standardCardsPerSheet)
            : undefined,
      })),
    [papers, productType, tt],
  );

  const sizeOptions = useMemo(
    (): MenuSelectOption<SheetProductPresetId>[] => [
      ...config.presets.map((preset) => ({
        value: preset.id,
        label: sheetProductPresetLabel(preset),
      })),
      { value: "custom", label: tt2.bcSizeCustomLabel },
    ],
    [config, tt2],
  );

  if (papers.length === 0) {
    return (
      <p className="max-w-md py-0.5 text-xs text-amber-800">
        {t.cabinet.newOrder.bcNoPapers}
      </p>
    );
  }

  const quantityPresets = [
    ...new Set([
      ...config.sheetPresets.map((sheetCount) => sheetCount * cardsPerSheet),
      ...packQuantities,
    ]),
  ]
    .filter((quantity) => quantity <= config.maxQuantity)
    .sort((x, y) => x - y);
  const stockShort =
    paper != null && pricing != null && paper.stockSheets < pricing.sheetsUsed;
  const parsedCopies = Number.parseInt(assign.copiesStr, 10);
  const typedQuantity = Number.isInteger(parsedCopies) ? parsedCopies : null;

  return (
    <div className="max-w-md space-y-2 py-0.5 text-sm">
      {before}
      <div>
        <label className="mb-1 block text-[11px] font-medium text-gray-600">
          {t.cabinet.newOrder.bcPaperLabel}
        </label>
        <MenuSelect<string>
          className="w-full"
          value={assign.bcSheetPaperId ?? papers[0]!.id}
          options={paperOptions}
          onChange={(bcSheetPaperId) => onChange({ bcSheetPaperId })}
          ariaLabel={t.cabinet.newOrder.bcPaperLabel}
        />
      </div>

      {hideSize ? null : (
      <div>
        <label className="mb-1 block text-[11px] font-medium text-gray-600">
          {tt2.bcSizeLabel}
        </label>
        <MenuSelect<SheetProductPresetId>
          className="w-full"
          value={assign.bcPresetId}
          options={sizeOptions}
          onChange={(bcPresetId) => onChange({ bcPresetId })}
          ariaLabel={tt2.bcSizeLabel}
        />
        {assign.bcPresetId === "custom" && (
          <div className="mt-1.5 flex items-center gap-1">
            <Input
              type="text"
              inputMode="decimal"
              placeholder={tt2.bcSizeCustomWidth}
              value={assign.bcTrimWidthStr}
              onChange={(e) =>
                onChange({
                  bcTrimWidthStr: e.target.value.replace(/[^0-9.,]/g, ""),
                })
              }
              onBlur={onCustomSizeCommit}
              className="h-8 min-w-0 flex-1 px-2 text-xs"
            />
            <X className="h-3 w-3 shrink-0 text-gray-400" aria-hidden />
            <Input
              type="text"
              inputMode="decimal"
              placeholder={tt2.bcSizeCustomHeight}
              value={assign.bcTrimHeightStr}
              onChange={(e) =>
                onChange({
                  bcTrimHeightStr: e.target.value.replace(/[^0-9.,]/g, ""),
                })
              }
              onBlur={onCustomSizeCommit}
              className="h-8 min-w-0 flex-1 px-2 text-xs"
            />
          </div>
        )}
        <ArtworkVerdictNote
          face={tt.bcArtworkFaceFront}
          verdict={frontArtwork}
          bleedCm={config.bleedCm}
          generatesMissingBleed={config.generatesMissingBleed}
          t={t}
        />
      </div>
      )}

      {hideSides ? null : (
      <div>
        <label className="mb-1 block text-[11px] font-medium text-gray-600">
          {t.cabinet.newOrder.bcSidesLabel}
        </label>
        <div className="flex gap-1.5">
          {(
            [
              ["one", t.cabinet.newOrder.bcSidesOne],
              ["two", t.cabinet.newOrder.bcSidesTwo],
            ] as const
          ).map(([side, label]) => (
            <button
              key={side}
              type="button"
              aria-pressed={assign.bcSides === side}
              onClick={() =>
                onChange({
                  bcSides: side,
                  // Dropping to one side discards the now-unused reverse artwork.
                  bcBackFile: side === "one" ? null : assign.bcBackFile,
                  bcBackExistingFile:
                    side === "one" ? null : assign.bcBackExistingFile,
                  bcBackReuse: side === "one" ? null : (assign.bcBackReuse ?? null),
                })
              }
              className={cn(
                "flex-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors",
                assign.bcSides === side
                  ? "border-gold bg-amber-50 text-amber-950"
                  : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      )}

      {assign.bcSides === "two" && !hideSides && (
        <div>
          <label className="mb-1 block text-[11px] font-medium text-gray-600">
            {backLabel}
          </label>
          {backArtworkName !== null ? (
            <div className="flex items-center gap-1.5 rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-xs">
              <span className="min-w-0 flex-1 truncate text-gray-800">
                {backArtworkName}
              </span>
              <button
                type="button"
                onClick={() =>
                  onChange({ bcBackFile: null, bcBackExistingFile: null, bcBackReuse: null })
                }
                aria-label={t.admin.sheetPaperCatalogCancel}
                className="shrink-0 rounded p-0.5 text-gray-400 hover:bg-gray-200 hover:text-gray-700"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
          ) : (
            <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-gray-300 bg-gray-50/60 px-2 py-2 text-xs text-gray-600 transition-colors hover:border-amber-300 hover:bg-amber-50/40">
              <Upload className="h-3.5 w-3.5" aria-hidden />
              {backLabel}
              <input
                type="file"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onChange({ bcBackFile: file });
                }}
              />
            </label>
          )}
          <ArtworkVerdictNote
            face={tt.bcArtworkFaceBack}
            verdict={backArtwork}
            bleedCm={config.bleedCm}
            generatesMissingBleed={config.generatesMissingBleed}
            t={t}
          />
          {backExactSize && (assign.bcBackFile || assign.bcBackExistingFile) ? (
            <ArtworkSizeCheckLine
              className="mt-1"
              file={assign.bcBackFile}
              fileId={assign.bcBackExistingFile?.id ?? null}
              declared={backExactSize}
              exact
              realSizePdf
              metaEndpoint={metaEndpoint}
            />
          ) : null}
        </div>
      )}

      {after}

      {!hideSummary && cardsPerSheet > 0 ? (
        <div>
          <label className="mb-1 block text-[11px] font-medium text-gray-600">
            {tt2.bcQuantityLabel}
            <span className="ml-1 font-normal text-gray-500">
              · {tt2.bcQuantityStepHint(cardsPerSheet)}
              {packQuantities.length ? ` ${tt2.bcQuantityPacksHint(packQuantities.join(" / "))}` : null}
            </span>
          </label>
          <div className="flex flex-wrap gap-1">
            {quantityPresets.map((preset) => (
              <button
                key={preset}
                type="button"
                aria-pressed={typedQuantity === preset}
                onClick={() => onChange({ copiesStr: String(preset) })}
                className={cn(
                  "rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums transition-colors",
                  typedQuantity === preset
                    ? "border-gold bg-amber-50 text-amber-950"
                    : "border-gray-200 bg-white text-gray-700 hover:border-gray-300",
                )}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {hideSummary ? null : (
      <>
      <div className="mt-1 flex flex-col gap-0.5 rounded-lg border border-gray-100 bg-gray-50/80 p-2 text-[11px] leading-relaxed text-gray-800">
        <p className="text-[10px] text-gray-500">
          {config.generatesMissingBleed
            ? tt2.flyerBleedHint(config.bleedCm * 10)
            : tt2.bcBleedHint(config.bleedCm * 10)}
        </p>
        {pricing ? (
          <>
            <p>
              {tt2.bcSheetsSummary(
                pricing.quantity,
                pricing.sheetsUsed,
                pricing.cardsPerSheet,
              )}
            </p>
            {typedQuantity != null && typedQuantity !== pricing.quantity ? (
              <p className="text-[10px] font-medium text-amber-800">
                {tt2.bcQuantitySnapHint(typedQuantity, pricing.quantity)}
              </p>
            ) : null}
            {manualTotalMdl != null ? (
              <div className="grid grid-cols-2 gap-x-2">
                <span className="font-semibold">{tt.newOrderPage.lfTotal}</span>
                <span className="text-right font-semibold tabular-nums">
                  {manualTotalMdl} {tt.currency}
                </span>
                {dealerView ? null : (
                  <span className="col-span-2 text-[10px] font-medium text-amber-800">
                    {tt.sheetManualPriceNote(pricing.pricePerSheetMdl > 0 ? pricing.totalSellPriceMdl : null)}
                  </span>
                )}
              </div>
            ) : !(pricing.pricePerSheetMdl > 0) ? (
              // Paper without a price per sheet: never show «0 MDL».
              dealerView ? (
                <p className="font-medium">{t.cabinet.newOrder.studioPricesLine}</p>
              ) : (
                <p className="text-[10px] font-medium text-amber-800">{tt.newOrderPage.bcPaperNoPrice}</p>
              )
            ) : (
            <div className="grid grid-cols-2 gap-x-2">
              {pricing.pricePerCardMdl != null ? (
                <span className="col-span-2 tabular-nums">
                  {pricing.quantity} × {pricing.pricePerCardMdl} {tt.currency} / {t.cabinet.newOrder.bcPerCard}
                </span>
              ) : (
                <span className="col-span-2 tabular-nums">
                  {pricing.pricePerSheetMdl} {tt.currency} / {t.cabinet.newOrder.bcPerSheet}
                </span>
              )}
              {pricing.laminationMdl ? (
                <>
                  <span className="tabular-nums text-gray-600">{tt.postcard.laminationLine(pricing.sheetsUsed)}</span>
                  <span className="text-right tabular-nums text-gray-600">
                    {pricing.laminationMdl} {tt.currency}
                  </span>
                </>
              ) : null}
              <span className="font-semibold">{tt.newOrderPage.lfTotal}</span>
              <span className="text-right font-semibold tabular-nums">
                {pricing.totalSellPriceMdl} {tt.currency}
              </span>
            </div>
            )}
            {paper && !hideStock ? (
              <p
                className={cn(
                  "text-[10px]",
                  stockShort ? "font-medium text-red-700" : "text-gray-500",
                )}
              >
                {tt.sheetPaperCatalogColStockSheets}:{" "}
                {paper.stockSheets.toFixed(0)}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-[10px] text-gray-500">
            {t.cabinet.newOrder.bcDoesNotFit}
          </p>
        )}
      </div>

      <BusinessCardSheetPreview
        title={t.cabinet.newOrder.bcPreviewTitle}
        emptyHint={t.cabinet.newOrder.bcUploadHint}
        layout={pricing?.layout ?? null}
      />
      </>
      )}
    </div>
  );
}

/** One decimal, without float noise: 8.899999 → 8.9. */
function cm(value: number): number {
  return Math.round(value * 10) / 10;
}

function ArtworkVerdictNote({
  face,
  verdict,
  bleedCm,
  generatesMissingBleed,
  t,
}: {
  face: string;
  verdict: BusinessCardArtworkVerdict | null;
  bleedCm: number;
  /** Flyers: artwork at the finished size is fine, the layout adds the bleed. */
  generatesMissingBleed: boolean;
  t: TranslationDictionary;
}): ReactElement | null {
  if (verdict === null) return null;
  const tt = t.admin;
  const bleedMm = bleedCm * 10;

  if (verdict.kind === "checking") {
    return (
      <p className="mt-1 flex items-center gap-1 text-[11px] text-gray-500">
        <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden />
        {tt.bcArtworkChecking(face)}
      </p>
    );
  }
  if (verdict.kind === "unreadable") {
    return (
      <p className="mt-1 flex items-start gap-1 text-[11px] text-amber-800">
        <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
        {tt.bcArtworkUnreadable(face, bleedMm)}
      </p>
    );
  }

  const { check } = verdict;
  const reqW = cm(check.required.widthCm);
  const reqH = cm(check.required.heightCm);
  if (check.ok) {
    return (
      <p className="mt-1 flex items-center gap-1 text-[11px] text-emerald-700">
        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden />
        {tt.bcArtworkOk(face, reqW, reqH)}
      </p>
    );
  }

  if (check.issue === "no_bleed" && generatesMissingBleed) {
    return (
      <p className="mt-1 flex items-start gap-1 text-[11px] text-emerald-700">
        <CheckCircle2 className="mt-px h-3 w-3 shrink-0" aria-hidden />
        {tt.flyerArtworkBleedGenerated(face, bleedMm)}
      </p>
    );
  }

  const actW = cm(check.actual.widthCm);
  const actH = cm(check.actual.heightCm);
  const message =
    check.issue === "no_bleed"
      ? tt.bcArtworkNoBleed(
          face,
          reqW,
          reqH,
          cm(check.trim.widthCm),
          cm(check.trim.heightCm),
          bleedMm,
        )
      : check.issue === "too_small"
        ? tt.bcArtworkTooSmall(face, actW, actH, reqW, reqH)
        : tt.bcArtworkWrongProportions(face, actW, actH, reqW, reqH);
  return (
    <p
      role="alert"
      className="mt-1 flex items-start gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-[11px] font-medium leading-snug text-red-700"
    >
      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
      {message}
    </p>
  );
}
