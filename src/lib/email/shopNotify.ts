import "server-only";
import { prisma } from "@/lib/prisma";
import { issueShopLoginToken } from "@/lib/shop/account/customers";
import { shopSessionSecret, SHOP_LOGIN_TTL_MS } from "@/lib/shop/account/tokens";
import { claimOrderMessage } from "@/lib/shop/orderMessageOnce";
import { loadShopContacts } from "@/lib/storefront/contacts";
import { formatPrice } from "@/lib/storefront/format";
import { parseShopLang, type ShopLang } from "@/lib/storefront/i18n";
import { shopOrigin } from "@/lib/storefront/shopHost";
import { sendEmail } from "./send";
import type { ShopOrderEvent } from "./shopEvents";
import { renderShopEmail, type ShopEmailTemplate } from "./templates";

export { adminUpdateShopEvents, type ShopOrderEvent } from "./shopEvents";

/**
 * Storefront customer notifications. All functions swallow their errors
 * (logged): a mail problem never breaks checkout, payment or the admin.
 * Call them after the response (`after()` in route handlers).
 */

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Absolute storefront origin for links in e-mails: `SHOP_PUBLIC_BASE_URL`
 * (e.g. http://shop.localhost:3000 locally), else https://<primary shop host>.
 * It must be a shop host (clean URLs: /cont, /comanda/…).
 */
export function shopPublicOrigin(env: Env = process.env): string {
  const raw = env.SHOP_PUBLIC_BASE_URL?.trim();
  return raw && /^https?:\/\//.test(raw) ? raw.replace(/\/+$/, "") : shopOrigin(env);
}

/** `lang` opens the page in the e-mail's language even in a browser without the `shop_lang` cookie. */
export function shopLoginUrl(token: string, lang?: ShopLang, env: Env = process.env): string {
  return `${shopPublicOrigin(env)}/cont/verifica?token=${encodeURIComponent(token)}${lang ? `&lang=${lang}` : ""}`;
}

export function shopOrderUrl(publicToken: string, env: Env = process.env): string {
  return `${shopPublicOrigin(env)}/comanda/${encodeURIComponent(publicToken)}`;
}

/** Login e-mail with the link + code; false when it could not be sent. Never throws. */
export async function sendShopLoginEmail(opts: { email: string; token: string; code: string; lang: ShopLang; customerId?: string | null }): Promise<boolean> {
  try {
    const r = renderShopEmail("login", opts.lang, {
      origin: shopPublicOrigin(),
      loginUrl: shopLoginUrl(opts.token, opts.lang),
      code: opts.code,
      ttlMinutes: Math.round(SHOP_LOGIN_TTL_MS / 60000),
    });
    const sent = await sendEmail({ to: opts.email, ...r, template: "login", lang: opts.lang, shopCustomerId: opts.customerId ?? null });
    return sent.status !== "failed";
  } catch (e) {
    console.error("[shop-notify] login e-mail failed:", e);
    return false;
  }
}


const TEMPLATE: Record<ShopOrderEvent, ShopEmailTemplate> = {
  created: "order_received",
  paid: "order_paid",
  shipped: "order_shipped",
  ready: "ready_pickup",
};

/**
 * One order e-mail to the checkout address, in the checkout language.
 * Skipped for orders without an e-mail, studio orders and trashed orders;
 * `paid` / `ready` / `created` go once per order (by `email_log`), `shipped`
 * again only with `force` (the tracking number arrived after the first one).
 */
export async function notifyShopOrder(orderId: string, event: ShopOrderEvent, opts: { force?: boolean } = {}): Promise<void> {
  try {
    const o = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        source: true,
        deletedAt: true,
        orderNumber: true,
        publicToken: true,
        price: true,
        promoCode: true,
        promoDiscountMdl: true,
        customerEmail: true,
        customerName: true,
        shopLocale: true,
        shopCustomerId: true,
        trackingNumber: true,
        deliveryMethod: true,
        paymentProvider: true,
      },
    });
    if (!o || o.source !== "shop" || o.deletedAt || !o.customerEmail) return;
    if (event === "ready" && o.deliveryMethod !== "pickup") return;
    const template = TEMPLATE[event];
    // The checkout may be answered twice (a lost answer, two requests at once): one request gets to send.
    const claimed: string | null =
      event === "created" && !opts.force
        ? await claimOrderMessage(o.id, { template, provider: "pending", to: o.customerEmail, subject: "" })
        : null;
    if (event === "created" && !opts.force) {
      if (!claimed) return;
    } else if (!opts.force) {
      const sent = await prisma.emailLog.findFirst({
        where: { orderId: o.id, template, status: { in: ["sent", "logged"] } },
        select: { id: true },
      });
      if (sent) return;
    }
    const lang = parseShopLang(o.shopLocale);
    let loginUrl: string | undefined;
    const secret = shopSessionSecret();
    if (event === "created" && o.shopCustomerId && secret) {
      const issued = await issueShopLoginToken(o.customerEmail, secret, { purpose: "order", customerId: o.shopCustomerId });
      loginUrl = shopLoginUrl(issued.token, lang);
    }
    const pickupAddress = event === "ready" ? (await loadShopContacts()).address : null;
    const r = renderShopEmail(template, lang, {
      origin: shopPublicOrigin(),
      name: o.customerName,
      orderNumber: o.orderNumber,
      total: o.price != null ? formatPrice(Number(o.price.toString()), lang) : undefined,
      ...(o.promoCode && o.promoDiscountMdl != null && Number(o.promoDiscountMdl.toString()) > 0
        ? { promoCode: o.promoCode, discount: formatPrice(Number(o.promoDiscountMdl.toString()), lang) }
        : {}),
      orderUrl: shopOrderUrl(o.publicToken),
      loginUrl,
      trackingNumber: o.trackingNumber,
      pickupAddress,
      payOnDelivery: o.paymentProvider === "on_delivery",
    });
    await sendEmail(
      { to: o.customerEmail, ...r, template, lang, orderId: o.id, shopCustomerId: o.shopCustomerId },
      claimed ? { log: (row) => prisma.emailLog.update({ where: { id: claimed }, data: row }) } : {},
    );
  } catch (e) {
    console.error(`[shop-notify] ${event} e-mail for order ${orderId} failed:`, e);
  }
}

/** {@link notifyShopOrder} by the order's public token (payment callbacks). */
export async function notifyShopOrderByToken(publicToken: string, event: ShopOrderEvent): Promise<void> {
  try {
    const o = await prisma.order.findUnique({ where: { publicToken }, select: { id: true } });
    if (o) await notifyShopOrder(o.id, event);
  } catch (e) {
    console.error(`[shop-notify] ${event} e-mail by token failed:`, e);
  }
}
