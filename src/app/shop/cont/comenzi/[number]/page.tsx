import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RepeatOrderButton } from "@/components/shop/account/AccountClients";
import { AccountShell } from "@/components/shop/account/AccountShell";
import { OrderStatusClient } from "@/components/shop/OrderStatusClient";
import { loadAccountOrder } from "@/lib/shop/account/data";
import { requireShopCustomer } from "@/lib/shop/account/pageAuth";
import { loadShopContacts } from "@/lib/storefront/contacts";
import { shopT } from "@/lib/storefront/i18n";
import { getShopLang } from "@/lib/storefront/lang";
import { getShopHref } from "@/lib/storefront/shopBase";
import { formatShopHours } from "@/lib/storefront/studioText";
import { safeHttpUrl, telegramHref, viberHref } from "@/lib/studioInfo/studioInfo";
import { SHOP_PRIVATE_ROBOTS } from "@/lib/storefront/shopSeo";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ number: string }> };

export async function generateMetadata(): Promise<Metadata> {
  return { title: shopT(await getShopLang())("myOrder"), robots: SHOP_PRIVATE_ROBOTS };
}

/**
 * `/cont/comenzi/[number]`: one own order — the public order view (status,
 * EVS tracking, delivery, lines, «Plătește acum») + its files + «Repetă comanda».
 * Another account's order number answers 404.
 */
export default async function ShopAccountOrderPage({ params }: Props) {
  const { number } = await params;
  const me = await requireShopCustomer(`/cont/comenzi/${encodeURIComponent(number)}`);
  const lang = await getShopLang();
  const t = shopT(lang);
  const href = await getShopHref();
  const n = /^\d{1,9}$/.test(number) ? Number(number) : NaN;
  const order = await loadAccountOrder(me.id, n, lang);
  if (!order) notFound();
  const contacts = await loadShopContacts();
  const viber = contacts.wholesale.find((c) => c.viber) ?? null;
  const telegram = contacts.wholesale.find((c) => c.telegram) ?? null;
  const pickup = { address: contacts.address, hours: formatShopHours(contacts.hours, lang), mapUrl: safeHttpUrl(contacts.mapUrl) };
  return (
    <AccountShell current="orders" inner>
      <div className="flex max-w-[860px] items-start justify-between gap-3">
        <Link href={href("/shop/cont/comenzi")} className="inline-flex min-h-11 items-center text-sm font-semibold">
          ← {t("myOrders")}
        </Link>
        <RepeatOrderButton orderNumber={order.view.orderNumber} compact />
      </div>
      <OrderStatusClient
        token={order.publicToken}
        viberHref={viber ? viberHref(viber.phone) : null}
        telegramHref={telegram ? telegramHref(telegram.phone) : null}
        pickup={pickup}
        phone={contacts.mainPhone || null}
      />
      {order.files.length ? (
        <section aria-labelledby="acc-order-files" className="flex max-w-[860px] flex-col gap-2">
          <h2 id="acc-order-files" className="m-0 text-xl font-extrabold">
            {t("accOrderFiles")}
          </h2>
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-(--muted)">
            {order.files.map((f, i) => (
              <li key={`${f.name}-${i}`}>
                {f.name}
                {f.available ? null : <span className="text-(--muted2)"> — {t("accFileGone")}</span>}
              </li>
            ))}
          </ul>
          <Link href={href("/shop/cont/fisiere")} className="self-start text-sm font-semibold">
            {t("accFiles")} →
          </Link>
        </section>
      ) : null}
    </AccountShell>
  );
}
