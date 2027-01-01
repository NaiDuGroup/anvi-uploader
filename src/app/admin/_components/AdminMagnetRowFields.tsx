"use client";

import type { ReactElement } from "react";
import { MenuSelect } from "@/components/ui/MenuSelect";
import { cn } from "@/lib/utils";
import { formatAmountMdl } from "@/lib/money";
import type { PhotoMagnet } from "@/lib/shop/photoLineRecord";
import { magnetUnitPrice, photoSizeText, polaroidLook, shopPhotoSize, SHOP_MAGNET_SIZES, SHOP_PHOTO_FINISHES, type PolaroidCard } from "@/lib/storefront/printPrices";
import type { TranslationDictionary } from "@/lib/i18n/types";

/**
 * Size and finish of a photo-magnet row in the order wizard (the copies are the row's quantity);
 * for a polaroid also its card and whether the photo stays whole.
 */
export function AdminMagnetRowFields({
  value,
  onChange,
  t,
}: {
  value: PhotoMagnet;
  onChange: (next: PhotoMagnet) => void;
  t: TranslationDictionary;
}): ReactElement {
  const s = t.photoMagnet;
  const set = (p: { size?: string; finish?: PhotoMagnet["finish"]; card?: PolaroidCard | null; whole?: boolean }): void => {
    const next = { ...value, ...p };
    onChange({ size: next.size, finish: next.finish, ...polaroidLook(next.size, next) });
  };
  return (
    <div data-testid="magnet-fields" className="flex min-w-0 flex-wrap items-center gap-1.5 py-0.5">
      <MenuSelect<string>
        className="min-w-[9.5rem] max-w-full"
        value={value.size}
        options={SHOP_MAGNET_SIZES.map((m) => ({
          value: m.id,
          label: `${photoSizeText(m)} · ${formatAmountMdl(magnetUnitPrice(m.id)!, t.admin.currency)}`,
        }))}
        onChange={(size) => set({ size })}
        ariaLabel={s.size}
        buttonClassName="h-9 min-h-9 justify-between px-2 text-xs font-medium text-gray-800"
      />
      <Toggle label={s.finish} value={value.finish} options={SHOP_PHOTO_FINISHES.map((f) => ({ value: f, label: s[f] }))} onChange={(finish) => set({ finish })} />
      {shopPhotoSize(value.size)?.cards ? (
        <>
          <Toggle<PolaroidCard | "auto">
            label={s.card}
            value={value.card ?? "auto"}
            options={[
              { value: "auto", label: s.cardAuto },
              { value: "portrait", label: s.portrait },
              { value: "landscape", label: s.landscape },
            ]}
            onChange={(card) => set({ card: card === "auto" ? null : card })}
          />
          <Toggle<"fill" | "whole">
            label={s.fit}
            value={value.whole ? "whole" : "fill"}
            options={[
              { value: "fill", label: s.fill },
              { value: "whole", label: s.whole },
            ]}
            onChange={(fit) => set({ whole: fit === "whole" })}
          />
        </>
      ) : null}
    </div>
  );
}

export function Toggle<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
}): ReactElement {
  return (
    <div role="group" aria-label={label} title={label} className="inline-flex max-w-full overflow-hidden rounded-md border border-gray-200">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "min-h-9 px-2.5 text-xs font-medium transition-colors",
            value === o.value ? "bg-gold text-white" : "bg-white text-gray-600 hover:bg-gray-50",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
