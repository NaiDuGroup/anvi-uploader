import Link from "next/link";
import { shopT } from "@/lib/storefront/i18n";
import { getShopLang } from "@/lib/storefront/lang";
import { getShopHref } from "@/lib/storefront/shopBase";
import { AccountMenuRow, LogoutButton } from "./AccountClients";

export type AccountSection = "home" | "orders" | "files" | "details";

const itemCls = "inline-flex min-h-11 flex-none items-center rounded-xl px-3.5 text-[15px] whitespace-nowrap no-underline lg:min-h-12 lg:px-4 lg:text-base";

/**
 * Frame of the signed-in account pages: the menu on the left (phone: a row that
 * scrolls sideways) and the page. `inner`: a page below the section (one order),
 * so its menu item is marked but is not the page itself.
 */
export async function AccountShell({ current, inner = false, children }: { current: AccountSection; inner?: boolean; children: React.ReactNode }) {
  const t = shopT(await getShopLang());
  const href = await getShopHref();
  const items: { id: AccountSection; path: string; label: string }[] = [
    { id: "home", path: "/shop/cont", label: t("home") },
    { id: "orders", path: "/shop/cont/comenzi", label: t("navOrders") },
    { id: "files", path: "/shop/cont/fisiere", label: t("accFiles") },
    { id: "details", path: "/shop/cont/date", label: t("accDetails") },
  ];
  return (
    <div className="mx-auto grid max-w-[1320px] grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-5 px-4 pt-3.5 pb-12 sm:px-6 lg:grid-cols-[200px_minmax(0,1fr)] lg:pt-8">
      <nav aria-label={t("accNavLabel")} className="-mx-4 sm:-mx-6 lg:mx-0">
        {/* Vertical padding keeps the focus ring inside the scrolling row. */}
        <AccountMenuRow className="shop-no-scrollbar m-0 flex list-none items-center gap-1 overflow-x-auto px-4 py-1 sm:px-6 lg:flex-col lg:items-stretch lg:overflow-visible lg:p-0">
          {items.map((it) => (
            <li key={it.id} className="flex flex-none">
              <Link
                href={href(it.path)}
                aria-current={it.id === current ? (inner ? "true" : "page") : undefined}
                className={`${itemCls} lg:w-full ${it.id === current ? "bg-(--soft) font-extrabold" : "font-semibold text-(--muted)!"}`}
              >
                {it.label}
              </Link>
            </li>
          ))}
          <li className="flex flex-none lg:mt-4">
            <LogoutButton className={`${itemCls} font-semibold text-(--muted2) lg:w-full`} />
          </li>
        </AccountMenuRow>
      </nav>
      <main className="flex min-w-0 flex-col gap-5">{children}</main>
    </div>
  );
}
