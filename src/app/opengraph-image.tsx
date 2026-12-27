import { SHOP_OG_CONTENT_TYPE, SHOP_OG_SIZE, shopOgImage } from "@/lib/storefront/ogImage";

/** Link preview of print.anvi.md (the storefront under /shop has its own). */
export const alt = "ANVI PRINT";
export const size = SHOP_OG_SIZE;
export const contentType = SHOP_OG_CONTENT_TYPE;

export default function Image() {
  return shopOgImage({
    title: "Trimite fișierele la tipar",
    subtitle: "Încarcă fișierele online și ridică imprimatele din atelierul ANVI din Chișinău.",
    site: "print.anvi.md",
  });
}
