"use client";

import { CreditCard, FileText, ScanLine, Scissors, Sticker } from "lucide-react";
import { WhiteEdgeBadge } from "@/components/orders/CanvasEdgeChoice";
import { StockItemPlate } from "@/components/orders/OrderLineSummaries";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import { StickerSheetPreview } from "@/components/orders/StickerSheetPreview";
import { PostcardPurcellSheetPreview } from "./PostcardCutShapeParts";
import { PostcardPackBoardPreview } from "./PostcardPackBoardParts";
import { isGiftSetSku } from "@/lib/giftSet/giftSet";
import { quantityOnlyInName } from "@/lib/orderTypeHint/nameQuantity";
import { PRODUCT_TYPE_ICONS } from "@/lib/productTypeIcons";
import type { WorkshopBoardLine } from "@/lib/workshopBoard/types";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { DtfBoardLineSummary } from "./DtfBoardParts";
import { SublimationBoardLineSummary } from "./SublimationBoardParts";
import { UvBoardLineSummary } from "./UvBoardParts";
import { WorkshopSheetRow } from "./WorkshopSheetParts";
import { StickerSheetBoardPreview } from "./StickerSheetBoardParts";

/**
 * What a board line is (material, size, quantity…): the summary row of a board
 * card and of the «Весь заказ» panel. «в имени 48 шт» next to it when the line
 * is for 1 piece and its file name says more.
 */
export function BoardLineFacts({
  line,
  onSheetSaved,
}: {
  line: WorkshopBoardLine;
  /** The «Лист» switch of a sheet line was saved (the board itself is reloaded already). */
  onSheetSaved?: () => void;
}) {
  const { t } = useLanguageStore();
  // A pack states the copies of every design itself.
  const pack = line.facts.kind === "sheet_product" && line.facts.data.postcard?.pack != null;
  const named = pack
    ? null
    : quantityOnlyInName({
        productType: line.productType,
        quantity: line.facts.data.quantity,
        fileNames: line.files.map((f) => f.fileName),
        inGiftSet: Boolean(line.giftSet),
      });
  if (named == null) return <LineFactsSummary line={line} onSheetSaved={onSheetSaved} />;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <LineFactsSummary line={line} onSheetSaved={onSheetSaved} />
      <span
        data-testid="board-name-quantity"
        title={t.workshopBoard.nameQuantityTitle(named)}
        className="shrink-0 whitespace-nowrap rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium leading-none text-amber-900"
      >
        {t.workshopBoard.nameQuantity(named)}
      </span>
    </div>
  );
}

function LineFactsSummary({ line, onSheetSaved }: { line: WorkshopBoardLine; onSheetSaved?: () => void }) {
  const { t, locale } = useLanguageStore();
  switch (line.facts.kind) {
    case "lf": {
      const { materialName, widthCm, heightCm, quantity, extrasRu, sheets, contourCut, canvasEdge } = line.facts.data;
      return (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-600">
          <ScanLine className="h-3 w-3 shrink-0 text-sky-600" aria-hidden />
          <span className="font-medium text-gray-800 truncate max-w-[14rem]" title={materialName}>
            {materialName}
          </span>
          <span className="text-gray-300" aria-hidden>·</span>
          <span className="tabular-nums shrink-0">{widthCm}×{heightCm} см</span>
          <span className="text-gray-300" aria-hidden>·</span>
          <span className="shrink-0 inline-flex items-center gap-0.5 rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold text-sky-800 leading-none">
            {t.admin.lfFilePrintCopiesBadge(quantity)}
          </span>
          {contourCut ? (
            // Cut stickers share the family card: mark them.
            <span
              className="shrink-0 inline-flex items-center gap-0.5 rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-rose-800"
              data-testid="lf-line-contour-cut-badge"
            >
              <Scissors className="h-3 w-3" aria-hidden />
              {t.workshopBoard.cutLayout.lineBadge}
            </span>
          ) : null}
          {canvasEdge === "white" ? <WhiteEdgeBadge /> : null}
          {sheets ? (
            // Sheet material (VATMAN A1): how many sheets to print.
            <span className="shrink-0 rounded-md border border-sky-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-sky-900 leading-none">
              {sheets.label}
            </span>
          ) : null}
          {extrasRu ? (
            <span className="basis-full rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-medium text-amber-900">
              Отделка: {extrasRu}
            </span>
          ) : null}
        </div>
      );
    }
    case "sheet_product": {
      const {
        paperName,
        quantity,
        sides,
        cardTrimWidthCm,
        cardTrimHeightCm,
        finishingRu,
        sticker,
        postcard,
      } = line.facts.data;
      if (postcard) {
        const PostcardIcon = PRODUCT_TYPE_ICONS.postcard;
        return (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-600">
            <PostcardIcon className="h-3 w-3 shrink-0 text-rose-700" aria-hidden />
            <span className="min-w-0 max-w-full rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-rose-800">
              {postcard.summaryRu}
            </span>
            <span className="max-w-[12rem] truncate font-medium text-gray-800" title={paperName}>
              {paperName}
            </span>
            <span className="shrink-0">
              {sides === "two" ? t.admin.bcOrderLineSidesTwo : t.admin.bcOrderLineSidesOne}
            </span>
            <span className="shrink-0 inline-flex items-center gap-0.5 rounded-md border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-teal-800">
              {t.admin.bcOrderLineRunLabel(quantity)}
            </span>
            <WorkshopSheetRow line={line} onSaved={onSheetSaved} />
            <div className="flex basis-full items-start gap-2">
              {postcard.pack ? null : postcard.purcell ? (
                // Purcell: the front artwork in every card with the real cut line (shape or trim).
                <PostcardPurcellSheetPreview line={line} />
              ) : (
                <StickerSheetPreview data={postcard.preview} maxHeightPx={96} fillColor="#ffe4e6" className="shrink-0" />
              )}
              <ol className="min-w-0 list-decimal space-y-0.5 pl-4 text-[11px] text-gray-700">
                {postcard.stepsRu.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
            {postcard.pack ? <PostcardPackBoardPreview line={line} facts={line.facts.data} postcard={postcard} pack={postcard.pack} /> : null}
          </div>
        );
      }
      if (sticker) {
        return (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-600">
            <Sticker className="h-3 w-3 shrink-0 text-lime-700" aria-hidden />
            {/* Long summaries (mixed sizes, «по листам») wrap inside the card instead of running past its edge. */}
            <span
              className="min-w-0 max-w-full break-words rounded-md border border-lime-200 bg-lime-50 px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-lime-800"
              data-testid={`sticker-summary-${line.orderLineId}`}
            >
              {sticker.summaryRu}
            </span>
            <span className="shrink-0 inline-flex items-center gap-0.5 rounded-md border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-teal-800">
              {t.admin.bcOrderLineRunLabel(quantity)}
            </span>
            {/* What the PRINT pdf holds now (old lines may differ from the stored count: amber note below). Mixed sizes: no one count per sheet. */}
            {sticker.mixedSizes ? null : (
              <span className={sticker.perSheetChanged ? "shrink-0 font-medium text-amber-800" : "shrink-0 text-gray-500"}>
                {t.admin.bcOrderLinePerSheetLabel(sticker.printPerSheet)}
              </span>
            )}
            <span className={sticker.perSheetChanged ? "shrink-0 font-medium text-amber-800" : "shrink-0 font-medium text-gray-700"}>
              {t.admin.bcOrderLineSheetsLabel(sticker.printSheets)}
            </span>
            <span className="max-w-[12rem] truncate text-gray-400" title={paperName}>
              {paperName}
            </span>
            <StickerSheetBoardPreview line={line} sticker={sticker} />
            {sticker.format === "A4+" ? (
              <span className="basis-full text-[10px] text-gray-500">
                {t.admin.stickerSheet.a4PairCaption} · {sticker.printSheets} A4+ = {Math.ceil(sticker.printSheets / 2)} A3+
              </span>
            ) : null}
          </div>
        );
      }
      return (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-600">
          <CreditCard className="h-3 w-3 shrink-0 text-teal-600" aria-hidden />
          <span
            className="max-w-[14rem] truncate font-medium text-gray-800"
            title={paperName}
          >
            {paperName}
          </span>
          <span className="text-gray-300" aria-hidden>·</span>
          <span className="shrink-0 tabular-nums">
            {t.admin.bcOrderLineCardSizeLabel(
              cardTrimWidthCm,
              cardTrimHeightCm,
            )}
          </span>
          <span className="text-gray-300" aria-hidden>·</span>
          <span className="shrink-0">
            {sides === "two"
              ? t.admin.bcOrderLineSidesTwo
              : t.admin.bcOrderLineSidesOne}
          </span>
          <span className="text-gray-300" aria-hidden>·</span>
          <span className="shrink-0 inline-flex items-center gap-0.5 rounded-md border border-teal-200 bg-teal-50 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-teal-800">
            {t.admin.bcOrderLineRunLabel(quantity)}
          </span>
          {finishingRu ? (
            <span className="shrink-0 rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-violet-800">
              {finishingRu}
            </span>
          ) : null}
          <WorkshopSheetRow line={line} onSaved={onSheetSaved} />
        </div>
      );
    }
    case "mug": {
      const { displayName, sku, imageUrl, quantity } = line.facts.data;
      return (
        <StockItemPlate
          kind="mug"
          name={displayName}
          sku={sku && sku !== "—" && sku !== "OTHER" ? sku : null}
          imageUrl={publicAssetUrlFromStorageKey(imageUrl)}
          trailing={
            <span className="shrink-0 inline-flex items-center gap-0.5 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 leading-none">
              {t.admin.orderSkuPiecesBadge(quantity)}
            </span>
          }
        />
      );
    }
    case "notebook": {
      const { displayName, sku, imageUrl, quantity, paperKind, twoSided } = line.facts.data;
      return (
        <StockItemPlate
          kind="notebook"
          name={displayName}
          sku={sku && sku !== "—" && sku !== "OTHER" && !isGiftSetSku(sku) ? sku : null}
          imageUrl={publicAssetUrlFromStorageKey(imageUrl)}
          paperKind={paperKind ?? undefined}
          trailing={
            <>
              <span className="shrink-0 inline-flex items-center gap-0.5 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 leading-none">
                {t.admin.orderSkuPiecesBadge(quantity)}
              </span>
              {twoSided && (
                <span
                  className="shrink-0 inline-flex items-center rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold text-violet-800 leading-none"
                  data-testid="board-notebook-two-sided"
                >
                  {t.notebook.backSide.twoSided}
                </span>
              )}
            </>
          }
        />
      );
    }
    case "pen": {
      const { displayName, sku, imageUrl, quantity } = line.facts.data;
      return (
        <StockItemPlate
          kind="pen"
          name={displayName}
          // A ready set's pen carries the set's SKU (grouping only): «Ручка из набора · чёрный» says it all.
          sku={sku && sku !== "—" && sku !== "OTHER" && !isGiftSetSku(sku) ? sku : null}
          imageUrl={publicAssetUrlFromStorageKey(imageUrl)}
          trailing={
            <span className="shrink-0 inline-flex items-center gap-0.5 rounded-md border border-pink-200 bg-pink-50 px-1.5 py-0.5 text-[11px] font-semibold text-pink-800 leading-none">
              {t.admin.orderSkuPiecesBadge(quantity)}
            </span>
          }
        />
      );
    }
    case "dtf":
      return <DtfBoardLineSummary facts={line.facts.data} />;
    case "uv":
      return <UvBoardLineSummary facts={line.facts.data} />;
    case "sublimation":
      return <SublimationBoardLineSummary facts={line.facts.data} />;
    case "paper": {
      const { label, color, quantity } = line.facts.data;
      const colorLabel = color === "color"
        ? t.workshopBoard.paperColorLabel
        : color === "bw"
          ? t.workshopBoard.paperBwLabel
          : t.workshopBoard.paperMixedLabel;
      return (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-gray-600">
          <FileText className="h-3 w-3 shrink-0 text-violet-600" aria-hidden />
          <span className="font-medium text-gray-800">{label}</span>
          <span className="text-gray-300" aria-hidden>·</span>
          <span>{colorLabel}</span>
          <span className="text-gray-300" aria-hidden>·</span>
          <span className="shrink-0 inline-flex items-center gap-0.5 rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold text-violet-800 leading-none">
            ×{quantity}
          </span>
        </div>
      );
    }
    case "custom": {
      const { name, comment, quantity } = line.facts.data;
      const Icon = PRODUCT_TYPE_ICONS.custom_item;
      return (
        <div className="flex flex-col gap-0.5 text-[11px] text-gray-600">
          <div className="flex flex-wrap items-center gap-1.5">
            <Icon className="h-3 w-3 shrink-0 text-stone-600" aria-hidden />
            <span className="font-medium text-gray-800">{name}</span>
            <span className="text-gray-300" aria-hidden>·</span>
            <span className="shrink-0 inline-flex items-center gap-0.5 rounded-md border border-stone-200 bg-stone-50 px-1.5 py-0.5 text-[11px] font-semibold text-stone-800 leading-none">
              ×{quantity}
            </span>
          </div>
          {comment ? <p className="whitespace-pre-line text-gray-600">{comment}</p> : null}
        </div>
      );
    }
    case "stock_goods": {
      const { names, sku, imageUrl, comment, quantity } = line.facts.data;
      return (
        <div className="flex flex-col gap-1 text-[11px] text-gray-600">
          <StockItemPlate
            kind="stock_item"
            name={names[locale]}
            sku={sku}
            imageUrl={publicAssetUrlFromStorageKey(imageUrl)}
            trailing={
              <span className="shrink-0 inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold text-slate-800 leading-none">
                {t.admin.orderSkuPiecesBadge(quantity)}
              </span>
            }
          />
          {comment ? <p className="whitespace-pre-line text-gray-600">{comment}</p> : null}
          <p className="font-medium text-slate-700">{t.stockGoods.boardHint}</p>
        </div>
      );
    }
  }
}
