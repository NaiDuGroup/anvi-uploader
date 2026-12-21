"use client";

import { Gift } from "lucide-react";
import { StockItemPlate } from "@/components/orders/OrderLineSummaries";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import type { SublimationLineFacts } from "@/lib/workshopBoard/types";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { puzzleSizesText } from "@/lib/puzzle/puzzleText";
import { FLAT_SHEET_SIZES, exactFlatSheetKind } from "@/lib/sublimation/flatSheet";

/**
 * Board line summary of a sublimation line: blank and SKU (or the client's item
 * with its print size and note) and quantity; artwork shows as the line's files.
 */
export function SublimationBoardLineSummary({ facts }: { facts: SublimationLineFacts }) {
  const { t, locale } = useLanguageStore();
  // Puzzles, Christmas balls, mouse pads: blank, print file and sheet.
  const exactKind = exactFlatSheetKind(facts.categoryCode);
  const colorDot = facts.colorHex ? (
    <span
      className="inline-block h-3 w-3 shrink-0 rounded-full border border-gray-300"
      style={{ backgroundColor: facts.colorHex }}
      aria-hidden
    />
  ) : null;
  const piecesBadge = (
    <span className="inline-flex shrink-0 items-center rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-amber-800">
      {t.admin.orderSkuPiecesBadge(facts.quantity)}
    </span>
  );
  const twoSidedBadge = facts.twoSided ? (
    <span className="inline-flex shrink-0 items-center rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-violet-800">
      {t.sublimation.workshop.twoSided}
    </span>
  ) : null;
  // Stock blank (facts before client items have no `source`): item plate with the stock card photo.
  const stock: boolean = facts.source !== "client" && facts.variantId != null;
  return (
    <div className="space-y-1 text-[11px] text-gray-600">
      {stock ? (
        <StockItemPlate
          kind="sublimation"
          name={facts.itemName}
          sku={facts.sku}
          imageUrl={publicAssetUrlFromStorageKey(facts.imageUrl ?? null)}
          trailing={
            <>
              {colorDot}
              {piecesBadge}
              {twoSidedBadge}
            </>
          }
        />
      ) : (
      <div className="flex flex-wrap items-center gap-1.5">
        <Gift className="h-3 w-3 shrink-0 text-amber-600" aria-hidden />
        {colorDot}
        <span className="max-w-[16rem] truncate font-medium text-gray-800" title={facts.itemName}>
          {facts.itemName}
        </span>
        {facts.sku && (
          <>
            <span className="text-gray-300" aria-hidden>·</span>
            <span className="font-mono text-gray-500">{facts.sku}</span>
          </>
        )}
        {facts.sizeLabel && (
          <>
            <span className="text-gray-300" aria-hidden>·</span>
            <span className="tabular-nums text-gray-700">{facts.sizeLabel}</span>
          </>
        )}
        <span className="text-gray-300" aria-hidden>·</span>
        {piecesBadge}
        {twoSidedBadge}
      </div>
      )}
      {(facts.printSize || facts.componentName) && (
        <p className="text-gray-500">
          {[
            facts.printSize
              ? exactKind
                ? `${puzzleSizesText(facts.blankSize, facts.printSize, locale, exactKind)} · ${FLAT_SHEET_SIZES[facts.sheet ?? "a3"].label}`
                : t.pillows.artwork.max
              : null,
            facts.componentName ? `+ ${facts.componentName}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {facts.clientItemNotes && <p className="text-gray-500">{facts.clientItemNotes}</p>}
      {facts.fileCount === 0 && <p className="text-amber-700">{t.sublimation.workshop.noFiles}</p>}
      {facts.fileCount > 0 &&
        facts.sides
          ?.filter((s) => s.fileId == null)
          .map((s) => (
            <p key={s.side} className="text-amber-700">
              {t.sublimation.editor.sides[s.side]}: {t.sublimation.workshop.sideFileMissing}
            </p>
          ))}
    </div>
  );
}
