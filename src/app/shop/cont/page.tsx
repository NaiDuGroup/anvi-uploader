import { TurnstileScope } from "@/components/turnstile/TurnstileScope";
import type { Metadata } from "next";
import Link from "next/link";
import { AccountLogin, RepeatOrderButton } from "@/components/shop/account/AccountClients";
import { AccountBrandLogo, AccountFileThumb } from "@/components/shop/account/AccountFileThumb";
import { LiveOrderCard, OrderPhoto, OrderStatusPill, orderName, type StudioContactLink } from "@/components/shop/account/AccountOrderBits";
import { AccountShell } from "@/components/shop/account/AccountShell";
import { ProductCard } from "@/components/shop/ProductCard";
import { ChevronRightIcon } from "@/components/shop/ShopIcons";
import { loadAccountHome, ownsReusableShopFile } from "@/lib/shop/account/data";
import { homeSummary } from "@/lib/shop/account/homeRules";
import { getShopCustomer } from "@/lib/shop/account/session";
import { safeShopNext } from "@/lib/shop/account/tokens";
import { tryLoadShopCatalog } from "@/lib/storefront/catalog";
import { SHOP_POPULAR_SLUGS } from "@/lib/storefront/catalogConfig";
import { loadShopContacts, type ShopContacts } from "@/lib/storefront/contacts";
import { studioEditorPath } from "@/lib/storefront/design";
import { formatOrderDate, formatPrice } from "@/lib/storefront/format";
import { shopT } from "@/lib/storefront/i18n";
import { getShopLang } from "@/lib/storefront/lang";
import { getShopBase, getShopHref } from "@/lib/storefront/shopBase";
import { SHOP_PRIVATE_ROBOTS } from "@/lib/storefront/shopSeo";
import type { ShopProduct } from "@/lib/storefront/types";
import { studioCardAllowed } from "@/lib/studio/flagServer";
import { STUDIO_COLOR_FIELD_KEYS, parseStudioFields } from "@/lib/studio/smartFields";
import { formatPhone, telHref, telegramHref, viberHref } from "@/lib/studioInfo/studioInfo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: shopT(await getShopLang())("account"), robots: SHOP_PRIVATE_ROBOTS };
}

type Props = { searchParams: Promise<{ next?: string }> };

/** `/cont`: login (e-mail → link + code) or, signed in, the account home. */
export default async function ShopAccountPage({ searchParams }: Props) {
  const lang = await getShopLang();
  const t = shopT(lang);
  const href = await getShopHref();
  const me = await getShopCustomer();
  const next = safeShopNext((await searchParams).next);
  if (!me) {
    return (
      <main className="mx-auto flex max-w-[860px] flex-col gap-5 px-4 pt-6 pb-12 sm:px-6 sm:pt-10">
        <h1 className="m-0 text-[28px] font-extrabold sm:text-4xl">{t("accLoginTitle")}</h1>
        <AccountLogin next={next} />
        <TurnstileScope action="login" lang={lang} />
      </main>
    );
  }
  const base = await getShopBase();
  const [home, contacts] = await Promise.all([loadAccountHome(me.id, lang), loadShopContacts()]);
  const { live, others, repeat, files } = home;
  const isNew: boolean = !live && repeat.length === 0;
  const popular: ShopProduct[] = isNew ? popularProducts((await tryLoadShopCatalog(lang))?.products ?? []) : [];
  const orderHref = (n: number) => href(`/shop/cont/comenzi/${n}`);
  const brand = brandOf(me.studioFields);
  // Shown only while an order still keeps the file (`studio-fields/logo` checks the same).
  const brandLogo: boolean = brand.logoKey != null && (await ownsReusableShopFile(me.id, brand.logoKey));
  const hasBrand: boolean = brandLogo || brand.colors.length > 0;
  const brandHref: string | null = hasBrand && (await studioCardAllowed()) ? href(studioEditorPath("card")) : null;
  const newDesignHref = href("/shop#catalog");
  return (
    <AccountShell current="home">
      <div className="@container flex flex-col gap-7 sm:gap-9">
        <div className="flex flex-col gap-3.5 @2xl:flex-row @2xl:items-center @2xl:justify-between @2xl:gap-5">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="m-0 text-[28px] leading-tight font-extrabold tracking-[-0.02em] break-words sm:text-[38px]">
              {me.name?.trim() ? t("accHello", { name: me.name.trim().split(/\s+/)[0]! }) : t("account")}
            </h1>
            {isNew ? null : <p className="m-0 text-[17px] text-(--muted)">{homeSummary(home.activeStatuses, t)}</p>}
            <span className="text-sm break-words text-(--muted2)">{t("accSignedInAs", { email: me.email })}</span>
          </div>
          <Link
            href={newDesignHref}
            className="shop-btn-dark inline-flex min-h-12 flex-none items-center justify-center rounded-xl bg-(--ink) px-5 text-[15px] font-bold no-underline"
          >
            {t("accNewDesign")}
          </Link>
        </div>

        {live ? <LiveOrderCard order={live} lang={lang} orderHref={orderHref(live.orderNumber)} contacts={studioLinks(contacts)} /> : null}

        {others.length ? (
          <section aria-labelledby="acc-others" className="flex flex-col gap-3.5">
            <SectionHead id="acc-others" title={t("accOtherActive")} href={href("/shop/cont/comenzi")} link={t("accAllOrders")} />
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {others.map((o) => (
                <li key={o.orderNumber}>
                  <Link
                    href={orderHref(o.orderNumber)}
                    className="flex min-h-16 items-center gap-3.5 rounded-2xl border-[1.5px] border-(--line) p-2.5 pr-4 no-underline hover:border-(--ink)"
                  >
                    <OrderPhoto src={o.photos[0] ?? null} className="h-14 w-14 flex-none rounded-[10px]" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1 @xl:flex-row @xl:items-center @xl:gap-4">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <b className="leading-snug break-words">{orderName(o, lang)}</b>
                        {o.title ? <span className="text-sm text-(--muted2)">{t("orderNumberShort", { number: o.orderNumber })}</span> : null}
                      </span>
                      <span className="flex">
                        <OrderStatusPill order={o} lang={lang} />
                      </span>
                    </span>
                    <ChevronRightIcon size={20} className="flex-none text-(--muted2)" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {repeat.length ? (
          <section aria-labelledby="acc-repeat" className="flex flex-col gap-3.5">
            <SectionHead id="acc-repeat" title={t("accOrderAgain")} href={href("/shop/cont/comenzi")} link={t("accAllOrders")} />
            <ul className={STRIP + " auto-cols-[235px] @2xl:grid-cols-3 @2xl:gap-4.5"}>
              {repeat.map((o) => (
                <li key={o.orderNumber} className="flex flex-col">
                  <Link href={orderHref(o.orderNumber)} className="flex flex-col gap-0.5 no-underline">
                    <OrderPhoto src={o.photos[0] ?? null} className="mb-2 aspect-[1.35] w-full rounded-2xl border-[1.5px] border-(--line) p-2.5" />
                    <b className="leading-snug break-words">{orderName(o, lang)}</b>
                    <span className="text-sm text-(--muted2)">{formatOrderDate(o.createdAt, lang)}</span>
                  </Link>
                  <div className="mt-auto flex items-start justify-between gap-3 pt-2">
                    <b className="flex min-h-11 items-center text-[17px] whitespace-nowrap">{formatPrice(o.total, lang)}</b>
                    <RepeatOrderButton orderNumber={o.orderNumber} compact />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {isNew ? (
          <section aria-labelledby="acc-first" className="flex flex-col gap-5">
            <div className="flex flex-col gap-1.5 rounded-[20px] bg-(--soft) p-5 sm:p-7">
              <h2 id="acc-first" className="m-0 text-[22px] leading-tight font-extrabold">
                {t("accFirstTitle")}
              </h2>
              <p className="m-0 leading-relaxed text-(--muted)">{t("accFirstText")}</p>
              <p className="m-0 text-sm text-(--muted2)">{t("accOrdersHint", { email: me.email })}</p>
            </div>
            {popular.length ? (
              <div className="grid grid-cols-2 gap-x-3.5 gap-y-6 @2xl:grid-cols-4 @2xl:gap-5">
                {popular.map((p) => (
                  <ProductCard key={p.slug} product={p} lang={lang} base={base} />
                ))}
              </div>
            ) : null}
          </section>
        ) : null}

        {files.length || hasBrand ? (
          <div className={`grid grid-cols-[minmax(0,1fr)] gap-7 ${files.length && hasBrand ? "@3xl:grid-cols-[minmax(0,1fr)_290px]" : ""}`}>
            {files.length ? (
              <section aria-labelledby="acc-designs" className="flex flex-col gap-3.5">
                <SectionHead id="acc-designs" title={t("accDesigns")} href={href("/shop/cont/fisiere")} link={t("accAllFiles")} />
                <ul className={STRIP + " auto-cols-[130px] @2xl:grid-cols-4"}>
                  {files.map((f) => (
                    <li key={f.key} className="flex min-w-0 flex-col gap-2">
                      <AccountFileThumb file={f} className="aspect-square w-full rounded-2xl" />
                      <span title={f.name} className="line-clamp-2 text-sm leading-snug font-semibold break-words">
                        {f.caption}
                      </span>
                    </li>
                  ))}
                  {files.length < 4 ? (
                    <li>
                      <Link href={newDesignHref} aria-label={t("accNewDesign")} className="flex flex-col gap-2 no-underline">
                        <span aria-hidden className="grid aspect-square w-full place-items-center rounded-2xl border-2 border-dashed border-(--line2) text-[38px] leading-none text-(--muted2)">
                          +
                        </span>
                        <span className="text-sm font-semibold">{t("accNewTile")}</span>
                      </Link>
                    </li>
                  ) : null}
                </ul>
              </section>
            ) : null}
            {hasBrand ? (
              <section aria-labelledby="acc-brand" className="flex flex-col items-start gap-4 rounded-[20px] bg-(--soft) p-5.5">
                <div className="flex flex-col gap-1.5">
                  <h2 id="acc-brand" className="m-0 text-[22px] font-extrabold">
                    {t("accBrand")}
                  </h2>
                  <p className="m-0 text-[15px] leading-normal text-(--muted)">{t("accBrandText")}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {brandLogo ? <AccountBrandLogo alt={t("accBrandLogo")} /> : null}
                  {brand.colors.map((c) => (
                    <span key={c} aria-hidden title={c} className="h-8 w-8 rounded-full border border-(--line2)" style={{ background: c }} />
                  ))}
                </div>
                {brandHref ? (
                  <Link href={brandHref} className="inline-flex min-h-11 items-center rounded-xl border-[1.5px] border-(--line2) bg-white px-5 text-[15px] font-bold no-underline">
                    {t("accBrandEdit")}
                  </Link>
                ) : null}
              </section>
            ) : null}
          </div>
        ) : null}
      </div>
    </AccountShell>
  );
}

/** Cards in a row that scrolls sideways on a phone and is a grid on a wide page. */
const STRIP =
  "shop-no-scrollbar m-0 -mx-4 grid list-none grid-flow-col gap-3.5 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6 @2xl:mx-0 @2xl:grid-flow-row @2xl:auto-cols-auto @2xl:overflow-visible @2xl:p-0";

function SectionHead({ id, title, href, link }: { id: string; title: string; href: string; link: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 id={id} className="m-0 text-[22px] leading-tight font-extrabold">
        {title}
      </h2>
      <Link href={href} className="inline-flex min-h-11 flex-none items-center font-bold text-(--muted)! underline decoration-(--line2) decoration-2 underline-offset-4">
        {link}
      </Link>
    </div>
  );
}

function popularProducts(products: readonly ShopProduct[]): ShopProduct[] {
  const listed = products.filter((p) => p.available);
  const popular = SHOP_POPULAR_SLUGS.map((s) => listed.find((p) => p.slug === s)).filter((p): p is ShopProduct => !!p);
  return [...popular, ...listed.filter((p) => !popular.includes(p))].slice(0, 4);
}

/** Saved in the Studio's «Datele tale»: the durable logo and the brand colours. */
function brandOf(studioFields: unknown): { logoKey: string | null; colors: string[] } {
  const f = parseStudioFields(studioFields);
  const colors = STUDIO_COLOR_FIELD_KEYS.map((k) => f[k]).filter((c): c is string => !!c);
  return { logoKey: f.logo?.key ?? null, colors: [...new Set(colors)] };
}

/** The same chats as on the order page, and the studio's phone. */
function studioLinks(contacts: ShopContacts): StudioContactLink[] {
  const viber = contacts.wholesale.find((c) => c.viber);
  const telegram = contacts.wholesale.find((c) => c.telegram);
  return [
    ...(viber ? [{ label: "Viber", href: viberHref(viber.phone) }] : []),
    ...(telegram ? [{ label: "Telegram", href: telegramHref(telegram.phone) }] : []),
    ...(contacts.mainPhone ? [{ label: formatPhone(contacts.mainPhone), href: telHref(contacts.mainPhone) }] : []),
  ];
}
