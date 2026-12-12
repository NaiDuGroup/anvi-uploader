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
  /**
   * MDL per 1 EUR for Pixel values (`NEXT_PUBLIC_META_MDL_PER_EUR`): Meta does
   * not accept MDL, so Pixel amounts go in EUR at this fixed, approximate
   * rate; null → Pixel events carry no value / currency (GA4 keeps MDL).
   */
  metaMdlPerEur: number | null;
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

/** A plausible MDL-per-EUR rate (`19.6`, `19,6`), else null — never a made-up default. */
export function cleanMdlPerEur(v: string | null | undefined): number | null {
  const s = (v ?? "").trim().replace(",", ".");
  if (!/^\d{1,4}(\.\d{1,6})?$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= 1000 ? n : null;
}

export function thirdPartyConfig(env: {
  NEXT_PUBLIC_GA4_ID?: string;
  NEXT_PUBLIC_META_PIXEL_ID?: string;
  NEXT_PUBLIC_META_MDL_PER_EUR?: string;
}): ThirdPartyConfig {
  return {
    ga4Id: cleanGa4Id(env.NEXT_PUBLIC_GA4_ID),
    metaPixelId: cleanMetaPixelId(env.NEXT_PUBLIC_META_PIXEL_ID),
    metaMdlPerEur: cleanMdlPerEur(env.NEXT_PUBLIC_META_MDL_PER_EUR),
  };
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
 * Storefront sections whose address may hold a secret or a personal record:
 * the order link (`/comanda/<token>`), the account and its login link
 * (`/cont/**`, `/cont/verifica?token=…`), payment pages, the tester link,
 * «my orders», the corporate request thanks page (`?nr=`). The Pixel sends
 * the raw address (`dl`), so it tracks nothing there.
 */
const PIXEL_BLOCKED_SECTIONS = /^\/(?:comanda|cont|pay|tester|verifica|comenzi|companii\/multumim)(?:\/|$)/;

/** True on pages where the Pixel must stay silent (see {@link PIXEL_BLOCKED_SECTIONS}). */
export function pixelBlockedPath(pathname: string): boolean {
  const clean = (pathname.split(/[?#]/)[0] ?? "").replace(/\/{2,}/g, "/").toLowerCase();
  const p = clean.replace(/^\/shop(?=\/|$)/, "") || "/";
  return PIXEL_BLOCKED_SECTIONS.test(p) || redactShopPath(p) !== p;
}

/** Query keys the Pixel may see in `dl`: ad attribution only. */
const PIXEL_QUERY_KEYS = new Set(["gclid", "gbraid", "wbraid", "fbclid"]);

/** Every query key is `utm_*` / a click id (no query is fine too). */
export function pixelAllowedQuery(search: string): boolean {
  try {
    for (const k of new URLSearchParams(search).keys()) {
      if (!/^utm_[a-z_]{1,20}$/.test(k) && !PIXEL_QUERY_KEYS.has(k)) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * The Pixel may run on this address: not a blocked section, only attribution
 * parameters in the query, at most a plain `#anchor`. Safe by construction:
 * anything unknown (a new `?token=`, `?next=`, `?nr=`, `?edit=`) keeps it silent.
 */
export function pixelAllowedUrl(href: string): boolean {
  try {
    const u = new URL(href);
    return !pixelBlockedPath(u.pathname) && pixelAllowedQuery(u.search) && /^(#[A-Za-z0-9_-]{0,40})?$/.test(u.hash);
  } catch {
    return false;
  }
}

/**
 * `document.referrer` is safe to hand to the Pixel (`rl`): empty, another
 * site, or one of our pages the Pixel may see itself. The shop sends
 * `Referrer-Policy: strict-origin`, so our own referrer is normally just the
 * origin; this is the second line of defence.
 */
export function pixelSafeReferrer(referrer: string, origin: string): boolean {
  if (!referrer) return true;
  try {
    const u = new URL(referrer);
    return u.origin !== origin || pixelAllowedUrl(referrer);
  } catch {
    return false;
  }
}

// ─── Event mapping ──────────────────────────────────────────────────────────

/** GA4 currency (GA4 accepts any ISO 4217 code). */
export const CURRENCY = "MDL";
/** Pixel currency: Meta rejects MDL («Parameter 'currency' is invalid»). */
export const PIXEL_CURRENCY = "EUR";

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

/** One cart line for `view_cart` / `begin_checkout`. */
export interface ShopEventItem {
  product: string;
  quantity: number;
  /** Line total, MDL (unknown → no price). */
  total?: number | null;
}

export interface ShopEventData {
  category?: string;
  product?: string;
  path?: string;
  /** MDL, when the caller knows it (add to cart: the line total; cart / checkout: the cart total). */
  value?: number;
  /** Pieces in the added line (add to cart). */
  quantity?: number;
  /** The cart's lines (cart / checkout). An empty array on the checkout = nothing to check out → no event. */
  items?: ShopEventItem[];
}

/** Options for the Pixel side of the mapping. */
export interface PixelOptions {
  /** MDL per EUR ({@link ThirdPartyConfig.metaMdlPerEur}); null → no value / currency on Pixel events. */
  metaMdlPerEur?: number | null;
}

function money(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : undefined;
}

function pieces(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 1 ? Math.round(v) : 1;
}

/** GA4 item: `price` is the unit price (line total / pieces), `quantity` the pieces. */
function itemOf(product: string | undefined, category: string | undefined, total?: number, quantity?: number) {
  const q = pieces(quantity);
  return {
    item_id: product,
    ...(category ? { item_category: category } : {}),
    ...(total != null ? { price: Math.round((total / q) * 100) / 100 } : {}),
    quantity: q,
  };
}

/**
 * Pixel amount: Meta rejects MDL, so the MDL value is converted to EUR at the
 * configured rate; without a rate the event goes without value / currency.
 */
export function pixelValue(mdl: number | undefined, opts: PixelOptions = {}): { value?: number; currency?: string } {
  const rate = opts.metaMdlPerEur;
  if (mdl == null || !rate || !(rate > 0)) return {};
  return { value: Math.round((mdl / rate) * 100) / 100, currency: PIXEL_CURRENCY };
}

/** Cart lines → GA4 items + Pixel content ids (lines without a product slug are skipped). */
function cartItems(items: ShopEventItem[]) {
  const ok = items.filter((i) => typeof i?.product === "string" && i.product);
  return {
    ga: ok.map((i) => itemOf(i.product, undefined, money(i.total ?? undefined), i.quantity)),
    ids: [...new Set(ok.map((i) => i.product))],
    pieces: ok.reduce((s, i) => s + pieces(i.quantity), 0),
  };
}

/**
 * First-party funnel event → GA4 / Pixel calls. `page_view` → GA `page_view`
 * + Pixel `PageView` (and `view_item` / `ViewContent` on a product page);
 * the GA page view itself is sent by the caller with a redacted location.
 * GA amounts are MDL; Pixel amounts EUR or none ({@link pixelValue}).
 */
export function mapShopEvent(type: ShopEventType, data: ShopEventData = {}, opts: PixelOptions = {}): ThirdPartyCalls {
  const out: ThirdPartyCalls = { ga: [], pixel: [] };
  const value = money(data.value);
  const gaValue = value != null ? { value, currency: CURRENCY } : { currency: CURRENCY };
  const pxValue = pixelValue(value, opts);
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
    case "add_to_cart": {
      const q = pieces(data.quantity);
      out.ga.push({ name: "add_to_cart", params: { ...gaValue, ...(data.product ? { items: [itemOf(data.product, data.category, value, q)] } : {}) } });
      out.pixel.push({
        name: "AddToCart",
        params: {
          ...pxValue,
          ...(data.product ? { content_ids: [data.product], content_type: "product", contents: [{ id: data.product, quantity: q }] } : {}),
        },
      });
      break;
    }
    case "cart_view": {
      const c = data.items ? cartItems(data.items) : null;
      out.ga.push({ name: "view_cart", params: { ...gaValue, ...(c?.ga.length ? { items: c.ga } : {}) } });
      break;
    }
    case "checkout_start": {
      // Back button after an order: an empty checkout is not a checkout.
      if (data.items && data.items.length === 0) break;
      const c = data.items ? cartItems(data.items) : null;
      out.ga.push({ name: "begin_checkout", params: { ...gaValue, ...(c?.ga.length ? { items: c.ga } : {}) } });
      out.pixel.push({
        name: "InitiateCheckout",
        params: { ...pxValue, ...(c?.ids.length ? { content_ids: c.ids, content_type: "product", num_items: c.pieces } : {}) },
      });
      break;
    }
    case "payment_start":
      out.ga.push({ name: "add_payment_info", params: { currency: CURRENCY } });
      out.pixel.push({ name: "AddPaymentInfo", params: {} });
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

/**
 * A placed order → GA `purchase` (MDL) + Pixel `Purchase` (EUR at the
 * configured rate, else no value; eventID = order number, for Conversions
 * API dedupe later).
 */
export function purchaseCalls(orderNumber: string, value: number | null | undefined, opts: PixelOptions = {}): ThirdPartyCalls {
  const v = money(value);
  return {
    ga: [{ name: "purchase", params: { transaction_id: orderNumber, ...(v != null ? { value: v } : {}), currency: CURRENCY } }],
    pixel: [{ name: "Purchase", params: pixelValue(v, opts), eventID: orderNumber }],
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
