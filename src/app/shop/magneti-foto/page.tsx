import type { Metadata } from "next";
import { JsonLd } from "@/components/shop/JsonLd";
import { PrintPage } from "@/components/shop/PrintPage";
import { shopT } from "@/lib/storefront/i18n";
import { getShopLang } from "@/lib/storefront/lang";
import { getShopBase } from "@/lib/storefront/shopBase";
import { SHOP_MAGNET_PATH, breadcrumbJsonLd, shopMagnetPageMetadata } from "@/lib/storefront/shopSeo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  // Image: the generated `opengraph-image` of this segment.
  return shopMagnetPageMetadata(await getShopLang());
}

/** Photo magnets: the photo printing form with the magnet chosen (cart «Editează» links open `/p/printare`). */
export default async function ShopMagnetPage() {
  const lang = await getShopLang();
  const t = shopT(lang);
  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: t("home"), path: "/" },
          { name: t("printMagnetTitle"), path: SHOP_MAGNET_PATH },
        ])}
      />
      <PrintPage lang={lang} base={await getShopBase()} editId={null} magnets />
    </>
  );
}
