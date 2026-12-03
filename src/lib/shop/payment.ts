import type { ShopPaymentProvider } from "./constants";
import { isRealPaymentConfigured, isTestPaymentAllowed, type ShopPaymentOpts } from "./paymentMode";
import {
  PAYNET_ATTEMPTS,
  PAYNET_STATUS_REGISTERED,
  createPaynetOrder,
  formatPaynetRef,
  getPaynetOrder,
  isPaynetPaid,
  isPaynetPending,
  parsePaynetMeta,
  parsePaynetOrderNumber,
  parsePaynetRef,
  paynetConfig,
  paynetExpiryFor,
  paynetOrderNumber,
  toBani,
  type PaynetConfig,
  type PaynetLang,
  type PaynetPayment,
  type PaynetPaymentMeta,
} from "./paynet";
import type { ShopLang } from "@/lib/storefront/i18n";
import { shopOrigin } from "@/lib/storefront/shopHost";

/**
 * Payment-provider abstraction for storefront orders. Prepay only: an order
 * is created as `paymentStatus='pending'` and goes to work once paid.
 *
 * - `test`  — fake provider for the pilot (see {@link isTestPaymentEnabled}):
 *             the customer lands on `/shop/pay/test?token=…` and a button
 *             calls `POST /api/shop/pay/test`.
 * - `on_delivery` — no online payment («Оплата только при получении», see
 *             `payOnDelivery.ts`): the order goes to work at once and the
 *             customer lands on its page; paid at hand-over (staff mark it paid).
 * - `paynet` — Paynet (paynet.md) hosted card payment page, see {@link paynetProvider}
 *             and `paynet.ts`; settled by the notification route, the order page
 *             check and the reconcile cron (`paynetSettle.ts`).
 */

type Env = Readonly<Record<string, string | undefined>>;

export class PaymentNotConfiguredError extends Error {
  readonly code = "not_configured" as const;
  constructor(message = "not_configured") {
    super(message);
    this.name = "PaymentNotConfiguredError";
  }
}

export interface StartPaymentInput {
  orderId: string;
  orderNumber: number;
  publicToken: string;
  /** Amount to charge, MDL (subtotal + delivery). */
  amountMdl: number;
  customer: { name: string; phone: string; email?: string | null };
  locale: ShopLang;
  /** Short description for the payment page. */
  description: string;
  /** `Order.paymentRef` of the previous attempt («Plătește acum»). */
  previousRef?: string | null;
  /** `Order.paymentMeta` of the previous attempt (Paynet: stored link + expiry, see `PaynetPaymentMeta`). */
  previousMeta?: unknown;
  /**
   * Saves the provider state on the order (`paymentMeta`, and `paymentRef` once
   * known). Paynet calls it before registering a payment (the attempt number is
   * then spent even if the call times out) and after it, before the redirect.
   */
  persist?: (data: { paymentMeta: PaynetPaymentMeta; paymentRef?: string }) => Promise<void>;
}

export interface StartPaymentResult {
  provider: ShopPaymentProvider;
  /** Where the browser goes next (relative for `test`, absolute for Paynet). */
  redirectUrl: string;
  /** Provider's payment id, when known at start (stored in `Order.paymentRef`). */
  paymentRef?: string;
}

export interface PaymentProvider {
  readonly name: ShopPaymentProvider;
  /** `env`: the environment the provider was resolved from (default `process.env`). */
  startPayment(input: StartPaymentInput, env?: Env): Promise<StartPaymentResult>;
}

export const testPaymentProvider: PaymentProvider = {
  name: "test",
  async startPayment(input) {
    return {
      provider: "test",
      redirectUrl: `/shop/pay/test?token=${encodeURIComponent(input.publicToken)}`,
    };
  },
};

/** The order is already paid on Paynet (a «Plătește acum» after paying in another tab): settle it, do not charge again. */
export class PaymentAlreadyPaidError extends Error {
  constructor(readonly paymentRef: string) {
    super("already_paid");
    this.name = "PaymentAlreadyPaidError";
  }
}

/** The bank is still processing a payment of this order (Paynet status 3): no new payment until it ends. */
export class PaymentPendingError extends Error {
  readonly code = "payment_pending" as const;
  constructor(readonly paymentRef: string) {
    super("payment_pending");
    this.name = "PaymentPendingError";
  }
}

/** Paynet could not tell the state of the previous payment: do not open a new one blindly, try again later. */
export class PaymentCheckFailedError extends Error {
  readonly code = "payment_check_failed" as const;
  constructor(readonly reason: unknown) {
    super(`payment_check_failed: ${reason instanceof Error ? reason.message : String(reason)}`);
    this.name = "PaymentCheckFailedError";
  }
}

const PAYNET_LANG: Record<ShopLang, PaynetLang> = { ro: "RO", ru: "RU", en: "EN" };
const PAYNET_TITLE: Record<ShopLang, string> = { ro: "Comanda ANVI", ru: "Заказ ANVI", en: "ANVI order" };

/** Storefront origin for the Paynet return links (`SHOP_PUBLIC_BASE_URL`, else https://anvi.md). */
function shopReturnOrigin(env: Env): string {
  const raw = env.SHOP_PUBLIC_BASE_URL?.trim();
  return raw && /^https?:\/\//.test(raw) ? raw.replace(/\/+$/, "") : shopOrigin(env);
}

/** Order page the customer comes back to from Paynet: `?pay=ok` (success) / `?pay=cancel`. */
export function paynetReturnUrl(publicToken: string, result: "ok" | "cancel", env: Env = process.env): string {
  return `${shopReturnOrigin(env)}/comanda/${encodeURIComponent(publicToken)}?pay=${result}`;
}

function splitName(name: string): { firstName?: string; lastName?: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return {};
  return { firstName: parts[0], ...(parts.length > 1 ? { lastName: parts.slice(1).join(" ") } : {}) };
}

export interface PaynetDeps {
  create?: typeof createPaynetOrder;
  get?: typeof getPaynetOrder;
  now?: () => Date;
}

/** A stored link is re-used only while at least this much of it is left (the customer still has to type the card). */
export const PAYNET_REUSE_MARGIN_MS = 5 * 60_000;

/**
 * Registers (or re-uses) the Paynet payment of an order, following Paynet's
 * rule that an `Order` is POSTed once (same Order + other data → 500).
 *
 * Paynet order numbers are `base + orderNumber × 100 + attempt`. The latest
 * attempt (from `previousMeta` / `previousRef`) is checked with `GET`:
 * - paid (4 / 6) → {@link PaymentAlreadyPaidError} (settle, do not charge);
 * - at the bank (3) → {@link PaymentPendingError} (no new payment meanwhile);
 * - registered (1), our stored link for the same amount and its expiry more
 *   than {@link PAYNET_REUSE_MARGIN_MS} away → that link, without any POST;
 * - otherwise (expired, declined / refunded 5, no stored link because the
 *   POST failed or timed out, another amount, unknown) → the next attempt.
 * A failed GET → {@link PaymentCheckFailedError} (retry later), never a new payment.
 *
 * A new attempt: its number is checked too (a payment Paynet already holds
 * for it is never POSTed again), saved through `input.persist` BEFORE the
 * POST, and the answer (full link, expiry we sent, ref) saved after it.
 */
export async function startPaynetPayment(
  cfg: PaynetConfig,
  input: StartPaymentInput,
  env: Env = process.env,
  deps: PaynetDeps = {},
): Promise<StartPaymentResult> {
  const create = deps.create ?? createPaynetOrder;
  const get = deps.get ?? getPaynetOrder;
  const now = deps.now?.() ?? new Date();
  const persist = input.persist ?? (async () => {});
  const amountBani = toBani(input.amountMdl);
  if (!(amountBani > 0)) throw new Error("paynet_invalid_amount");

  const attemptOf = (n: number | undefined | null): number | null => {
    if (n == null) return null;
    const p = parsePaynetOrderNumber(n, cfg.orderBase);
    return p && p.orderNumber === input.orderNumber ? p.attempt : null;
  };
  const check = async (n: number): Promise<PaynetPayment | null> => {
    try {
      return await get(cfg, n);
    } catch (e) {
      throw new PaymentCheckFailedError(e);
    }
  };
  /** Paid / at the bank → throws; otherwise the payment (or null when Paynet has none). */
  const guard = async (n: number): Promise<PaynetPayment | null> => {
    const p = await check(n);
    if (p && isPaynetPaid(p)) throw new PaymentAlreadyPaidError(formatPaynetRef(n, p.paymentId));
    if (p && isPaynetPending(p)) throw new PaymentPendingError(formatPaynetRef(n, p.paymentId));
    return p;
  };

  const meta = parsePaynetMeta(input.previousMeta);
  const metaAttempt = attemptOf(meta?.order);
  const refOrder = parsePaynetRef(input.previousRef)?.paynetOrder ?? null;
  const refAttempt = attemptOf(refOrder);

  let attempt = 0;
  if (metaAttempt != null || refAttempt != null) {
    const latest = Math.max(metaAttempt ?? -1, refAttempt ?? -1);
    // The stored ref may be an older attempt than a failed newer one: neither may be paid or at the bank.
    if (refAttempt != null && refAttempt !== latest) await guard(refOrder!);
    const latestOrder = paynetOrderNumber(input.orderNumber, latest, cfg.orderBase);
    const p = await guard(latestOrder);
    const expires = meta?.expiresAt ? Date.parse(meta.expiresAt) : NaN;
    if (
      p &&
      p.status === PAYNET_STATUS_REGISTERED &&
      metaAttempt === latest &&
      meta?.link &&
      meta.amountBani === amountBani &&
      Number.isFinite(expires) &&
      expires - now.getTime() >= PAYNET_REUSE_MARGIN_MS
    ) {
      return { provider: "paynet", redirectUrl: meta.link, paymentRef: formatPaynetRef(latestOrder, p.paymentId) };
    }
    attempt = latest + 1;
  }

  for (let tries = 0; tries < 10 && attempt < PAYNET_ATTEMPTS; tries++, attempt++) {
    const paynetOrder = paynetOrderNumber(input.orderNumber, attempt, cfg.orderBase);
    // Paynet already holds this number (an older flow, a lost answer): never POST it again.
    if (await guard(paynetOrder)) continue;
    const startedAt = now.toISOString();
    await persist({ paymentMeta: { provider: "paynet", order: paynetOrder, startedAt } });
    const expiresAt = paynetExpiryFor(cfg, now);
    const title = `${PAYNET_TITLE[input.locale] ?? PAYNET_TITLE.ro} #${input.orderNumber}`;
    let p: PaynetPayment;
    try {
      p = await create(cfg, {
        paynetOrder,
        amountBani,
        title,
        lang: PAYNET_LANG[input.locale] ?? "RO",
        successUrl: paynetReturnUrl(input.publicToken, "ok", env),
        cancelUrl: paynetReturnUrl(input.publicToken, "cancel", env),
        customer: {
          code: String(input.orderNumber),
          ...splitName(input.customer.name),
          email: input.customer.email ?? null,
          phone: input.customer.phone || null,
        },
        now,
        expiresAt,
      });
    } catch (e) {
      const error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      await persist({ paymentMeta: { provider: "paynet", order: paynetOrder, startedAt, error } }).catch((pe: unknown) =>
        console.error(`[paynet] order ${input.orderNumber}: could not save the failed attempt ${paynetOrder}:`, pe),
      );
      throw e;
    }
    const paymentRef = formatPaynetRef(paynetOrder, p.paymentId);
    await persist({
      paymentMeta: {
        provider: "paynet",
        order: paynetOrder,
        startedAt,
        paymentId: p.paymentId,
        link: p.paymentLink,
        expiresAt: expiresAt.toISOString(),
        amountBani,
      },
      paymentRef,
    });
    return { provider: "paynet", redirectUrl: p.paymentLink, paymentRef };
  }
  throw new Error("paynet_no_free_order_number");
}

/** Paynet hosted payment page (config from env, see `paynet.ts`). */
export const paynetProvider: PaymentProvider = {
  name: "paynet",
  async startPayment(input, env = process.env) {
    const cfg = paynetConfig(env);
    if (!cfg) throw new PaymentNotConfiguredError("paynet_not_configured");
    return startPaynetPayment(cfg, input, env);
  },
};

/** Pay on delivery: nothing to start, the customer goes to the order page. */
export const onDeliveryPaymentProvider: PaymentProvider = {
  name: "on_delivery",
  async startPayment(input) {
    return {
      provider: "on_delivery",
      redirectUrl: `/shop/comanda/${encodeURIComponent(input.publicToken)}`,
    };
  },
};

/**
 * The provider to use for a new checkout, or null when the caller cannot pay
 * (checkout then answers 503 `payment_unavailable` BEFORE creating an order).
 * «Оплата только при получении» (`opts.payOnDelivery`) wins over everything;
 * then a configured real provider (Paynet); otherwise the test provider when
 * allowed for this caller (environment-wide, or `tester` = tester pass / staff).
 */
export function resolvePaymentProvider(
  env: Env = process.env,
  opts: ShopPaymentOpts = {},
): PaymentProvider | null {
  if (opts.payOnDelivery) return onDeliveryPaymentProvider;
  if (isRealPaymentConfigured(env)) return paynetProvider;
  if (isTestPaymentAllowed(env, opts)) return testPaymentProvider;
  return null;
}
