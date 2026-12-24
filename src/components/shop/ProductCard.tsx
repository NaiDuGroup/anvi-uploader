import Link from "next/link";
import { formatPrice } from "@/lib/storefront/format";
import { shopT, type ShopLang } from "@/lib/storefront/i18n";
import { productChips } from "@/lib/storefront/newArrivals";
import { shopHref } from "@/lib/storefront/shopHost";
import { SHOP_MADE_TO_ORDER_DAYS } from "@/lib/storefront/stock";
import type { ShopCategorySlug, ShopProduct } from "@/lib/storefront/types";
import { ShopImg } from "./ShopImg";

export function productPriceLabel(p: ShopProduct, lang: ShopLang): string {
  // Run-size prices (pens, caps, T-shirts): the lowest price per piece.
  if (p.unitFrom != null) return shopT(lang)("fromPerPiece", { price: formatPrice(p.unitFrom, lang) });
  if (p.fromPrice == null) return "";
  const price: string = formatPrice(p.fromPrice, lang);
  const varies: boolean =
    p.mode === "dtf" ? p.dtf?.garment !== "cap" : new Set(p.variants.map((v) => v.price)).size > 1;
  return varies ? shopT(lang)("fromPrice", { price }) : price;
}

/** Picture, name and «from» price shown above the two choices of an editor product (`BusinessCardChoice`). */
export interface ProductIntro {
  image: string | null;
  name: string;
  subtitle: string;
  price: string;
}

export function productIntro(p: ShopProduct, lang: ShopLang): ProductIntro {
  return { image: p.image, name: p.name, subtitle: p.subtitle, price: productPriceLabel(p, lang) };
}

export function ProductCard({
  product,
  lang,
  eager = false,
  base = "/shop",
  section,
}: {
  product: ShopProduct;
  lang: ShopLang;
  eager?: boolean;
  /** Link base: "" on the shop domain, "/shop" elsewhere. */
  base?: "" | "/shop";
  /** The section page the card is on: a product listed there too has its own picture and templates for it. */
  section?: ShopCategorySlug;
}) {
  const href = (p: string) => shopHref(base, p);
  // The thermos fills its photo to the top edge: it starts under the badge, which else hides its lid on a phone.
  const chips = productChips(product, shopT(lang)("newBadge"));
  const hasChip: boolean = chips.badge != null || chips.isNew;
  const underBadge: boolean = hasChip && product.studioKind === "thermos";
  const guest = section && section !== product.category ? product.alsoIn?.find((a) => a.category === section) : undefined;
  return (
    <Link href={href(`/shop/p/${product.slug}${guest?.occasion ? `?occasion=${guest.occasion}` : ""}`)} className="group flex flex-col gap-2.5 no-underline">
      <div className="relative">
        <ShopImg
          src={guest?.image ?? product.image}
          alt={product.name}
          eager={eager}
          fit={underBadge ? "contain" : "cover"}
          className={`block aspect-square w-full rounded-[14px] transition-transform group-hover:scale-[1.01] ${underBadge ? "bg-white! pt-10" : ""}`}
        />
        {hasChip ? (
          <span className="absolute top-3 left-3 flex flex-wrap gap-1.5">
            {/* First arrived within 30 days and in stock (`newArrivals.ts`). */}
            {chips.isNew ? (
              <span className="rounded-full bg-(--gold) px-2.5 py-1 text-xs font-bold text-(--ink)">{shopT(lang)("newBadge")}</span>
            ) : null}
            {chips.badge ? (
              <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold text-(--ink)">{chips.badge}</span>
            ) : null}
          </span>
        ) : null}
      </div>
      <span className="text-[15px] leading-snug font-bold sm:text-base">{product.name}</span>
      <span className="text-sm text-(--muted2)">{product.subtitle}</span>
      <span className="text-[17px] font-extrabold sm:text-lg">{productPriceLabel(product, lang)}</span>
      {product.madeToOrder ? (
        <span className="text-[13px] font-semibold text-(--warn)">
          {shopT(lang)("madeToOrder", { days: product.madeToOrderDays ?? SHOP_MADE_TO_ORDER_DAYS })}
        </span>
      ) : null}
    </Link>
  );
}
