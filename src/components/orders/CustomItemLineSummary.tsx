"use client";

import { parseCustomItemLineData } from "@/lib/customItem";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { cn } from "@/lib/utils";

/**
 * «Другое изделие» line in order views (admin list / panel, cabinet): the
 * free name with the pieces, the comment, and «Цену назначит студия» while
 * the line has no price (`priced === false`; omit it where prices are not shown).
 */
export function CustomItemLineSummary({
  dataRaw,
  t,
  priced,
  className,
}: {
  dataRaw: unknown;
  t: TranslationDictionary;
  priced?: boolean;
  className?: string;
}) {
  const data = parseCustomItemLineData(dataRaw);
  if (!data) return null;
  return (
    <div data-testid="custom-item-line-summary" className={cn("text-xs leading-snug text-gray-700", className)}>
      <p>
        <span className="font-medium text-gray-900">{data.name}</span>
        <span className="text-gray-400"> · </span>
        <span className="tabular-nums">{t.pricePending.pieces(data.quantity)}</span>
      </p>
      {data.comment ? <p className="mt-0.5 whitespace-pre-line text-gray-600">{data.comment}</p> : null}
      {priced === false ? (
        <p className="mt-0.5 text-[11px] font-medium text-amber-700">{t.pricePending.studioPrices}</p>
      ) : null}
    </div>
  );
}
