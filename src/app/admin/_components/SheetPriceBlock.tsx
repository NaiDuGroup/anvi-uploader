"use client";

import type { ReactElement, ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { SheetLinePricing } from "@/lib/sheetProduct/sheetPrice";

const r2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Price of a cut sheet product in the order form (business cards, postcards,
 * flyers). Everybody sees the total and the price per piece; the staff also
 * get one plain line of what it is made of («20 листов A3+ · печать 350 ·
 * резка 8,4», or «Цена по исключению: 10 лей / шт.» and a note for a line of
 * «Исключения из формулы»), the paper balance and, as `preview`, the sheet.
 */
export function SheetPriceBlock({
  totalMdl,
  priced,
  quantity,
  pricing = null,
  sheets,
  manualTotalMdl = null,
  dealerView,
  perPiece = true,
  perBook = null,
  stock = null,
  note = null,
  preview = null,
  t,
}: {
  totalMdl: number;
  /** The paper has a price. */
  priced: boolean;
  quantity: number;
  /** What the calculated price consists of; null while the stored sold price is shown. */
  pricing?: SheetLinePricing | null;
  /** Sheets the line is laid out on, said when there is no `pricing` to say it. */
  sheets: { count: number; format: string };
  /** Staff «ручная цена» typed in the row's price field. */
  manualTotalMdl?: number | null;
  dealerView: boolean;
  /** False for whole sheets: the client counts them himself. */
  perPiece?: boolean;
  /** A calendar / block: how many of them, and the wording of the price of one (`quantity` counts pages). */
  perBook?: { count: number; text: (mdl: string) => string } | null;
  /** Paper on stock and needed, in its own sheets; staff only. */
  stock?: { have: number; need: number; unit: string } | null;
  note?: ReactNode;
  preview?: ReactNode;
  t: TranslationDictionary;
}): ReactElement {
  const s = t.admin.sheetPrice;
  const cur = t.admin.currency;
  const total = manualTotalMdl ?? (priced ? totalMdl : null);
  const exception = pricing?.exception ?? null;
  const parts =
    pricing && priced && manualTotalMdl == null
      ? [
          s.sheets(pricing.sheets, pricing.format),
          exception ? s.exception(s.num(exception.perPieceMdl)) : s.print(s.num(r2(pricing.printMdl))),
          pricing.cutMdl > 0 ? s.cut(s.num(r2(pricing.cutMdl))) : null,
          pricing.laminationMdl > 0 ? s.lamination(s.num(r2(pricing.laminationMdl))) : null,
          pricing.creaseMdl > 0 ? s.crease(s.num(r2(pricing.creaseMdl))) : null,
          pricing.cornersMdl > 0 ? s.corners(s.num(r2(pricing.cornersMdl))) : null,
          pricing.capped ? s.capped : null,
          pricing.bindingMdl ? s.binding(s.num(r2(pricing.bindingMdl))) : null,
        ].filter(Boolean)
      : [s.sheets(sheets.count, sheets.format)];
  return (
    <div
      className="space-y-1 rounded-lg border border-gray-100 bg-gray-50/80 p-2 text-[11px] leading-relaxed text-gray-800"
      data-testid="sheet-price"
    >
      {total != null ? (
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold tabular-nums" data-testid="sheet-price-total">
          <span className="whitespace-nowrap">
            {t.admin.newOrderPage.lfTotal}: {s.num(total)} {cur}
          </span>
          {perPiece && quantity > 0 ? (
            <span className="whitespace-nowrap text-[11px] font-normal text-gray-600">
              {perBook ? perBook.text(s.num(r2(total / perBook.count))) : s.perPiece(total / quantity)}
            </span>
          ) : null}
        </p>
      ) : dealerView ? (
        <p className="font-medium">{t.cabinet.newOrder.studioPricesLine}</p>
      ) : (
        <p className="text-[10px] font-medium text-amber-800">{t.admin.newOrderPage.bcPaperNoPrice}</p>
      )}
      {dealerView ? null : (
        <div className="flex gap-2">
          {preview}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            {manualTotalMdl != null ? (
              <p className="text-[10px] font-medium text-amber-800">{t.admin.sheetManualPriceNote(priced ? totalMdl : null)}</p>
            ) : null}
            <p className="tabular-nums text-gray-600" data-testid="sheet-price-parts">
              {parts.join(" · ")}
            </p>
            {exception && manualTotalMdl == null ? (
              <p className="text-[10px] font-medium text-violet-800" data-testid="sheet-price-exception">
                {s.exceptionNote}
              </p>
            ) : null}
            {note}
            {stock ? (
              <p className={cn("text-[10px]", stock.have < stock.need ? "font-medium text-red-700" : "text-gray-500")}>
                {s.stock(stock.have.toFixed(0), stock.need, stock.unit)}
              </p>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
