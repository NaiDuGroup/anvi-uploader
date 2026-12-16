"use client";

import { dtfGarmentTitle } from "@/lib/dtf/dtfGarmentTitle";
import { dtfSizesText } from "@/lib/dtf/dtfSizesText";
import {
  dtfClientLineHead,
  dtfClientLineOnShirt,
  dtfClientLineText,
  dtfLineZonePlaceText,
  isDtfFilmOnly,
} from "@/lib/dtf/dtfClientItem";
import { dtfZoneSizeText, toDtfPublicSummary, type DtfPublicSummary } from "@/lib/dtf/dtfPublicSummary";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { DtfZoneIcon } from "./GarmentZoneSchema";

/**
 * One-line description of a DTF order line: garment, sizes and print zones.
 * A client's garment: «Нанесение · Шорты / брюки · Левая штанина спереди» /
 * «Только плёнка · без пресса» as `client`, the head of it as `garment`.
 */
export function dtfLineSummaryText(data: DtfPublicSummary, t: TranslationDictionary, locale: string): {
  garment: string;
  sizes: string;
  zones: string;
  client: string | null;
} {
  const garment: string = data.garment
    ? dtfGarmentTitle(data.garment, t.dtf.garmentKinds[data.garment.kind], locale)
    : isDtfFilmOnly(data)
      ? t.dtf.clientItem.summaryFilm
      : `${t.dtf.sources.client} · ${dtfClientLineHead(data, t.dtf.clientItem) ?? ""}`;
  const sizes: string =
    data.garmentSource === "client"
      ? t.dtf.editor.pieces(data.quantity)
      : dtfSizesText(data.sizes, t.dtf.editor.pieces);
  const film: boolean = isDtfFilmOnly(data);
  const zones: string = data.zones
    .map((z) =>
      film
        ? dtfZoneSizeText(z, t.dtf.editor.customSizeAs)
        : `${dtfLineZonePlaceText(data, z, t.dtf.placements, t.dtf.clientItem.placeTbd)} ${dtfZoneSizeText(z, t.dtf.editor.customSizeAs)}`,
    )
    .join(", ");
  const client: string | null = dtfClientLineText(data, t.dtf.clientItem, t.dtf.placements);
  return { garment, sizes, zones, client };
}

export function DtfLineSummary({
  dataRaw,
  t,
  className,
}: {
  dataRaw: unknown;
  t: TranslationDictionary;
  className?: string;
}) {
  const data: DtfPublicSummary | null = toDtfPublicSummary(dataRaw);
  if (!data) return null;
  return <DtfLineSummaryView data={data} t={t} className={className} />;
}

/** Garment with its colour, sizes and the print zones on a garment silhouette. */
export function DtfLineSummaryView({
  data,
  t,
  className,
}: {
  data: DtfPublicSummary;
  t: TranslationDictionary;
  className?: string;
}) {
  const { locale } = useLanguageStore();
  const { garment, sizes } = dtfLineSummaryText(data, t, locale);
  const film: boolean = isDtfFilmOnly(data);
  const onShirt: boolean = dtfClientLineOnShirt(data);
  return (
    <div className={cn("text-xs leading-snug text-gray-700", className)}>
      <p className="flex items-center gap-1.5 font-medium text-gray-900">
        {data.garment?.colorHex && (
          <span
            className="inline-block h-3 w-3 shrink-0 rounded-full border border-gray-300"
            style={{ backgroundColor: data.garment.colorHex }}
            aria-hidden
          />
        )}
        {film ? (
          <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-px text-[11px] font-semibold text-amber-800">
            {garment}
          </span>
        ) : (
          garment
        )}
      </p>
      <p className="tabular-nums">{sizes}</p>
      <ul className="mt-0.5 flex flex-wrap gap-x-2.5 gap-y-1 text-gray-500">
        {data.zones.map((z, i) => (
          <li key={i} className="inline-flex items-center gap-1">
            <DtfZoneIcon
              placement={z.placement}
              placementNote={z.placementNote}
              unplaced={z.unplaced}
              neutral={!onShirt}
              film={film}
              className="h-8 w-8"
            />
            {film
              ? dtfZoneSizeText(z, t.dtf.editor.customSizeAs)
              : `${dtfLineZonePlaceText(data, z, t.dtf.placements, t.dtf.clientItem.placeTbd)} ${dtfZoneSizeText(z, t.dtf.editor.customSizeAs)}`}
          </li>
        ))}
      </ul>
    </div>
  );
}
