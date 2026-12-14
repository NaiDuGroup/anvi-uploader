"use client";

import { ShopLangProvider } from "@/components/shop/ShopLangProvider";
import { StudioHostContext, type StudioHostApi } from "@/components/shop/studio/StudioHost";
import { StudioShop } from "@/components/shop/studio/StudioShop";
import type { ShopLang } from "@/lib/storefront/i18n";
import type { ShopProduct } from "@/lib/storefront/types";
import type { WalkInKind } from "@/lib/walkIn/walkInKinds";

/** ANVI Studio inside the walk-in page's frame: its code (with the shop's texts) comes apart from the page. */
export default function WalkInStudio({ lang, host, ...studio }: { lang: ShopLang; host: StudioHostApi; kind: WalkInKind; product: ShopProduct; variantId: string }) {
  return (
    <ShopLangProvider lang={lang}>
      <StudioHostContext.Provider value={host}>
        <StudioShop {...studio} editId={null} fromId={null} forceNew crossSell={[]} />
      </StudioHostContext.Provider>
    </ShopLangProvider>
  );
}
