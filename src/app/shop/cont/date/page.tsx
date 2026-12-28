import type { Metadata } from "next";
import { AccountDetailsForm } from "@/components/shop/account/AccountForms";
import { AccountShell } from "@/components/shop/account/AccountShell";
import { requireShopCustomer } from "@/lib/shop/account/pageAuth";
import { accountCheckoutDraft } from "@/lib/storefront/checkoutDraft";
import { shopT } from "@/lib/storefront/i18n";
import { getShopLang } from "@/lib/storefront/lang";
import { SHOP_PRIVATE_ROBOTS } from "@/lib/storefront/shopSeo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: shopT(await getShopLang())("accDetails"), robots: SHOP_PRIVATE_ROBOTS };
}

/** `/cont/date`: name, phone and saved delivery address of the account. */
export default async function ShopAccountDetailsPage() {
  const me = await requireShopCustomer("/cont/date");
  const t = shopT(await getShopLang());
  return (
    <AccountShell current="details">
      <h1 className="m-0 text-[28px] font-extrabold sm:text-4xl">{t("accDetails")}</h1>
      <AccountDetailsForm initial={accountCheckoutDraft(me)} />
    </AccountShell>
  );
}
