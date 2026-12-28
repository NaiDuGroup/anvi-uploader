import Link from "next/link";
import type { AccountOrderRow } from "@/lib/shop/account/data";
import { accountStages, accountStatusKey, accountStatusWarns, type AccountStage } from "@/lib/shop/account/homeRules";
import { formatOrderMoment } from "@/lib/storefront/format";
import { shopT, type ShopLang } from "@/lib/storefront/i18n";
import { CheckIcon, ChevronDownIcon, ReceiptIcon } from "../ShopIcons";

/** Product photo on white; without one, a quiet tile with an icon. */
export function OrderPhoto({ src, className = "", eager = false }: { src: string | null; className?: string; eager?: boolean }) {
  if (!src) {
    return (
      <span aria-hidden className={`grid place-items-center bg-(--soft) text-(--muted2) ${className}`}>
        <ReceiptIcon size={28} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- catalog photos are served pre-sized by our file route
    <img src={src} alt="" loading={eager ? "eager" : "lazy"} decoding="async" className={`block bg-white object-contain ${className}`} />
  );
}

export function orderName(o: Pick<AccountOrderRow, "title" | "orderNumber">, lang: ShopLang): string {
  return o.title || shopT(lang)("orderNumberShort", { number: o.orderNumber });
}

export function OrderStatusPill({ order, lang, live = false }: { order: AccountOrderRow; lang: ShopLang; live?: boolean }) {
  const color: string = accountStatusWarns(order.status) ? "bg-(--warn-soft) text-(--warn)" : live ? "bg-(--gold) text-(--ink)" : "bg-(--soft) text-(--ink)";
  return (
    <span className={`inline-flex items-center gap-2 rounded-full font-extrabold ${live ? "px-3.5 py-1.5 text-sm" : "px-2.5 py-1 text-xs"} ${color}`}>
      {live ? <span aria-hidden className="h-2 w-2 flex-none rounded-full bg-current" /> : null}
      {shopT(lang)(accountStatusKey(order))}
    </span>
  );
}

/** Stages of the live order: a column on a narrow card, a row on a wide one. */
function StageTracker({ stages, lang }: { stages: AccountStage[]; lang: ShopLang }) {
  const t = shopT(lang);
  return (
    <ol className="m-0 grid list-none p-0 @lg:grid-cols-4">
      {stages.map((s, i) => (
        <li
          key={s.label}
          aria-current={s.state === "current" ? "step" : undefined}
          className={`relative grid min-h-[46px] grid-cols-[40px_auto_minmax(0,1fr)] items-center gap-y-0.5 @lg:flex @lg:flex-col @lg:items-start @lg:pr-3 ${
            s.state === "todo" ? "text-[#aab5c6]" : "text-white"
          }`}
        >
          {i < stages.length - 1 ? (
            <span
              aria-hidden
              className={`absolute top-1/2 left-3 h-full w-[3px] @lg:top-3 @lg:left-0 @lg:h-[3px] @lg:w-full ${s.state === "done" ? "bg-(--gold)" : "bg-[#3a4760]"}`}
            />
          ) : null}
          <span
            aria-hidden
            className={`relative grid h-[27px] w-[27px] place-items-center rounded-full @lg:mb-2 ${
              s.state === "done"
                ? "bg-(--gold) text-(--ink)"
                : s.state === "current"
                  ? "border-[6px] border-(--gold) bg-(--ink) shadow-[0_0_0_5px_#4b4a35]"
                  : "bg-[#3a4760]"
            }`}
          >
            {s.state === "done" ? <CheckIcon size={15} /> : null}
          </span>
          <b className="leading-tight">{t(s.label)}</b>
          <span className="pl-3 text-right text-sm break-words text-[#c9d1de] @lg:pl-0 @lg:text-left">{s.at ? formatOrderMoment(s.at, lang) : s.state === "current" ? t("accNow") : ""}</span>
        </li>
      ))}
    </ol>
  );
}

export interface StudioContactLink {
  label: string;
  href: string;
}

/** The newest order not delivered yet. `contacts`: the studio's own chats and phone. */
export function LiveOrderCard({
  order,
  lang,
  orderHref,
  contacts,
}: {
  order: AccountOrderRow;
  lang: ShopLang;
  orderHref: string;
  contacts: StudioContactLink[];
}) {
  const t = shopT(lang);
  const stages = accountStages(order);
  const [first = null, second] = order.photos;
  return (
    <section aria-labelledby="acc-live" className="@container overflow-hidden rounded-3xl text-white">
      <div className="@3xl:grid @3xl:grid-cols-[minmax(270px,330px)_minmax(0,1fr)]">
        {second === undefined ? (
          <div className="grid place-items-center bg-[#e9edf3] p-4 @3xl:p-8">
            <OrderPhoto src={first} eager className="aspect-square w-[150px] rounded-[18px] bg-white! p-1.5 @3xl:w-full @3xl:max-w-[250px]" />
          </div>
        ) : (
          <div className="relative flex items-end justify-center gap-3.5 bg-[#e9edf3] p-3.5 @3xl:block @3xl:min-h-[320px] @3xl:p-0">
            <OrderPhoto src={first} eager className="aspect-square w-[150px] rounded-[18px] bg-white! p-1.5 @3xl:absolute @3xl:top-[8%] @3xl:left-[6%] @3xl:w-[62%]" />
            <OrderPhoto
              src={second}
              eager
              className="aspect-square w-[130px] rounded-[18px] bg-white! p-1.5 @3xl:absolute @3xl:right-[6%] @3xl:bottom-[7%] @3xl:w-[46%] @3xl:shadow-[0_0_0_5px_#e9edf3]"
            />
          </div>
        )}
        <div className="flex min-w-0 flex-col justify-center bg-(--ink) p-5 @3xl:px-8 @3xl:py-7">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
            <OrderStatusPill order={order} lang={lang} live />
            <span className="text-[15px] text-[#c9d1de]">{t("orderNumberShort", { number: order.orderNumber })}</span>
          </div>
          <h2 id="acc-live" className="mt-3 mb-5 text-[21px] leading-tight font-extrabold break-words @3xl:text-[26px]">
            {order.title || t("myOrder")}
          </h2>
          {stages ? (
            <StageTracker stages={stages} lang={lang} />
          ) : (
            <p className="m-0 max-w-[520px] leading-relaxed text-[#c9d1de]">{t("stIssue")}</p>
          )}
          {order.trackingNumber ? <p className="m-0 mt-4 text-[15px] break-all text-[#c9d1de]">{t("accTracking", { n: order.trackingNumber })}</p> : null}
          <div className="mt-5 flex flex-col gap-3 @lg:flex-row @lg:flex-wrap @lg:items-start @3xl:mt-7">
            <Link
              href={orderHref}
              className="inline-flex min-h-12 items-center justify-center rounded-xl bg-white px-5 text-[15px] font-bold text-(--ink)! no-underline outline-offset-2 focus-visible:outline-white! hover:bg-(--soft)"
            >
              {t(order.status === "pending_payment" ? "payNow" : "accOpenOrder")}
            </Link>
            {contacts.length ? (
              <details className="group @lg:min-w-[190px]">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-center gap-2 rounded-xl border-[1.5px] border-[#5b6880] px-5 text-[15px] font-bold hover:border-white focus-visible:outline-white! [&::-webkit-details-marker]:hidden">
                  {t("accWriteStudio")}
                  <ChevronDownIcon size={18} className="flex-none group-open:rotate-180" />
                </summary>
                <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0">
                  {contacts.map((c) => (
                    <li key={c.href}>
                      <a
                        href={c.href}
                        {...(c.href.startsWith("https:") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                        className="flex min-h-11 items-center justify-center rounded-xl bg-[#26345a] px-4 text-[15px] font-bold text-white! no-underline hover:bg-[#33426c] focus-visible:outline-white!"
                      >
                        {c.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
