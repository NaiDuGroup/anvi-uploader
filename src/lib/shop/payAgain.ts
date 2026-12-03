import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  PaymentAlreadyPaidError,
  PaymentAttemptsExhaustedError,
  PaymentCheckFailedError,
  PaymentNotConfiguredError,
  PaymentPendingError,
  resolvePaymentProvider,
  unpaidOrderWhere,
  type StartPaymentResult,
} from "./payment";
import { notePaynetAttemptsExhausted, notePaynetBankPending, syncPaynetOrderByToken } from "./paynetSettle";
import { parseShopLang, type ShopLang } from "@/lib/storefront/i18n";
import { SHOP_LEGAL_VERSION } from "@/lib/storefront/legalTexts.generated";

type Env = Readonly<Record<string, string | undefined>>;

export interface PayAgainResponse {
  status: number;
  body: Record<string, unknown>;
}

function num(v: { toString(): string } | number | null | undefined): number {
  if (v == null) return 0;
  const n = typeof v === "number" ? v : Number(v.toString());
  return Number.isFinite(n) ? n : 0;
}

/** Request body of `POST /api/shop/order/[token]/pay`: `{ locale?, acceptTerms? }`; anything else is ignored. */
export function parsePayAgainBody(raw: unknown): { locale: ShopLang; acceptTerms: boolean } {
  const o = raw && typeof raw === "object" ? (raw as { locale?: unknown; acceptTerms?: unknown }) : {};
  return {
    locale: typeof o.locale === "string" ? parseShopLang(o.locale) : "ro",
    acceptTerms: o.acceptTerms === true,
  };
}

/**
 * «Plătește acum» on the order page: start the payment again for an unpaid
 * storefront order, through the same provider choice as the checkout
 * (`resolvePaymentProvider`: Paynet when configured, else the test provider
 * when this caller may use it — in production only with a tester pass /
 * staff session).
 *
 * The customer ticks the terms checkbox again (`opts.acceptTerms`); the
 * consent proof (`consentAt`, `consentVersion`) is refreshed on success.
 *
 * - 200 `{ payment: { provider, redirectUrl } }` — go there;
 * - 400 `terms_required` — the checkbox was not ticked;
 * - 404 — unknown, studio or trashed order;
 * - 409 `already_paid`;
 * - 409 `payment_pending` — the bank is still processing a payment of this
 *   order (Paynet status 3, any attempt): no new payment, the page says to
 *   wait / try later / contact the studio; one staff note per attempt;
 * - 409 `payment_attempts_exhausted` — every Paynet Order number of this order
 *   is used: the page says to contact the studio; one staff note;
 * - 409 `pay_on_delivery` — «Оплата только при получении» is on, or the order
 *   is a pay-on-delivery one: nothing to pay online;
 * - 503 `payment_unavailable` — this caller cannot pay now (no provider, or a
 *   test order outside the test provider / a real order inside it);
 * - 503 `payment_not_configured` — the provider is not set up yet («în curând»);
 * - 503 `payment_check_failed` — Paynet could not say how the previous payment
 *   ended: nothing new is opened, the customer tries again in a moment.
 */
export async function restartShopPayment(
  token: string,
  locale: ShopLang,
  env: Env = process.env,
  opts: { tester?: boolean; acceptTerms?: boolean; payOnDelivery?: boolean } = {},
): Promise<PayAgainResponse> {
  if (!token || token.length > 64) return { status: 404, body: { error: "not_found" } };
  // «Оплата только при получении»: no online payment is started for any order.
  if (opts.payOnDelivery) return { status: 409, body: { error: "pay_on_delivery" } };
  if (opts.acceptTerms !== true) return { status: 400, body: { error: "terms_required" } };
  const o = await prisma.order.findUnique({
    where: { publicToken: token },
    select: {
      id: true,
      orderNumber: true,
      publicToken: true,
      source: true,
      deletedAt: true,
      paymentStatus: true,
      isPaid: true,
      paymentProvider: true,
      paymentRef: true,
      paymentMeta: true,
      price: true,
      phone: true,
      customerName: true,
      clientName: true,
      customerEmail: true,
    },
  });
  if (!o || o.source !== "shop" || o.deletedAt) return { status: 404, body: { error: "not_found" } };
  if (o.paymentStatus === "paid" || o.isPaid) return { status: 409, body: { error: "already_paid" } };
  if (o.paymentProvider === "on_delivery") return { status: 409, body: { error: "pay_on_delivery" } };

  const provider = resolvePaymentProvider(env, { tester: opts.tester });
  if (!provider) return { status: 503, body: { error: "payment_unavailable" } };
  // A test order is only ever settled by the test provider, and the test provider settles nothing else.
  if ((provider.name === "test") !== (o.paymentProvider === "test")) {
    return { status: 503, body: { error: "payment_unavailable" } };
  }

  let started: StartPaymentResult;
  try {
    started = await provider.startPayment({
      orderId: o.id,
      orderNumber: o.orderNumber,
      publicToken: o.publicToken,
      amountMdl: num(o.price),
      customer: { name: o.customerName ?? o.clientName ?? "", phone: o.phone, email: o.customerEmail },
      locale,
      description: `ANVI #${o.orderNumber}`,
      previousRef: o.paymentRef,
      previousMeta: o.paymentMeta,
      // Never over a payment settled meanwhile (notification / order page): false → already paid.
      persist: async ({ paymentMeta, paymentRef }) => {
        const r = await prisma.order.updateMany({
          where: unpaidOrderWhere(o.id),
          data: { paymentMeta: paymentMeta as unknown as Prisma.InputJsonValue, ...(paymentRef ? { paymentRef } : {}) },
        });
        return r.count === 1;
      },
    }, env);
  } catch (e) {
    if (e instanceof PaymentAlreadyPaidError) {
      // Paid meanwhile (another tab, an older attempt, a late notification): settle it
      // (every attempt is checked) instead of charging again.
      await syncPaynetOrderByToken(o.publicToken).catch((se: unknown) => console.error(`[shop-pay-again] order ${o.orderNumber}: settle failed:`, se));
      return { status: 409, body: { error: "already_paid" } };
    }
    if (e instanceof PaymentPendingError) {
      // The order page and the cron keep checking every attempt until the bank answers.
      await notePaynetBankPending(o, e.paymentRef);
      return { status: 409, body: { error: "payment_pending" } };
    }
    if (e instanceof PaymentAttemptsExhaustedError) {
      await notePaynetAttemptsExhausted(o);
      return { status: 409, body: { error: "payment_attempts_exhausted" } };
    }
    if (e instanceof PaymentCheckFailedError) {
      console.error(`[shop-pay-again] order ${o.orderNumber}: ${e.message}`);
      return { status: 503, body: { error: "payment_check_failed" } };
    }
    if (e instanceof PaymentNotConfiguredError) {
      return { status: 503, body: { error: "payment_not_configured", orderNumber: o.orderNumber, publicToken: o.publicToken } };
    }
    throw e;
  }
  // Only while unpaid: a settle that raced this request keeps its own (paid) ref.
  const updated = await prisma.order.updateMany({
    where: unpaidOrderWhere(o.id),
    data: {
      consentAt: new Date(),
      consentVersion: SHOP_LEGAL_VERSION,
      ...(started.paymentRef ? { paymentRef: started.paymentRef } : {}),
      // A new attempt (or one after Paynet's FAIL) waits for its result again — also over a late FAIL of the previous one.
      ...(o.paymentStatus === "failed" || (started.paymentRef && started.paymentRef !== o.paymentRef) ? { paymentStatus: "pending" } : {}),
    },
  });
  if (updated.count === 0) return { status: 409, body: { error: "already_paid" } };
  return { status: 200, body: { payment: { provider: started.provider, redirectUrl: started.redirectUrl } } };
}
