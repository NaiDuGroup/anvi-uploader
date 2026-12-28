import type { Metadata } from "next";
import { AccountFilesClient } from "@/components/shop/account/AccountForms";
import { AccountShell } from "@/components/shop/account/AccountShell";
import { listAccountFiles } from "@/lib/shop/account/data";
import { requireShopCustomer } from "@/lib/shop/account/pageAuth";
import { shopT } from "@/lib/storefront/i18n";
import { getShopLang } from "@/lib/storefront/lang";
import { SHOP_PRIVATE_ROBOTS } from "@/lib/storefront/shopSeo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: shopT(await getShopLang())("accFiles"), robots: SHOP_PRIVATE_ROBOTS };
}

/** `/cont/fisiere`: the account's stored order files (delete). */
export default async function ShopAccountFilesPage() {
  const me = await requireShopCustomer("/cont/fisiere");
  const t = shopT(await getShopLang());
  const files = await listAccountFiles(me.id);
  return (
    <AccountShell current="files">
      <h1 className="m-0 text-[28px] font-extrabold sm:text-4xl">{t("accFiles")}</h1>
      <p className="m-0 text-sm leading-relaxed text-(--muted2)">{t("accFilesNote")}</p>
      <AccountFilesClient initial={files} />
    </AccountShell>
  );
}
