import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/shop/JsonLd";
import { CatalogError } from "@/components/shop/CatalogError";
import { ProductCard } from "@/components/shop/ProductCard";
import { ChevronDownIcon } from "@/components/shop/ShopIcons";
import { ShopImg } from "@/components/shop/ShopImg";
import { tryLoadShopCatalog } from "@/lib/storefront/catalog";
import { PS_CATEGORY_SLUG } from "@/lib/storefront/printShop/config";
import { loadShopNav } from "@/lib/storefront/shopNavServer";
import { printShopListing } from "@/lib/storefront/printShop/listing";
import { loadPsDisplayContext } from "@/lib/shop/printShopLine";
import { SHOP_POPULAR_SLUGS } from "@/lib/storefront/catalogConfig";
import { shopT } from "@/lib/storefront/i18n";
import { sortNewArrivalsFirst } from "@/lib/storefront/newArrivals";
import { HOME_SEO, printSeoMeta } from "@/lib/storefront/printSeo";
import { getShopLang } from "@/lib/storefront/lang";
import { getShopBase } from "@/lib/storefront/shopBase";
import { shopHref } from "@/lib/storefront/shopHost";
import type { ShopProduct } from "@/lib/storefront/types";
import { loadShopContacts } from "@/lib/storefront/contacts";
import { localBusinessJsonLd, shopPageMetadata } from "@/lib/storefront/shopSeo";
import { safeHttpUrl } from "@/lib/studioInfo/studioInfo";
import { isShopPayOnDelivery } from "@/lib/shop/payOnDelivery";

export const dynamic = "force-dynamic";

/** «Tipografie» row of the home page, in order; phones show the first `PRINT_ON_PHONE`. */
const HOME_PRINT_SLUGS: readonly string[] = [
  "carti-de-vizita",
  "flyere",
  "invitatii",
  "calendare-poster",
  "stickere-uv-dtf",
  "stickere-pe-foaie",
  "carti-postale",
  "meniuri",
];
const PRINT_ON_PHONE = 4;

export async function generateMetadata(): Promise<Metadata> {
  const lang = await getShopLang();
  // Image: the generated `opengraph-image` of /shop (logo, navy, gold).
  return shopPageMetadata({
    ...printSeoMeta(HOME_SEO, lang),
    path: "/",
    lang,
    absoluteTitle: true,
    ownImage: true,
  });
}

/**
 * Category name for a narrow tile. Safari's automatic hyphens cut words that fit
 * («docu-mente»), so only the words wider than a phone tile get a break point.
 */
function tileLabel(name: string): string {
  return name.replace("Широкоформатная", "Широко\u00ADформатная").replace("Полиграфия", "Поли\u00ADграфия");
}

export default async function ShopHomePage() {
  const lang = await getShopLang();
  const t = shopT(lang);
  const base = await getShopBase();
  const href = (p: string) => shopHref(base, p);
  const catalog = await tryLoadShopCatalog(lang);
  if (!catalog) return <CatalogError lang={lang} />;
  const contacts = await loadShopContacts();
  const nav = await loadShopNav(lang);

  // Sold-out products keep their page but are not listed.
  const listed: ShopProduct[] = catalog.products.filter((p) => p.available);
  const bySlug = new Map(listed.map((p) => [p.slug, p]));
  const popular: ShopProduct[] = SHOP_POPULAR_SLUGS.map((s) => bySlug.get(s)).filter((p): p is ShopProduct => !!p);
  // The rest of the catalog: new arrivals first («Nou», newest on top), as the section pages.
  const rest: ShopProduct[] = sortNewArrivalsFirst(listed.filter((p) => !SHOP_POPULAR_SLUGS.includes(p.slug)));
  // «от N лей / шт.» with the database's price settings (invitations and menus: «Исключения из формулы»).
  const printBySlug = new Map(printShopListing(lang, { ctx: await loadPsDisplayContext() }).map((p) => [p.slug, p]));
  const printShop: ShopProduct[] = HOME_PRINT_SLUGS.map((s) => printBySlug.get(s)).filter((p): p is ShopProduct => !!p);
  // Print and gifts, as the headline says: business cards, then the first catalog products.
  const heroImages: ShopProduct[] = [...printShop.slice(0, 1), ...popular.slice(0, 3)];

  return (
    <main className="mx-auto flex max-w-[1320px] flex-col gap-10 px-4 pt-4 sm:px-6 sm:pt-8 md:gap-16">
      <JsonLd
        data={localBusinessJsonLd({
          companyName: contacts.companyName,
          idno: contacts.idno,
          address: contacts.address,
          mainPhone: contacts.mainPhone,
          mapUrl: safeHttpUrl(contacts.mapUrl),
          hours: contacts.hours,
          description: printSeoMeta(HOME_SEO, lang).description,
        })}
      />
      <section className="grid items-center gap-4 rounded-[20px] bg-(--soft) p-5 sm:gap-8 sm:p-10 lg:grid-cols-[1.05fr_1fr] lg:gap-10 lg:p-12">
        <div className="flex flex-col gap-3.5 sm:gap-5">
          <span className="self-start rounded-full bg-(--gold) px-3 py-1.5 text-[13px] font-bold text-(--ink)">
            {t("heroBadge")}
          </span>
          <h1 className="m-0 text-[28px] leading-[1.1] font-extrabold tracking-[-0.02em] sm:text-[44px] lg:text-[52px]">
            {t("heroTitle")}
          </h1>
          <p className="m-0 max-w-[520px] text-[15px] leading-normal text-(--muted) sm:text-lg sm:leading-relaxed">{t((await isShopPayOnDelivery()) ? "heroTextOnDelivery" : "heroText")}</p>
          <div className="flex flex-wrap gap-2.5 sm:gap-3">
            <a href="#catalog" className="shop-btn-dark rounded-xl bg-(--ink) px-5 py-3 sm:px-6 sm:py-3.5 font-bold no-underline">
              {t("heroCta")}
            </a>
            <Link
              href={href("/shop/companii")}
              className="rounded-xl border-[1.5px] border-(--line2) bg-white px-5 py-3 font-bold no-underline sm:px-6 sm:py-3.5"
            >
              {t("heroCompanyCta")}
            </Link>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-2 sm:gap-3.5">
          {heroImages.map((p) => (
            <Link key={p.slug} href={href(`/shop/p/${p.slug}`)} aria-label={p.name}>
              <ShopImg src={p.image} alt="" eager className="aspect-square w-full rounded-[14px] bg-white" />
            </Link>
          ))}
        </div>
      </section>

      <section id="catalog" aria-labelledby="h-cat" className="flex scroll-mt-4 flex-col gap-5">
        <h2 id="h-cat" className="m-0 text-2xl font-extrabold sm:text-[28px]">
          {t("categories")}
        </h2>
        {/* Grouped like the header's «Catalog» menu (`buildShopNav`); the seasonal tile opens the gifts. */}
        {nav.groups.map((g) => {
          const tiles = g.id === "photo-gifts" && nav.seasonal ? [nav.seasonal, ...g.links] : g.links;
          return (
            <div key={g.id} className="flex flex-col gap-3">
              <h3 className="m-0 text-base font-extrabold text-(--muted) sm:text-lg">{g.title}</h3>
              <div className={`grid gap-3.5 ${tiles.length === 7 ? "grid-cols-4 lg:grid-cols-7" : `sm:grid-cols-6 ${tiles.length === 4 ? "grid-cols-4" : "grid-cols-3"}`}`}>
                {tiles.map((c) => (
                  <Link key={c.key} href={href(c.path)} className="flex flex-col items-center gap-2.5 text-center no-underline">
                    <ShopImg src={c.image} alt="" className="aspect-square w-full rounded-full" />
                    <span className={`w-full text-sm font-bold hyphens-manual break-words ${nav.seasonal?.key === c.key ? "text-[#1f5d99]" : ""}`}>{tileLabel(c.name)}</span>
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </section>

      <section id="popular" aria-labelledby="h-pop" className="flex scroll-mt-4 flex-col gap-5">
        <h2 id="h-pop" className="m-0 text-2xl font-extrabold sm:text-[28px]">
          {t("popular")}
        </h2>
        <div className="grid grid-cols-2 gap-x-3.5 gap-y-6 lg:grid-cols-4 lg:gap-5">
          {popular.map((p) => (
            <ProductCard key={p.slug} product={p} lang={lang} base={base} />
          ))}
        </div>
      </section>

      <section aria-labelledby="h-print-shop" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="h-print-shop" className="m-0 text-2xl font-extrabold sm:text-[28px]">
            {t("psHomeTitle")}
          </h2>
          <Link href={href(`/shop/${PS_CATEGORY_SLUG}`)} className="font-bold underline">
            {t("psHomeAll")}
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-x-3.5 gap-y-6 lg:grid-cols-4 lg:gap-5">
          {printShop.map((p, i) => (
            <div key={p.slug} className={i >= PRINT_ON_PHONE ? "max-sm:hidden" : undefined}>
              <ProductCard product={p} lang={lang} base={base} />
            </div>
          ))}
        </div>
      </section>

      {/* The rest of the catalog: a native disclosure, so the links are in the server HTML and it works without JS. */}
      {rest.length > 0 ? (
        <details data-all-catalog className="group">
          <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 rounded-2xl border-[1.5px] border-(--line2) px-5 py-4 hover:border-(--ink) [&::-webkit-details-marker]:hidden">
            <span className="flex flex-col gap-0.5">
              <h2 className="m-0 text-xl font-extrabold sm:text-[28px]">{t("allCatalog")}</h2>
              <span className="text-sm text-(--muted)">{t("allCatalogMore", { n: rest.length })}</span>
            </span>
            <ChevronDownIcon size={24} className="flex-none transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-6 grid grid-cols-2 gap-x-3.5 gap-y-6 lg:grid-cols-4 lg:gap-5">
            {rest.map((p) => (
              <ProductCard key={p.slug} product={p} lang={lang} base={base} />
            ))}
          </div>
        </details>
      ) : null}

      <section aria-labelledby="h-how" className="flex flex-col gap-5">
        <h2 id="h-how" className="m-0 text-2xl font-extrabold sm:text-[28px]">
          {t("howItWorks")}
        </h2>
        <ol className="m-0 grid list-none gap-3 p-0 md:grid-cols-3 md:gap-5">
          {(
            [
              ["step1Title", "step1Text"],
              ["step2Title", "step2Text"],
              ["step3Title", "step3Text"],
            ] as const
          ).map(([title, text], i) => (
            <li key={title} className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 rounded-2xl border-[1.5px] border-(--line) p-4 md:flex md:flex-col md:items-start md:gap-2.5 md:p-6">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-(--gold) font-extrabold">{i + 1}</span>
              <b className="text-lg">{t(title)}</b>
              <span className="col-start-2 leading-normal text-(--muted) max-md:text-[15px]">{t(text)}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-6 rounded-[20px] bg-(--ink) p-7 text-white sm:p-11">
        <div className="flex max-w-[640px] flex-col gap-3">
          <span className="text-sm font-bold tracking-[0.08em] text-(--gold) uppercase">{t("companyEyebrow")}</span>
          <h2 className="m-0 text-[26px] leading-tight font-extrabold sm:text-[34px]">{t("companyTitle")}</h2>
          <p className="m-0 text-base leading-relaxed text-[#c9d1de] sm:text-[17px]">{t("companyText")}</p>
        </div>
        <Link href={href("/shop/companii")} className="shop-btn-gold rounded-xl bg-(--gold) px-7 py-4 font-extrabold no-underline">
          {t("companyCta")}
        </Link>
      </section>
    </main>
  );
}
