import type { Metadata } from "next";
import Link from "next/link";
import { RepeatOrderButton } from "@/components/shop/account/AccountClients";
import { OrderPhoto, OrderStatusPill, orderName } from "@/components/shop/account/AccountOrderBits";
import { AccountShell } from "@/components/shop/account/AccountShell";
import { listAccountOrders } from "@/lib/shop/account/data";
import { requireShopCustomer } from "@/lib/shop/account/pageAuth";
import { formatOrderDate, formatPrice } from "@/lib/storefront/format";
import { shopT } from "@/lib/storefront/i18n";
import { getShopLang } from "@/lib/storefront/lang";
import { getShopHref } from "@/lib/storefront/shopBase";
import { SHOP_PRIVATE_ROBOTS } from "@/lib/storefront/shopSeo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: shopT(await getShopLang())("myOrders"), robots: SHOP_PRIVATE_ROBOTS };
}

const ORDERS_SHOWN = 50;
/** `?all=1`: more than any customer has, still a bounded query. */
const ORDERS_MAX = 500;

/** `/cont/comenzi`: the signed-in customer's storefront orders, newest first. */
export default async function ShopAccountOrdersPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const me = await requireShopCustomer("/cont/comenzi");
  const lang = await getShopLang();
  const t = shopT(lang);
  const href = await getShopHref();
  const all: boolean = (await searchParams).all === "1";
  const max: number = all ? ORDERS_MAX : ORDERS_SHOWN;
  const found = await listAccountOrders(me.id, lang, max + 1);
  const orders = found.slice(0, max);
  return (
    <AccountShell current="orders">
      <h1 className="m-0 text-[28px] font-extrabold sm:text-4xl">{t("myOrders")}</h1>
      {orders.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p className="m-0 text-lg text-(--muted)">{t("accOrdersEmpty")}</p>
          <p className="m-0 text-sm text-(--muted2)">{t("accOrdersHint", { email: me.email })}</p>
          <Link href={href("/shop")} className="shop-btn-dark rounded-xl bg-(--ink) px-6 py-3.5 font-bold no-underline">
            {t("cartEmptyCta")}
          </Link>
        </div>
      ) : (
        <ul className="@container m-0 flex list-none flex-col gap-3 p-0">
          {orders.map((o) => (
            // The whole card opens the order (the title's link is stretched over it); «Repetă» stays above.
            <li
              key={o.orderNumber}
              className="relative flex flex-col gap-3 rounded-2xl border-[1.5px] border-(--line) p-3 hover:border-(--ink) @2xl:flex-row @2xl:items-center @2xl:gap-5 @2xl:pr-5"
            >
              <div className="flex min-w-0 flex-1 items-start gap-3.5 @2xl:items-center @2xl:gap-5">
                <span className="relative flex-none">
                  <OrderPhoto src={o.photos[0] ?? null} className="h-[84px] w-[84px] rounded-xl border-[1.5px] border-(--line) p-1 @2xl:h-24 @2xl:w-24" />
                  {o.photos.length > 1 ? (
                    <span aria-hidden className="absolute right-1.5 bottom-1.5 rounded-full bg-(--ink) px-1.5 py-0.5 text-xs font-bold text-white">
                      +{o.photos.length - 1}
                    </span>
                  ) : null}
                </span>
                <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                  <OrderStatusPill order={o} lang={lang} />
                  <Link href={href(`/shop/cont/comenzi/${o.orderNumber}`)} className="text-[17px] leading-snug font-extrabold break-words no-underline after:absolute after:inset-0 after:rounded-2xl">
                    {orderName(o, lang)}
                  </Link>
                  <span className="flex flex-wrap gap-x-3 text-sm text-(--muted)">
                    {o.title ? <span className="whitespace-nowrap">{t("orderNumberShort", { number: o.orderNumber })}</span> : null}
                    <span className="whitespace-nowrap">{formatOrderDate(o.createdAt, lang)}</span>
                  </span>
                  {o.trackingNumber ? <span className="text-sm break-all text-(--muted)">{t("accTracking", { n: o.trackingNumber })}</span> : null}
                </div>
              </div>
              <div className="flex items-start justify-between gap-4 max-@2xl:pl-[98px] @2xl:flex-none">
                <b className={`flex items-center text-[17px] whitespace-nowrap ${o.status === "delivered" ? "min-h-11" : ""}`}>{formatPrice(o.total, lang)}</b>
                {o.status === "delivered" ? (
                  <div className="relative z-10">
                    <RepeatOrderButton orderNumber={o.orderNumber} compact />
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {!all && found.length > max ? (
        <Link
          href={href("/shop/cont/comenzi?all=1")}
          scroll={false}
          className="inline-flex min-h-12 items-center self-center rounded-xl border-[1.5px] border-(--line2) px-6 font-bold no-underline hover:border-(--ink)"
        >
          {t("accShowAllOrders")}
        </Link>
      ) : null}
    </AccountShell>
  );
}
