import "server-only";
import { prisma } from "@/lib/prisma";
import type { ReplayedOrder } from "@/lib/orderCreate/orderReplay";
import { PaymentAlreadyPaidError, resolvePaymentProvider } from "./payment";
import type { ShopPaymentOpts } from "./paymentMode";
import { parsePaynetMeta } from "./paynet";
import { syncPaynetOrderByToken } from "./paynetSettle";
import { parseShopLang } from "@/lib/storefront/i18n";
import { round2 } from "@/lib/money";

type Env = Readonly<Record<string, string | undefined>>;

const num = (v: { toString(): string } | null): number => (v == null ? 0 : Number(v.toString()));

/** The first request may still be opening the payment page: wait for it this long after the order was made. */
const PAYMENT_START_MS = 20_000;
const POLL_MS = 500;

type Payable = Pick<ReplayedOrder, "id" | "isPaid" | "paymentStatus" | "paymentProvider" | "paymentMeta" | "paymentRef" | "createdAt">;

/** Paynet order whose payment page is not there yet and did not fail either. */
function paymentStarting(o: Payable): boolean {
  const meta = parsePaynetMeta(o.paymentMeta);
  return (
    o.paymentProvider === "paynet" &&
    o.paymentStatus === "pending" &&
    !o.isPaid &&
    !meta?.link &&
    !meta?.error &&
    Date.now() - o.createdAt.getTime() < PAYMENT_START_MS
  );
}

/**
 * The checkout answer for an order that was already placed by the same
 * submission (the first answer was lost). Never opens a payment: the buyer
 * gets the open one back, or the order page, where «Plătește acum»
 * (`restartShopPayment`) has its own protections against a second charge.
 *
 * - paid, refunded, failed, at the bank, expired, pay on delivery → the order page;
 * - an open Paynet payment (checked with Paynet) → its page;
 * - the payment page never opened → the order page saying so.
 */
export async function replayShopCheckout(order: ReplayedOrder, env: Env, opts: ShopPaymentOpts): Promise<{ status: 201; body: Record<string, unknown> }> {
  const total: number = num(order.price);
  const deliveryPrice: number = num(order.deliveryPriceMdl);
  const discount: number = num(order.promoDiscountMdl);
  return {
    status: 201,
    body: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      publicToken: order.publicToken,
      total,
      deliveryPrice,
      subtotal: round2(total - deliveryPrice + discount),
      ...(order.promoCode ? { discount, promoCode: order.promoCode } : {}),
      payment: { provider: order.paymentProvider, redirectUrl: await paymentUrl(order, total, env, opts) },
    },
  };
}

async function paymentUrl(order: ReplayedOrder, total: number, env: Env, opts: ShopPaymentOpts): Promise<string> {
  const page = `/shop/comanda/${encodeURIComponent(order.publicToken)}`;
  let o: Payable = order;
  while (paymentStarting(o)) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    const now = await prisma.order.findUnique({
      where: { id: order.id },
      select: { id: true, isPaid: true, paymentStatus: true, paymentProvider: true, paymentMeta: true, paymentRef: true, createdAt: true },
    });
    if (!now) return page;
    o = now;
  }
  const provider = resolvePaymentProvider(env, opts);
  // Only a payment still to be made, by the provider the order was placed with.
  if (o.isPaid || o.paymentStatus !== "pending" || !provider || provider.name !== o.paymentProvider) return page;
  if (provider.name === "paynet" && !parsePaynetMeta(o.paymentMeta)?.link) return `${page}?pay=error`;
  try {
    const started = await provider.startPayment(
      {
        orderId: order.id,
        orderNumber: order.orderNumber,
        publicToken: order.publicToken,
        amountMdl: total,
        customer: { name: order.customerName ?? "", phone: order.phone, email: order.customerEmail },
        locale: parseShopLang(order.shopLocale),
        description: `ANVI #${order.orderNumber}`,
        previousRef: o.paymentRef,
        previousMeta: o.paymentMeta,
        openOnly: true,
      },
      env,
    );
    return started.redirectUrl;
  } catch (e) {
    // Paid on Paynet but not settled here yet: the same check as on the order page.
    if (e instanceof PaymentAlreadyPaidError) {
      await syncPaynetOrderByToken(order.publicToken).catch((se: unknown) => console.error(`[shop-checkout] order ${order.orderNumber}: settle failed:`, se));
    }
    return page;
  }
}
