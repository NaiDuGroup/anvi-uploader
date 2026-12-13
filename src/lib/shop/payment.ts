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
  latestPaynetAttempt,
  parsePaynetMeta,
  paynetConfig,
  paynetExpiryFor,
  paynetOrderNumber,
  scanPaynetAttempts,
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

/**
 * A storefront order still unpaid — the condition of every write about a
 * payment attempt (`paymentRef`, `paymentMeta`, `paymentStatus`), so one that
 * raced a settle (notification, order page, cron) never overwrites the paid
 * attempt's ref. `count 0` = paid meanwhile.
 */
export function unpaidOrderWhere(id: string) {
  return { id, isPaid: false, paymentStatus: { notIn: ["paid", "refunded"] } };
}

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
   * Writes only while the order is unpaid: answers `false` when it was paid
   * meanwhile (nothing written) → {@link PaymentAlreadyPaidError}.
   */
  persist?: (data: { paymentMeta: PaynetPaymentMeta; paymentRef?: string }) => Promise<boolean | void>;
  /** Only the payment that is already open (a repeated checkout): {@link PaymentNotOpenError} instead of a new one. */
  openOnly?: boolean;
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
  /** `paymentRef`: the paid Paynet payment, null when only our own row says paid (a conditional write found it paid). */
  constructor(readonly paymentRef: string | null) {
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

/** Every Paynet Order number of this order (attempts 0…99) is used: the customer has to contact the studio. */
export class PaymentAttemptsExhaustedError extends Error {
  readonly code = "payment_attempts_exhausted" as const;
  constructor() {
    super("payment_attempts_exhausted");
    this.name = "PaymentAttemptsExhaustedError";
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

/** `openOnly`: the order has no payment the buyer could be sent back to. */
export class PaymentNotOpenError extends Error {
  constructor() {
    super("payment_not_open");
    this.name = "PaymentNotOpenError";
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
 * Paynet order numbers are `base + orderNumber × 100 + attempt`. EVERY
 * attempt 0…latest (latest from `previousMeta` / `previousRef`) is checked
 * with `GET` (an older tab may still be paid or be at the bank):
 * - any paid (4 / 6) → {@link PaymentAlreadyPaidError} (settle, do not charge);
 * - any at the bank (3) → {@link PaymentPendingError} (no new payment meanwhile);
 * - the latest registered (1), our stored link for the same amount and its
 *   expiry more than {@link PAYNET_REUSE_MARGIN_MS} away → that link, no POST;
 * - the latest unknown to Paynet (404) and no stored link (its POST never
 *   reached Paynet) → the SAME number is POSTed (no attempt wasted);
 * - otherwise (expired, declined / refunded 5, another amount) → the next attempt.
 * A failed GET → {@link PaymentCheckFailedError} (retry later), never a new
 * payment. All 100 numbers used → {@link PaymentAttemptsExhaustedError}.
 *
 * A new attempt: its number is checked too (a payment Paynet already holds
 * for it is never POSTed again), saved through `input.persist` BEFORE the
 * POST, and the answer (full link, expiry we sent, ref) saved after it;
 * `persist` answering `false` (the order was paid meanwhile) →
 * {@link PaymentAlreadyPaidError}.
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

  const persistOrPaid = async (data: { paymentMeta: PaynetPaymentMeta; paymentRef?: string }) => {
    if ((await persist(data)) === false) throw new PaymentAlreadyPaidError(null);
  };
  /** Paid / at the bank → throws; otherwise the payment (or null when Paynet has none). */
  const guard = async (n: number): Promise<PaynetPayment | null> => {
    let p: PaynetPayment | null;
    try {
      p = await get(cfg, n);
    } catch (e) {
      throw new PaymentCheckFailedError(e);
    }
    if (p && isPaynetPaid(p)) throw new PaymentAlreadyPaidError(formatPaynetRef(n, p.paymentId));
    if (p && isPaynetPending(p)) throw new PaymentPendingError(formatPaynetRef(n, p.paymentId));
    return p;
  };

  const meta = parsePaynetMeta(input.previousMeta);
  const latest = latestPaynetAttempt(cfg, input.orderNumber, input.previousMeta, input.previousRef);

  let attempt = 0;
  if (latest != null) {
    // Every attempt, not only the latest: an older one may have been paid in a tab
    // left open, or be at the bank (3) — then no new payment (double-charge risk).
    const states = await scanPaynetAttempts(cfg, input.orderNumber, latest, get);
    const paidOne = states.find((s) => s.payment && isPaynetPaid(s.payment));
    if (paidOne) throw new PaymentAlreadyPaidError(formatPaynetRef(paidOne.order, paidOne.payment!.paymentId));
    const failedGet = states.find((s) => s.error);
    if (failedGet) throw new PaymentCheckFailedError(failedGet.error);
    const atBank = states.find((s) => s.payment && isPaynetPending(s.payment));
    if (atBank) throw new PaymentPendingError(formatPaynetRef(atBank.order, atBank.payment!.paymentId));

    const latestOrder = paynetOrderNumber(input.orderNumber, latest, cfg.orderBase);
    const p = states[latest]?.payment ?? null;
    const metaIsLatest = meta?.order === latestOrder;
    const expires = meta?.expiresAt ? Date.parse(meta.expiresAt) : NaN;
    if (
      p &&
      p.status === PAYNET_STATUS_REGISTERED &&
      metaIsLatest &&
      meta?.link &&
      meta.amountBani === amountBani &&
      Number.isFinite(expires) &&
      expires - now.getTime() >= PAYNET_REUSE_MARGIN_MS
    ) {
      return { provider: "paynet", redirectUrl: meta.link, paymentRef: formatPaynetRef(latestOrder, p.paymentId) };
    }
    // Paynet never registered the latest number (its POST failed / timed out before
    // reaching Paynet) and we hold no link for it: POST that same number again —
    // Paynet has never seen any data for it, so no attempt is wasted.
    attempt = !p && metaIsLatest && !meta?.link ? latest : latest + 1;
  }

  if (input.openOnly) throw new PaymentNotOpenError();
  for (let tries = 0; tries < 10 && attempt < PAYNET_ATTEMPTS; tries++, attempt++) {
    const paynetOrder = paynetOrderNumber(input.orderNumber, attempt, cfg.orderBase);
    // Paynet already holds this number (an older flow, a lost answer): never POST it again.
    if (await guard(paynetOrder)) continue;
    const startedAt = now.toISOString();
    await persistOrPaid({ paymentMeta: { provider: "paynet", order: paynetOrder, startedAt } });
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
    await persistOrPaid({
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
  if (attempt >= PAYNET_ATTEMPTS) throw new PaymentAttemptsExhaustedError();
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
