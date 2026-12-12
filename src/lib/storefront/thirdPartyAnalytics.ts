/**
 * Browser side of GA4 + Meta Pixel (see `src/lib/shop/analytics/thirdParty.ts`
 * and `cookieConsent.ts`): the consent store behind the cookie banner, the
 * sender of the consent log and the adapter that mirrors the first-party
 * funnel events (`trackShopEvent`) to `gtag` / `fbq`. GA4 runs only with the
 * statistics consent, the Pixel only with the advertising one; before that
 * nothing is defined on `window` and nothing is sent. The scripts themselves
 * are loaded by `ShopThirdPartyAnalytics` (next/script).
 * Every call is fire-and-forget and never throws.
 */
import { browserOptsOut, type ShopEventType } from "@/lib/shop/analytics/events";
import {
  CONSENT_KEY,
  consentState,
  consentTextVersion,
  cookieNotAllowed,
  googleConsent,
  nextConsentRecord,
  parseConsentRecord,
  withoutPending,
  type ConsentChoice,
  type ConsentLang,
  type ConsentLogEntry,
  type ConsentState,
  type ConsentVia,
} from "@/lib/shop/analytics/cookieConsent";
import {
  claimPurchase,
  cleanOrderNumber,
  mapShopEvent,
  pixelAllowedUrl,
  pixelBlockedPath,
  pixelSafeReferrer,
  purchaseCalls,
  safePageLocation,
  thirdPartyConfig,
  thirdPartyEnabled,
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
/**
 * Statistics are offered only with a GA4 id. Advertising is always offered:
 * the Pixel needs it, and with GA4 alone it still governs Google's ad signals.
 */
export const STATS_OFFERED: boolean = THIRD_PARTY.ga4Id != null;
const TEXT_VERSION = consentTextVersion(STATS_OFFERED);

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

const NONE: ConsentChoice = { analytics: false, marketing: false };
const listeners = new Set<() => void>();
/** «Cookie settings» clicked: the settings show again whatever was chosen. 0 = closed, else a new number per click. */
let reopened = 0;
let reopenCount = 0;
/** Where the focus goes back to after the settings close. */
let reopenTrigger: HTMLElement | null = null;
/** The record when it could not be stored (storage blocked / full): holds for this page view. */
let unsaved: string | null = null;

function readRaw(): string | null {
  if (unsaved != null) return unsaved;
  try {
    return ls()?.getItem(CONSENT_KEY) ?? null;
  } catch {
    return null;
  }
}

function writeRaw(raw: string): void {
  const store = ls();
  try {
    if (!store) throw new Error("no storage");
    store.setItem(CONSENT_KEY, raw);
    unsaved = null;
  } catch {
    unsaved = raw;
    // An older, wider choice must not come back after a reload.
    try {
      store?.removeItem(CONSENT_KEY);
    } catch {
      // Ignore.
    }
  }
}

export function readConsent(): ConsentState {
  if (typeof window === "undefined") return { status: "unknown", ...NONE };
  return consentState(readRaw(), optsOut(), Date.now(), TEXT_VERSION);
}

/** Which trackers may run: the id is configured and its category allowed. */
export function allowedTrackers(c: ConsentChoice = readConsent()): { ga: boolean; pixel: boolean } {
  return { ga: THIRD_PARTY.ga4Id != null && c.analytics, pixel: THIRD_PARTY.metaPixelId != null && c.marketing };
}

function onStorage(e: StorageEvent): void {
  if (e.key !== null && e.key !== CONSENT_KEY) return;
  // Chosen in another tab: the trackers of this one follow (without a reload, a form may be open here).
  unsaved = null;
  const choice = readConsent();
  if (applyToRunning(choice)) clearTrackingCookies(choice);
  emit();
}

export function subscribeConsent(l: () => void): () => void {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(l);
  return () => {
    listeners.delete(l);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

function emit() {
  for (const l of listeners) l();
}

/** 0 = the settings are not reopened, else a number that changes with every click on «Cookie settings». */
export function settingsReopened(): number {
  return reopened;
}

export function reopenConsentSettings(trigger: HTMLElement | null = null): void {
  reopened = ++reopenCount;
  reopenTrigger = trigger;
  emit();
}

/** Close the reopened settings; returns the element that opened them. */
export function closeConsentSettings(): HTMLElement | null {
  const el = reopenTrigger;
  reopened = 0;
  reopenTrigger = null;
  emit();
  return el;
}

/** Remove the cookies of the categories not allowed, on this host and its parent domains (best effort). */
function clearTrackingCookies(choice: ConsentChoice): void {
  try {
    const host = window.location.hostname;
    const parts = host.split(".");
    const domains = [""];
    for (let i = 0; i < parts.length - 1; i++) domains.push(`; domain=.${parts.slice(i).join(".")}`);
    for (const c of document.cookie.split(";")) {
      const name = c.split("=")[0]?.trim() ?? "";
      if (!cookieNotAllowed(name, choice)) continue;
      for (const d of domains) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${d}`;
    }
  } catch {
    // Ignore.
  }
}

/** Page load: cookies of a refused category that a tracker wrote back while the page was closing. */
export function clearRefusedCookies(): void {
  const c = readConsent();
  if (c.status === "chosen") clearTrackingCookies(c);
}

function randomId(): string {
  const a = new Uint8Array(16);
  try {
    crypto.getRandomValues(a);
  } catch {
    for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Store the visitor's choice and log it. A category taken back: its cookies
 * go, and if its script already runs the page reloads without it.
 */
export function saveConsent(choice: ConsentChoice, via: ConsentVia, lang: ConsentLang): void {
  reopened = 0;
  reopenTrigger = null;
  const { record, changed } = nextConsentRecord(parseConsentRecord(readRaw()), choice, {
    via,
    now: Date.now(),
    textVersion: TEXT_VERSION,
    lang,
    newId: randomId,
  });
  if (changed) {
    writeRaw(JSON.stringify(record));
    flushConsentLog();
    const lost = applyToRunning(choice);
    clearTrackingCookies(choice);
    if (lost) {
      window.location.reload();
      return;
    }
  }
  emit();
}

// ─── Consent log ────────────────────────────────────────────────────────────

const LOG_ENDPOINT = "/api/shop/consent";
/** Entries on their way: not sent a second time meanwhile. */
const inFlight = new Set<string>();

async function sendLogEntry(entry: ConsentLogEntry): Promise<void> {
  try {
    // keepalive: survives the reload after a withdrawal.
    const res = await fetch(LOG_ENDPOINT, {
      method: "POST",
      body: JSON.stringify(entry),
      keepalive: true,
      headers: { "Content-Type": "application/json" },
    });
    // 400: the server will never take it, no point in repeating.
    if (!res.ok && res.status !== 400) return;
    const record = parseConsentRecord(readRaw());
    if (record) writeRaw(JSON.stringify(withoutPending(record, entry.id)));
  } catch {
    // Stays pending: sent again on the next page view.
  } finally {
    inFlight.delete(entry.id);
  }
}

/**
 * Send the changes of consent the server has not confirmed. Called right
 * after a choice and on every page view; a repeat of a change the server
 * already has stores nothing (same entry id). Never blocks or undoes the choice.
 */
export function flushConsentLog(): void {
  if (!THIRD_PARTY_ON || typeof window === "undefined" || optsOut()) return;
  for (const entry of parseConsentRecord(readRaw())?.pending ?? []) {
    if (inFlight.has(entry.id)) continue;
    inFlight.add(entry.id);
    void sendLogEntry(entry);
  }
}

// ─── gtag / fbq stubs (queue until the scripts load) ────────────────────────

/** Started on this page. */
const started = { ga: false, pixel: false };
/** This page's view was already sent to the tracker (a consent given again does not repeat it). */
const viewed = { ga: false, pixel: false };
/** Google signals / Pixel consent last sent. */
let signals = "";
let pixelGranted = false;

function gaDisableFlag(win: Window, off: boolean): void {
  // Google's own switch: no hit leaves, not even gtag.js' «engagement» on page close.
  (win as unknown as Record<string, unknown>)[`ga-disable-${THIRD_PARTY.ga4Id}`] = off;
}

/** Bring trackers already running on this page in line with `choice`. True: one of them lost its consent. */
function applyToRunning(choice: ConsentChoice): boolean {
  const win = w();
  if (!win) return false;
  const allowed = allowedTrackers(choice);
  try {
    if (started.ga) {
      gaDisableFlag(win, !allowed.ga);
      const next = googleConsent(allowed.ga ? choice : NONE);
      if (JSON.stringify(next) !== signals) {
        signals = JSON.stringify(next);
        win.gtag?.("consent", "update", next);
      }
    }
    if (started.pixel && pixelGranted !== allowed.pixel) {
      pixelGranted = allowed.pixel;
      win.fbq?.("consent", allowed.pixel ? "grant" : "revoke");
    }
  } catch {
    // Never break the page.
  }
  return (started.ga && !allowed.ga) || (started.pixel && !allowed.pixel);
}

/** Define `gtag` / `fbq` for the allowed categories (Consent Mode v2: denied by default, then what was chosen). */
export function initThirdParty(): { ga: boolean; pixel: boolean } {
  const win = w();
  if (!win || !THIRD_PARTY_ON) return { ga: false, pixel: false };
  const choice = readConsent();
  const allowed = allowedTrackers(choice);
  try {
    if (allowed.ga && !started.ga) {
      started.ga = true;
      win.dataLayer = win.dataLayer || [];
      win.gtag = function gtag() {
        // gtag.js reads the `arguments` object, not an array.
        // eslint-disable-next-line prefer-rest-params
        win.dataLayer!.push(arguments);
      };
      const granted = googleConsent(choice);
      signals = JSON.stringify(granted);
      win.gtag("consent", "default", { ...googleConsent(NONE), wait_for_update: 500 });
      win.gtag("consent", "update", granted);
      win.gtag("js", new Date());
      win.gtag("set", { page_location: safePageLocation(window.location.href), page_referrer: safeReferrer() });
      // Page views are sent by hand with a redacted location (no order token).
      win.gtag("config", THIRD_PARTY.ga4Id, { send_page_view: false, allow_google_signals: false });
    }
    if (allowed.pixel && !started.pixel && !win.fbq) {
      started.pixel = true;
      pixelGranted = true;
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
  return allowed;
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
  if (!win) return;
  const allowed = initThirdParty();
  if (!allowed.ga && !allowed.pixel) return;
  const pathname = opts.path ?? window.location.pathname;
  try {
    if (allowed.ga && win.gtag && calls.ga.length) {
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
    if (allowed.pixel && win.fbq && calls.pixel.length && pixelAllowedHere(pathname)) {
      for (const c of calls.pixel) {
        if (c.eventID) win.fbq("track", c.name, c.params, { eventID: c.eventID });
        else win.fbq("track", c.name, c.params);
      }
    }
  } catch {
    // Never break the page.
  }
}

/** Adapter called by `trackShopEvent`: the same funnel event, mirrored to GA4 / Pixel (each when its category is allowed). */
export function forwardShopEvent(type: ShopEventType, data: ShopEventData = {}): void {
  if (!THIRD_PARTY_ON || typeof window === "undefined") return;
  const path = data.path ?? window.location.pathname;
  if (type === "page_view") {
    const allowed = allowedTrackers();
    viewed.ga ||= allowed.ga;
    viewed.pixel ||= allowed.pixel;
  }
  send(mapShopEvent(type, { ...data, path }, PIXEL_OPTS), { path });
}

/** Consent just given on this page: its view, skipped before, goes to the trackers that have not had it. */
export function replayPageView(): void {
  if (!THIRD_PARTY_ON || typeof window === "undefined") return;
  const allowed = allowedTrackers();
  const path = window.location.pathname;
  const calls = mapShopEvent("page_view", { path }, PIXEL_OPTS);
  const missed = { ga: allowed.ga && !viewed.ga, pixel: allowed.pixel && !viewed.pixel };
  viewed.ga ||= allowed.ga;
  viewed.pixel ||= allowed.pixel;
  send({ ga: missed.ga ? calls.ga : [], pixel: missed.pixel ? calls.pixel : [] }, { path });
}

/**
 * An order was placed (checkout answered with its number): GA `purchase` +
 * Pixel `Purchase`, once per order number in this browser. Resolves when GA
 * confirms the hit or after `maxWaitMs`, so the caller may navigate away next.
 */
export function trackPurchase(orderNumber: unknown, valueMdl: number | null | undefined, maxWaitMs = 600): Promise<void> {
  const n = cleanOrderNumber(orderNumber);
  if (!n || typeof window === "undefined") return Promise.resolve();
  const allowed = allowedTrackers();
  if (!allowed.ga && !allowed.pixel) return Promise.resolve();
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
    if (!allowed.ga) {
      window.clearTimeout(timer);
      window.setTimeout(finish, 300);
    }
  });
}
