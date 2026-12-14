"use client";

import { ShopLangProvider } from "@/components/shop/ShopLangProvider";
import { StudioHostContext, type StudioHostApi } from "@/components/shop/studio/StudioHost";
import { StudioShop } from "@/components/shop/studio/StudioShop";
import type { ShopLang } from "@/lib/storefront/i18n";
import type { ShopProduct } from "@/lib/storefront/types";

/** The anvi.md Studio on a walk-in page: its code (with the shop's texts) comes when the visitor chooses to design. */
export default function WalkInStudio({ lang, host, ...studio }: { lang: ShopLang; host: StudioHostApi; kind: "thermos" | "pillow"; product: ShopProduct; variantId: string | null; withBack: boolean }) {
  return (
    <ShopLangProvider lang={lang}>
      <StudioHostContext.Provider value={host}>
        <StudioShop {...studio} editId={null} fromId={null} forceNew crossSell={[]} />
      </StudioHostContext.Provider>
    </ShopLangProvider>
  );
}
