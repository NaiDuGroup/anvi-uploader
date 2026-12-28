"use client";

import type { ReactElement } from "react";
import { MenuSelect } from "@/components/ui/MenuSelect";
import { cn } from "@/lib/utils";
import { formatAmountMdl } from "@/lib/money";
import type { PhotoMagnet } from "@/lib/shop/photoLineRecord";
import { magnetUnitPrice, photoSizeText, SHOP_MAGNET_SIZES, SHOP_PHOTO_FINISHES } from "@/lib/storefront/printPrices";
import type { TranslationDictionary } from "@/lib/i18n/types";

/** Size and finish of a photo-magnet row in the order wizard (the copies are the row's quantity). */
export function AdminMagnetRowFields({
  value,
  onChange,
  t,
}: {
  value: PhotoMagnet;
  onChange: (next: PhotoMagnet) => void;
  t: TranslationDictionary;
}): ReactElement {
  return (
    <div data-testid="magnet-fields" className="flex min-w-0 flex-wrap items-center gap-1.5 py-0.5">
      <MenuSelect<string>
        className="min-w-[9.5rem] max-w-full"
        value={value.size}
        options={SHOP_MAGNET_SIZES.map((s) => ({
          value: s.id,
          label: `${photoSizeText(s)} · ${formatAmountMdl(magnetUnitPrice(s.id)!, t.admin.currency)}`,
        }))}
        onChange={(size) => onChange({ ...value, size })}
        ariaLabel={t.photoMagnet.size}
        buttonClassName="h-9 min-h-9 justify-between px-2 text-xs font-medium text-gray-800"
      />
      <div role="group" aria-label={t.photoMagnet.finish} className="inline-flex overflow-hidden rounded-md border border-gray-200">
        {SHOP_PHOTO_FINISHES.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={value.finish === f}
            onClick={() => onChange({ ...value, finish: f })}
            className={cn(
              "h-9 px-2.5 text-xs font-medium transition-colors",
              value.finish === f ? "bg-gold text-white" : "bg-white text-gray-600 hover:bg-gray-50",
            )}
          >
            {t.photoMagnet[f]}
          </button>
        ))}
      </div>
    </div>
  );
}
