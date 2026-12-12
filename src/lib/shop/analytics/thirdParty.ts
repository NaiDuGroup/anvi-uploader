/**
 * Google Analytics 4 + Meta Pixel on the storefront: configuration, the
 * cookie-consent record and the mapping of first-party funnel events
 * (`events.ts`) to GA4 / Pixel events. Pure (client-safe, no DOM).
 *
 * Off unless `NEXT_PUBLIC_GA4_ID` / `NEXT_PUBLIC_META_PIXEL_ID` is set; even
 * then nothing third-party loads before the visitor clicks «Accept».
 * Events carry product slugs, categories, MDL amounts and order numbers
 * only — never names, phones, e-mails or addresses.
 */
import { redactShopPath, shopPageOf, type ShopEventType } from "./events";

// ─── Configuration ──────────────────────────────────────────────────────────

export interface ThirdPartyConfig {
  ga4Id: string | null;
  metaPixelId: string | null;
}

const GA4_RE = /^G-[A-Z0-9]{4,20}$/;
const PIXEL_RE = /^\d{5,20}$/;

/** A GA4 measurement id (`G-XXXX`), else null (also guards the inline script). */
export function cleanGa4Id(v: string | null | undefined): string | null {
  const s = (v ?? "").trim().toUpperCase();
  return GA4_RE.test(s) ? s : null;
}

/** A Meta Pixel id (digits), else null. */
export function cleanMetaPixelId(v: string | null | undefined): string | null {
  const s = (v ?? "").trim();
  return PIXEL_RE.test(s) ? s : null;
}

export function thirdPartyConfig(env: {
  NEXT_PUBLIC_GA4_ID?: string;
  NEXT_PUBLIC_META_PIXEL_ID?: string;
}): ThirdPartyConfig {
  return { ga4Id: cleanGa4Id(env.NEXT_PUBLIC_GA4_ID), metaPixelId: cleanMetaPixelId(env.NEXT_PUBLIC_META_PIXEL_ID) };
}

/** At least one id set: the banner and the «Cookie settings» link exist. */
export function thirdPartyEnabled(c: ThirdPartyConfig): boolean {
  return c.ga4Id != null || c.metaPixelId != null;
}

// ─── Consent record (localStorage) ──────────────────────────────────────────

export const CONSENT_KEY = "anvi_cookie_consent";
/** A choice is asked again after this many days. */
export const CONSENT_DAYS = 180;
const DAY_MS = 86_400_000;

export type ConsentChoice = "granted" | "denied";
/** `unknown`: not asked yet (or expired) → banner; `optout`: DNT / GPC → treated as declined, no banner. */
export type ConsentState = ConsentChoice | "unknown" | "optout";

export function serializeConsent(choice: ConsentChoice, now: number): string {
  return JSON.stringify({ v: 1, choice, at: now });
}

/** The stored choice, or null when absent / unreadable / older than {@link CONSENT_DAYS}. */
export function parseConsent(raw: string | null | undefined, now: number): ConsentChoice | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as { v?: unknown; choice?: unknown; at?: unknown };
    if (o?.v !== 1 || (o.choice !== "granted" && o.choice !== "denied") || typeof o.at !== "number") return null;
    if (o.at > now + DAY_MS || now - o.at > CONSENT_DAYS * DAY_MS) return null;
    return o.choice;
  } catch {
    return null;
  }
}

/** What the page does: the browser's DNT / GPC wins over everything. */
export function consentState(raw: string | null | undefined, optsOut: boolean, now: number): ConsentState {
  if (optsOut) return "optout";
  return parseConsent(raw, now) ?? "unknown";
}

// ─── Page location (no secrets) ─────────────────────────────────────────────

/** Query parameters kept for ad attribution; everything else is dropped. */
const KEEP_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "gbraid", "wbraid", "fbclid"];

/** `href` with the order token / account order number redacted and only attribution parameters kept. */
export function safePageLocation(href: string): string {
  try {
    const u = new URL(href);
    const q = new URLSearchParams();
    for (const k of KEEP_PARAMS) {
      const v = u.searchParams.get(k);
      if (v) q.set(k, v.slice(0, 200));
    }
    const qs = q.toString();
    return `${u.origin}${redactShopPath(u.pathname)}${qs ? `?${qs}` : ""}`;
  } catch {
    return "";
  }
}

/**
 * Pages whose address holds a secret (order link token, account order
 * number, payment pages): the Pixel sends the raw address (`dl`), so it
 * tracks nothing there.
 */
export function pixelBlockedPath(pathname: string): boolean {
  const p = pathname.replace(/^\/shop(?=\/|$)/, "") || "/";
  return redactShopPath(p) !== p || /^\/pay(\/|$)/.test(p);
}

// ─── Event mapping ──────────────────────────────────────────────────────────

export const CURRENCY = "MDL";

/** One call: `gtag("event", name, params)` or `fbq("track", name, params, opts)`. */
export interface GaCall {
  name: string;
  params: Record<string, unknown>;
}
export interface PixelCall {
  name: string;
  params: Record<string, unknown>;
  eventID?: string;
}
export interface ThirdPartyCalls {
  ga: GaCall[];
  pixel: PixelCall[];
}

export interface ShopEventData {
  category?: string;
  product?: string;
  path?: string;
  /** MDL, when the caller knows it (add to cart). */
  value?: number;
}

function money(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : undefined;
}

function itemOf(product: string | undefined, category: string | undefined, value?: number) {
  return {
    item_id: product,
    ...(category ? { item_category: category } : {}),
    ...(value != null ? { price: value } : {}),
    quantity: 1,
  };
}

/**
 * First-party funnel event → GA4 / Pixel calls. `page_view` → GA `page_view`
 * + Pixel `PageView` (and `view_item` / `ViewContent` on a product page);
 * the GA page view itself is sent by the caller with a redacted location.
 */
export function mapShopEvent(type: ShopEventType, data: ShopEventData = {}): ThirdPartyCalls {
  const out: ThirdPartyCalls = { ga: [], pixel: [] };
  const value = money(data.value);
  const valueParams = value != null ? { value, currency: CURRENCY } : { currency: CURRENCY };
  switch (type) {
    case "page_view": {
      out.ga.push({ name: "page_view", params: {} });
      out.pixel.push({ name: "PageView", params: {} });
      const page = data.path ? shopPageOf(data.path) : null;
      const product = data.product ?? page?.product;
      const category = data.category ?? page?.category;
      if (product) {
        out.ga.push({ name: "view_item", params: { currency: CURRENCY, items: [itemOf(product, category)] } });
        out.pixel.push({
          name: "ViewContent",
          params: { content_ids: [product], content_type: "product", ...(category ? { content_category: category } : {}) },
        });
      }
      break;
    }
    case "add_to_cart":
      out.ga.push({ name: "add_to_cart", params: { ...valueParams, ...(data.product ? { items: [itemOf(data.product, data.category, value)] } : {}) } });
      out.pixel.push({
        name: "AddToCart",
        params: { ...valueParams, ...(data.product ? { content_ids: [data.product], content_type: "product" } : {}) },
      });
      break;
    case "cart_view":
      out.ga.push({ name: "view_cart", params: { currency: CURRENCY } });
      break;
    case "checkout_start":
      out.ga.push({ name: "begin_checkout", params: { currency: CURRENCY } });
      out.pixel.push({ name: "InitiateCheckout", params: { currency: CURRENCY } });
      break;
    case "payment_start":
      out.ga.push({ name: "add_payment_info", params: { currency: CURRENCY } });
      out.pixel.push({ name: "AddPaymentInfo", params: { currency: CURRENCY } });
      break;
    case "paid":
      // The conversion is the placed order (`purchaseCalls`), sent once at checkout.
      break;
  }
  return out;
}

/** Order numbers as the shop shows them (digits, maybe a prefix); anything else is not sent. */
const ORDER_NO_RE = /^[A-Za-z0-9-]{1,40}$/;

export function cleanOrderNumber(v: unknown): string | null {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  return ORDER_NO_RE.test(s) ? s : null;
}

/** A placed order → GA `purchase` + Pixel `Purchase` (eventID = order number, for Conversions API dedupe later). */
export function purchaseCalls(orderNumber: string, value: number | null | undefined): ThirdPartyCalls {
  const v = money(value);
  const params = { ...(v != null ? { value: v } : {}), currency: CURRENCY };
  return {
    ga: [{ name: "purchase", params: { transaction_id: orderNumber, ...params } }],
    pixel: [{ name: "Purchase", params, eventID: orderNumber }],
  };
}

// ─── Purchase dedupe ────────────────────────────────────────────────────────

export const PURCHASES_KEY = "anvi_tp_purchases";
const PURCHASES_KEEP = 50;

interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

function sentOrders(store: KV): string[] {
  try {
    const v: unknown = JSON.parse(store.getItem(PURCHASES_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * True the first time `orderNumber` is claimed in this browser (and records
 * it); false when it was already sent. Storage blocked → true (send once
 * for this page view).
 */
export function claimPurchase(store: KV | null, orderNumber: string): boolean {
  if (!store) return true;
  const sent = sentOrders(store);
  if (sent.includes(orderNumber)) return false;
  try {
    store.setItem(PURCHASES_KEY, JSON.stringify([...sent, orderNumber].slice(-PURCHASES_KEEP)));
  } catch {
    // Ignore: sent anyway.
  }
  return true;
}
