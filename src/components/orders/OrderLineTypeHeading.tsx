"use client";

import { Magnet } from "lucide-react";
import { lineTypeKey, lineTypeLabel, PRODUCT_TYPE_ICONS } from "@/lib/productTypeIcons";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { cn } from "@/lib/utils";
import { GiftSetLineBadge } from "./GiftSetBadge";
import { isUvDtfNotebookSnapshot } from "@/lib/notebook/notebookProductSnapshot";

/** «☐ НАКЛЕЙКИ НА ЛИСТЕ» — product type icon + label at the top of an order line card. */
export function OrderLineTypeHeading({
  productType,
  uvLineData,
  setData,
  notebookSnapshot,
  photoMagnet = false,
  t,
  className,
}: {
  productType: string;
  uvLineData?: unknown;
  /** «Набор»: `OrderLine.setData` — badge next to the type. */
  setData?: unknown;
  /** Notebook line: `OrderLine.notebookProductSnapshot` — «· UV-DTF» for spiral notebooks printed on film. */
  notebookSnapshot?: unknown;
  /** A paper line whose photos are all magnets. */
  photoMagnet?: boolean;
  t: TranslationDictionary;
  className?: string;
}) {
  const key = lineTypeKey(productType, uvLineData, setData);
  if (!key) return null;
  const Icon = photoMagnet ? Magnet : PRODUCT_TYPE_ICONS[key];
  return (
    <p
      className={cn(
        "inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-gray-500",
        className,
      )}
    >
      <Icon className="h-4 w-4 shrink-0 text-gray-600" aria-hidden />
      {photoMagnet ? t.photoMagnet.title : lineTypeLabel(key, t)}
      {key === "notebook" && isUvDtfNotebookSnapshot(notebookSnapshot) ? " · UV-DTF" : null}
      <GiftSetLineBadge setData={setData} t={t} className="normal-case tracking-normal" />
    </p>
  );
}
