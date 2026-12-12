/**
 * Browser side of GA4 + Meta Pixel (see `src/lib/shop/analytics/thirdParty.ts`):
 * the consent store behind the cookie banner and the adapter that mirrors
 * the first-party funnel events (`trackShopEvent`) to `gtag` / `fbq`.
 * Nothing is defined on `window` and nothing is sent before «Accept»; the
 * scripts themselves are loaded by `ShopThirdPartyAnalytics` (next/script).
 * Every call is fire-and-forget and never throws.
 */
import { browserOptsOut, type ShopEventType } from "@/lib/shop/analytics/events";
import {
  CONSENT_KEY,
  claimPurchase,
  cleanOrderNumber,
  consentState,
  mapShopEvent,
  pixelAllowedUrl,
  pixelBlockedPath,
  pixelSafeReferrer,
  purchaseCalls,
  safePageLocation,
  serializeConsent,
  thirdPartyConfig,
  thirdPartyEnabled,
  type ConsentChoice,
  type ConsentState,
  type ShopEventData,
  type ThirdPartyCalls,
} from "@/lib/shop/analytics/thirdParty";

/** Inlined at build time: changing them needs a redeploy. */
export const THIRD_PARTY = thirdPartyConfig({
  NEXT_PUBLIC_GA4_ID: process.env.NEXT_PUBLIC_GA4_ID,
  NEXT_PUBLIC_META_PIXEL_ID: process.env.NEXT_PUBLIC_META_PIXEL_ID,
  NEXT_PUBLIC_META_MDL_PER_EUR: process.env.NEXT_PUBLIC_META_MDL_PER_EUR,
});
const PIXEL_OPTS = { metaMdlPerEur: THIRD_PARTY.metaMdlPerEur };
export const THIRD_PARTY_ON: boolean = thirdPartyEnabled(THIRD_PARTY);

type Fn = (...args: unknown[]) => void;
interface TpWindow {
  dataLayer?: unknown[];
  gtag?: Fn;
  fbq?: Fn & {
    queue?: unknown[];
    callMethod?: Fn;
    push?: Fn;
    loaded?: boolean;
    version?: string;
    disablePushState?: boolean;
    allowDuplicatePageViews?: boolean;
  };
  _fbq?: unknown;
}

function w(): (Window & TpWindow) | null {
  return typeof window === "undefined" ? null : (window as Window & TpWindow);
}

function ls(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function optsOut(): boolean {
  try {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string };
    return browserOptsOut(nav, window as unknown as { doNotTrack?: string | null });
  } catch {
    return true;
  }
}

// ─── Consent store ──────────────────────────────────────────────────────────

const listeners = new Set<() => void>();
/** «Cookie settings» clicked: the banner shows again whatever was chosen. */
let reopened = false;

export function readConsent(): ConsentState {
  if (typeof window === "undefined") return "unknown";
  let raw: string | null = null;
  try {
    raw = ls()?.getItem(CONSENT_KEY) ?? null;
  } catch {
    raw = null;
  }
  return consentState(raw, optsOut(), Date.now());
}

export function consentGranted(): boolean {
  return THIRD_PARTY_ON && readConsent() === "granted";
}

export function subscribeConsent(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

function emit() {
  for (const l of listeners) l();
}

export function bannerReopened(): boolean {
  return reopened;
}

export function reopenConsentBanner(): void {
  reopened = true;
  emit();
}

const GA_COOKIE_RE = /^(_ga|_ga_[A-Za-z0-9_]+|_gid|_gat[A-Za-z0-9_]*|_gcl_[a-z]+|_fbp|_fbc)$/;

/** Remove GA / Pixel cookies on this host and its parent domains (best effort). */
function clearTrackingCookies(): void {
  try {
    const host = window.location.hostname;
    const parts = host.split(".");
    const domains = [""];
    for (let i = 0; i < parts.length - 1; i++) domains.push(`; domain=.${parts.slice(i).join(".")}`);
    for (const c of document.cookie.split(";")) {
      const name = c.split("=")[0]?.trim() ?? "";
      if (!GA_COOKIE_RE.test(name)) continue;
      for (const d of domains) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${d}`;
    }
  } catch {
    // Ignore.
  }
}

/** Store the visitor's choice. Declining after accepting reloads the page so the scripts are gone. */
export function setConsent(choice: ConsentChoice): void {
  const was = readConsent();
  try {
    ls()?.setItem(CONSENT_KEY, serializeConsent(choice, Date.now()));
  } catch {
    // Storage blocked: the choice holds for this page view only.
  }
  reopened = false;
  if (choice === "denied") {
    clearTrackingCookies();
    if (was === "granted" && (w()?.gtag || w()?.fbq)) {
      w()?.gtag?.("consent", "update", DENIED);
      w()?.fbq?.("consent", "revoke");
      window.location.reload();
      return;
    }
  }
  emit();
}

// ─── gtag / fbq stubs (queue until the scripts load) ────────────────────────

const DENIED = { ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" };
const GRANTED = { ad_storage: "granted", analytics_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" };

let ready = false;

/** Define `gtag` / `fbq` once consent is given (Consent Mode v2: denied by default, then granted). */
export function initThirdParty(): boolean {
  const win = w();
  if (!win || !consentGranted()) return false;
  if (ready) return true;
  ready = true;
  try {
    if (THIRD_PARTY.ga4Id) {
      win.dataLayer = win.dataLayer || [];
      win.gtag = function gtag() {
        // gtag.js reads the `arguments` object, not an array.
        // eslint-disable-next-line prefer-rest-params
        win.dataLayer!.push(arguments);
      };
      win.gtag("consent", "default", { ...DENIED, wait_for_update: 500 });
      win.gtag("consent", "update", GRANTED);
      win.gtag("js", new Date());
      win.gtag("set", { page_location: safePageLocation(window.location.href), page_referrer: safeReferrer() });
      // Page views are sent by hand with a redacted location (no order token).
      win.gtag("config", THIRD_PARTY.ga4Id, { send_page_view: false, allow_google_signals: false });
    }
    if (THIRD_PARTY.metaPixelId && !win.fbq) {
      const n = function fbq(...args: unknown[]) {
        if (n.callMethod) n.callMethod(...args);
        else n.queue!.push(args);
      } as NonNullable<TpWindow["fbq"]>;
      n.push = n;
      n.loaded = true;
      n.version = "2.0";
      n.queue = [];
      // fbevents.js fires its own PageView on history changes (client navigation) with the raw
      // address — that would bypass `pixelAllowedHere`. Off: page views are sent by hand below.
      n.disablePushState = true;
      // Without its history tracking fbevents takes every later PageView of this document for a
      // duplicate and drops it; `ShopAnalytics` already sends exactly one per navigation.
      n.allowDuplicatePageViews = true;
      win.fbq = n;
      win._fbq = n;
      // No automatic events (button clicks, page metadata): only what is mapped here.
      n("set", "autoConfig", false, THIRD_PARTY.metaPixelId);
      n("consent", "grant");
      n("init", THIRD_PARTY.metaPixelId);
    }
  } catch {
    // Never break the page.
  }
  return true;
}

/** `document.referrer`: our own pages redacted like the location; other sites as their origin only. */
function safeReferrer(): string {
  try {
    const r = document.referrer;
    if (!r) return "";
    const u = new URL(r);
    return u.origin === window.location.origin ? safePageLocation(r) : `${u.origin}/`;
  } catch {
    return "";
  }
}

/**
 * The Pixel may fire on the current page: path, raw address (`dl`) and
 * `document.referrer` (`rl`, also on client navigation) hold nothing secret.
 */
function pixelAllowedHere(pathname: string): boolean {
  try {
    return (
      !pixelBlockedPath(pathname) &&
      pixelAllowedUrl(window.location.href) &&
      pixelSafeReferrer(document.referrer, window.location.origin)
    );
  } catch {
    return false;
  }
}

function send(calls: ThirdPartyCalls, opts: { path?: string; onSent?: () => void } = {}): void {
  const win = w();
  if (!win || !initThirdParty()) return;
  const pathname = opts.path ?? window.location.pathname;
  try {
    if (THIRD_PARTY.ga4Id && win.gtag) {
      const location = safePageLocation(window.location.origin + pathname + window.location.search);
      // Also for GA's own events (scroll, outbound clicks): never the raw address.
      win.gtag("set", { page_location: location, page_referrer: safeReferrer() });
      for (const c of calls.ga) {
        win.gtag("event", c.name, {
          ...c.params,
          page_location: location,
          send_to: THIRD_PARTY.ga4Id,
          ...(opts.onSent ? { transport_type: "beacon", event_callback: opts.onSent } : {}),
        });
      }
    }
    if (THIRD_PARTY.metaPixelId && win.fbq && calls.pixel.length && pixelAllowedHere(pathname)) {
      for (const c of calls.pixel) {
        if (c.eventID) win.fbq("track", c.name, c.params, { eventID: c.eventID });
        else win.fbq("track", c.name, c.params);
      }
    }
  } catch {
    // Never break the page.
  }
}

/** Adapter called by `trackShopEvent`: the same funnel event, mirrored to GA4 / Pixel (when accepted). */
export function forwardShopEvent(type: ShopEventType, data: ShopEventData = {}): void {
  if (!THIRD_PARTY_ON || typeof window === "undefined") return;
  const path = data.path ?? window.location.pathname;
  send(mapShopEvent(type, { ...data, path }, PIXEL_OPTS), { path });
}

/** Re-send the current page view (consent just given on this page). */
export function replayPageView(): void {
  forwardShopEvent("page_view", { path: window.location.pathname });
}

/**
 * An order was placed (checkout answered with its number): GA `purchase` +
 * Pixel `Purchase`, once per order number in this browser. Resolves when GA
 * confirms the hit or after `maxWaitMs`, so the caller may navigate away next.
 */
export function trackPurchase(orderNumber: unknown, valueMdl: number | null | undefined, maxWaitMs = 600): Promise<void> {
  const n = cleanOrderNumber(orderNumber);
  if (!n || !consentGranted() || typeof window === "undefined") return Promise.resolve();
  if (!claimPurchase(ls(), n)) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const timer = window.setTimeout(finish, maxWaitMs);
    send(purchaseCalls(n, valueMdl, PIXEL_OPTS), {
      onSent: () => {
        window.clearTimeout(timer);
        // A moment more for the Pixel image request.
        window.setTimeout(finish, 150);
      },
    });
    if (!THIRD_PARTY.ga4Id) {
      window.clearTimeout(timer);
      window.setTimeout(finish, 300);
    }
  });
}
