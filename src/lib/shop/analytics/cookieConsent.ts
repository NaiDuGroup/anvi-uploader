/**
 * Cookie consent by category (statistics / advertising): the record kept in
 * the visitor's browser, what happens to it on a choice, and the wire format
 * of the server-side proof log (`POST /api/shop/consent`). Pure (client-safe,
 * no DOM). The banner is `ShopThirdPartyAnalytics.tsx`, the browser side
 * `src/lib/storefront/thirdPartyAnalytics.ts`.
 */

export const CONSENT_KEY = "anvi_cookie_consent";
/** A choice is asked again after this many days. */
export const CONSENT_DAYS = 180;
const DAY_MS = 86_400_000;

/**
 * Version of the banner / settings texts (`cookie*` in `storefront/i18n.ts`).
 * Change it whenever those texts or the purposes / recipients change in
 * substance: every visitor is asked again, and the log keeps which text was
 * agreed to. Append the new value to {@link COOKIE_TEXT_VERSIONS}; the texts
 * themselves stay in git (a test pins them to the version).
 */
export const COOKIE_TEXT_VERSION = "2026-12-12";
/** Every version ever published: a tab opened before a deploy still logs its choice. */
export const COOKIE_TEXT_VERSIONS: readonly string[] = [COOKIE_TEXT_VERSION];
/** Added to the version when only the advertising category was offered (no GA4 id). */
const ADS_ONLY_SUFFIX = "-ads";

/**
 * Rows of the consent log are deleted after this many months
 * (`/api/cron/shop-events-retention`). A working value: the lawyer must
 * confirm how long the proof of consent has to be kept.
 */
export const COOKIE_CONSENT_LOG_RETENTION_MONTHS = 36;

export interface ConsentChoice {
  /** Statistics: Google Analytics 4. */
  analytics: boolean;
  /** Advertising: Meta Pixel and Google's ad_storage / ad_user_data / ad_personalization. */
  marketing: boolean;
}

/**
 * The text version for this set of categories. Statistics appearing later
 * (a GA4 id added) changes it, so people who were never asked about
 * statistics are asked.
 */
export function consentTextVersion(analyticsOffered: boolean): string {
  return analyticsOffered ? COOKIE_TEXT_VERSION : COOKIE_TEXT_VERSION + ADS_ONLY_SUFFIX;
}

// ─── Log entries ────────────────────────────────────────────────────────────

export const CONSENT_ACTIONS = ["accept_all", "custom", "withdraw"] as const;
export type ConsentAction = (typeof CONSENT_ACTIONS)[number];
export const CONSENT_LANGS = ["ro", "ru", "en"] as const;
export type ConsentLang = (typeof CONSENT_LANGS)[number];

/** One change of consent = one row of `shop_cookie_consents`. */
export interface ConsentLogEntry extends ConsentChoice {
  /** Random id of this change: sending it twice stores one row. */
  id: string;
  /** Random id of the browser's consent record, links the changes of one visitor. */
  consentId: string;
  textVersion: string;
  lang: ConsentLang;
  action: ConsentAction;
}

/** Request body limit, bytes (a real entry is ~250). */
export const CONSENT_LOG_MAX_BODY = 1024;
const ID_RE = /^[0-9a-f]{32}$/;
const ENTRY_KEYS = ["action", "analytics", "consentId", "id", "lang", "marketing", "textVersion"];

/** A log entry exactly as the browser sends it, else null: no other keys, known versions, an action that fits the choice. */
export function parseConsentLogEntry(body: unknown): ConsentLogEntry | null {
  if (body == null || typeof body !== "object" || Array.isArray(body)) return null;
  const e = body as Record<string, unknown>;
  if (Object.keys(e).sort().join() !== ENTRY_KEYS.join()) return null;
  const { id, consentId, analytics, marketing, textVersion, lang, action } = e;
  if (typeof id !== "string" || !ID_RE.test(id) || typeof consentId !== "string" || !ID_RE.test(consentId)) return null;
  if (typeof analytics !== "boolean" || typeof marketing !== "boolean") return null;
  if (typeof textVersion !== "string" || typeof lang !== "string" || typeof action !== "string") return null;
  const adsOnly = textVersion.endsWith(ADS_ONLY_SUFFIX);
  const base = adsOnly ? textVersion.slice(0, -ADS_ONLY_SUFFIX.length) : textVersion;
  if (!COOKIE_TEXT_VERSIONS.includes(base)) return null;
  if (!(CONSENT_LANGS as readonly string[]).includes(lang)) return null;
  if (adsOnly && analytics) return null;
  const fits =
    action === "accept_all"
      ? marketing && (analytics || adsOnly)
      : action === "custom"
        ? analytics || marketing
        : action === "withdraw" && !analytics && !marketing;
  if (!fits) return null;
  return { id, consentId, analytics, marketing, textVersion, lang: lang as ConsentLang, action: action as ConsentAction };
}

// ─── Record (localStorage) ──────────────────────────────────────────────────

export interface ConsentRecord extends ConsentChoice {
  v: 2;
  /** When the choice was made, ms. */
  at: number;
  textVersion: string;
  /** Random, set when the visitor first gives consent; a visitor who only ever refused has none. */
  id?: string;
  /** Changes the server has not confirmed yet (sent again on the next page view). */
  pending?: ConsentLogEntry[];
}

/** Unconfirmed changes kept at most (the newest). */
const PENDING_MAX = 20;

/** The stored record whatever its age or text version; null when absent, unreadable or of the old v1 format. */
export function parseConsentRecord(raw: string | null | undefined): ConsentRecord | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown> | null;
    if (o?.v !== 2 || typeof o.analytics !== "boolean" || typeof o.marketing !== "boolean") return null;
    if (typeof o.at !== "number" || !Number.isFinite(o.at) || typeof o.textVersion !== "string") return null;
    const id = typeof o.id === "string" && ID_RE.test(o.id) ? o.id : undefined;
    const pending = Array.isArray(o.pending)
      ? o.pending.map(parseConsentLogEntry).filter((e): e is ConsentLogEntry => e != null)
      : [];
    return {
      v: 2,
      analytics: o.analytics,
      marketing: o.marketing,
      at: o.at,
      textVersion: o.textVersion,
      ...(id ? { id } : {}),
      ...(pending.length ? { pending } : {}),
    };
  } catch {
    return null;
  }
}

/** The choice still in force: made for the current texts and at most {@link CONSENT_DAYS} old; else null (ask again). */
export function activeChoice(r: ConsentRecord | null, now: number, textVersion: string): ConsentChoice | null {
  if (!r || r.textVersion !== textVersion) return null;
  if (r.at > now + DAY_MS || now - r.at > CONSENT_DAYS * DAY_MS) return null;
  return { analytics: r.analytics, marketing: r.marketing };
}

/** `unknown`: not asked yet, expired or new texts → banner; `optout`: DNT / GPC → treated as declined, no banner. */
export interface ConsentState extends ConsentChoice {
  status: "unknown" | "optout" | "chosen";
}

/** What the page does: the browser's DNT / GPC wins over everything. */
export function consentState(
  raw: string | null | undefined,
  optsOut: boolean,
  now: number,
  textVersion: string,
): ConsentState {
  if (optsOut) return { status: "optout", analytics: false, marketing: false };
  const c = activeChoice(parseConsentRecord(raw), now, textVersion);
  return c ? { status: "chosen", ...c } : { status: "unknown", analytics: false, marketing: false };
}

/** The button the visitor pressed. */
export type ConsentVia = "accept_all" | "save" | "decline";

/**
 * The record after a choice. `changed: false` = the same choice is still in
 * force: nothing to store or log. A refusal by someone who never consented
 * gets no id and no log entry.
 */
export function nextConsentRecord(
  prev: ConsentRecord | null,
  choice: ConsentChoice,
  ctx: { via: ConsentVia; now: number; textVersion: string; lang: ConsentLang; newId: () => string },
): { record: ConsentRecord; changed: boolean } {
  const { analytics, marketing } = choice;
  const current = activeChoice(prev, ctx.now, ctx.textVersion);
  if (prev && current && current.analytics === analytics && current.marketing === marketing) {
    return { record: prev, changed: false };
  }
  const gives = analytics || marketing;
  const gave = prev != null && (prev.analytics || prev.marketing);
  const action: ConsentAction | null = gives ? (ctx.via === "accept_all" ? "accept_all" : "custom") : gave ? "withdraw" : null;
  const id = prev?.id ?? (action ? ctx.newId() : undefined);
  const pending = [...(prev?.pending ?? [])];
  if (action && id) {
    pending.push({ id: ctx.newId(), consentId: id, analytics, marketing, textVersion: ctx.textVersion, lang: ctx.lang, action });
  }
  return {
    changed: true,
    record: {
      v: 2,
      analytics,
      marketing,
      at: ctx.now,
      textVersion: ctx.textVersion,
      ...(id ? { id } : {}),
      ...(pending.length ? { pending: pending.slice(-PENDING_MAX) } : {}),
    },
  };
}

/** The record without the log entry `entryId` (the server has it). */
export function withoutPending(r: ConsentRecord, entryId: string): ConsentRecord {
  const { pending, ...rest } = r;
  const left = (pending ?? []).filter((e) => e.id !== entryId);
  return left.length ? { ...rest, pending: left } : rest;
}

// ─── Cookies and Google consent signals ─────────────────────────────────────

const ANALYTICS_COOKIE_RE = /^(_ga|_ga_.+|_gac_.+|_gid|_gat.*)$/;
const MARKETING_COOKIE_RE = /^(_fbp|_fbc|_gcl_.+|_gac_.+)$/;

/** This cookie belongs to a category the visitor did not allow. */
export function cookieNotAllowed(name: string, choice: ConsentChoice): boolean {
  return (!choice.analytics && ANALYTICS_COOKIE_RE.test(name)) || (!choice.marketing && MARKETING_COOKIE_RE.test(name));
}

/** Google Consent Mode v2 signals for a choice. */
export function googleConsent(choice: ConsentChoice) {
  const ads = choice.marketing ? "granted" : "denied";
  return {
    ad_storage: ads,
    analytics_storage: choice.analytics ? "granted" : "denied",
    ad_user_data: ads,
    ad_personalization: ads,
  };
}
