import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SHOP_LANGS, shopT } from "@/lib/storefront/i18n";
import {
  CONSENT_DAYS,
  CONSENT_KEY,
  COOKIE_TEXT_VERSION,
  activeChoice,
  consentState,
  consentTextVersion,
  cookieNotAllowed,
  googleConsent,
  nextConsentRecord,
  parseConsentLogEntry,
  parseConsentRecord,
  withoutPending,
  type ConsentRecord,
} from "./cookieConsent";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 12);
const V = COOKIE_TEXT_VERSION;
const hex = (c: string) => c.repeat(32);
const rec = (o: Partial<ConsentRecord> = {}): ConsentRecord => ({ v: 2, analytics: true, marketing: false, at: NOW, textVersion: V, ...o });
let n = 0;
const ctx = (via: "accept_all" | "save" | "decline", o = {}) => ({
  via,
  now: NOW,
  textVersion: V,
  lang: "ro" as const,
  newId: () => (++n).toString(16).padStart(32, "0"),
  ...o,
});
const BOTH = { analytics: true, marketing: true };
const STATS = { analytics: true, marketing: false };
const ADS = { analytics: false, marketing: true };
const NONE = { analytics: false, marketing: false };

describe("record", () => {
  it("round-trips, lasts 180 days, is asked again after that", () => {
    const raw = JSON.stringify(rec());
    expect(consentState(raw, false, NOW + CONSENT_DAYS * DAY, V)).toEqual({ status: "chosen", ...STATS });
    expect(consentState(raw, false, NOW + CONSENT_DAYS * DAY + 1, V)).toEqual({ status: "unknown", ...NONE });
    expect(activeChoice(rec({ at: NOW + 10 * DAY }), NOW, V)).toBeNull();
  });
  it("new texts → asked again, nothing allowed meanwhile", () => {
    expect(consentState(JSON.stringify(rec({ textVersion: "2026-01-01" })), false, NOW, V)).toEqual({ status: "unknown", ...NONE });
  });
  it("statistics offered later (GA4 id added) → asked again", () => {
    expect(consentTextVersion(false)).not.toBe(consentTextVersion(true));
    expect(activeChoice(rec({ ...ADS, textVersion: consentTextVersion(false) }), NOW, consentTextVersion(true))).toBeNull();
  });
  it("old v1 records and junk are no choice", () => {
    for (const raw of [null, "", "{", "null", "5", JSON.stringify({ v: 1, choice: "granted", at: NOW }), JSON.stringify({ ...rec(), analytics: "yes" }), JSON.stringify({ ...rec(), at: null })]) {
      expect(parseConsentRecord(raw), String(raw)).toBeNull();
      expect(consentState(raw, false, NOW, V).status).toBe("unknown");
    }
    expect(CONSENT_KEY).toBe("anvi_cookie_consent");
  });
  it("DNT / GPC wins over a stored accept", () => {
    expect(consentState(JSON.stringify(rec(BOTH)), true, NOW, V)).toEqual({ status: "optout", ...NONE });
  });
});

describe("nextConsentRecord", () => {
  it("first refusal: no id, nothing to log", () => {
    const { record, changed } = nextConsentRecord(null, NONE, ctx("decline"));
    expect(changed).toBe(true);
    expect(record).toEqual({ v: 2, ...NONE, at: NOW, textVersion: V });
  });
  it("give → change → withdraw → give: one id, one entry each", () => {
    let r = nextConsentRecord(null, BOTH, ctx("accept_all")).record;
    r = nextConsentRecord(r, STATS, ctx("save")).record;
    r = nextConsentRecord(r, NONE, ctx("decline")).record;
    r = nextConsentRecord(r, ADS, ctx("save")).record;
    expect(r.pending!.map((e) => [e.action, e.analytics, e.marketing])).toEqual([
      ["accept_all", true, true],
      ["custom", true, false],
      ["withdraw", false, false],
      ["custom", false, true],
    ]);
    expect(new Set(r.pending!.map((e) => e.consentId))).toEqual(new Set([r.id]));
    expect(new Set(r.pending!.map((e) => e.id)).size).toBe(4);
    for (const e of r.pending!) expect(parseConsentLogEntry(JSON.parse(JSON.stringify(e)))).toEqual(e);
    expect(parseConsentRecord(JSON.stringify(r))).toEqual(r);
  });
  it("saving both off is a withdrawal after consent, a plain refusal before it", () => {
    expect(nextConsentRecord(rec({ id: hex("a") }), NONE, ctx("save")).record.pending![0]!.action).toBe("withdraw");
    expect(nextConsentRecord(null, NONE, ctx("save")).record.pending).toBeUndefined();
  });
  it("the same choice again changes nothing; after expiry it counts as given anew", () => {
    const r = rec({ id: hex("a") });
    expect(nextConsentRecord(r, STATS, ctx("save"))).toEqual({ record: r, changed: false });
    const later = nextConsentRecord(r, STATS, ctx("save", { now: NOW + 200 * DAY }));
    expect(later.changed).toBe(true);
    expect(later.record.pending).toHaveLength(1);
    expect(later.record.id).toBe(hex("a"));
  });
  it("refusing new texts after an earlier consent is logged as a withdrawal", () => {
    const { record } = nextConsentRecord(rec({ id: hex("a"), textVersion: "2026-01-01" }), NONE, ctx("decline"));
    expect(record.pending![0]).toMatchObject({ action: "withdraw", consentId: hex("a"), textVersion: V });
  });
  it("a confirmed entry leaves the queue, the choice stays", () => {
    const r = nextConsentRecord(null, BOTH, ctx("accept_all")).record;
    const done = withoutPending(r, r.pending![0]!.id);
    expect(done.pending).toBeUndefined();
    expect(done).toMatchObject({ ...BOTH, id: r.id });
    expect(withoutPending(r, hex("f")).pending).toHaveLength(1);
  });
});

describe("parseConsentLogEntry", () => {
  const ok = { id: hex("a"), consentId: hex("b"), ...BOTH, textVersion: V, lang: "ru", action: "accept_all" };
  it("accepts valid entries", () => {
    expect(parseConsentLogEntry(ok)).toEqual(ok);
    expect(parseConsentLogEntry({ ...ok, analytics: false, textVersion: `${V}-ads` })).not.toBeNull();
  });
  it("rejects everything else", () => {
    for (const bad of [
      null,
      [],
      "x",
      {},
      { ...ok, ip: "1.2.3.4" },
      { ...ok, id: "A".repeat(32) },
      { ...ok, id: hex("a") + "0" },
      { ...ok, consentId: "me@example.test" },
      { ...ok, consentId: undefined },
      { ...ok, analytics: 1 },
      { ...ok, marketing: "true" },
      { ...ok, textVersion: "2020-01-01" },
      { ...ok, textVersion: `${V}-ads` },
      { ...ok, textVersion: `${V}-ads-ads`, analytics: false },
      { ...ok, lang: "de" },
      { ...ok, action: "decline" },
      { ...ok, marketing: false },
      { ...ok, action: "custom", ...NONE },
      { ...ok, action: "withdraw" },
    ]) {
      expect(parseConsentLogEntry(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe("categories", () => {
  it("cookies to delete per refused category", () => {
    const names = ["_ga", "_ga_TEST123", "_gid", "_gat", "_gat_gtag_X", "_fbp", "_fbc", "_gcl_au", "_gcl_aw", "shop_lang", "_game", "anvi_fbp"];
    const gone = (c: typeof BOTH) => names.filter((x) => cookieNotAllowed(x, c));
    expect(gone(BOTH)).toEqual([]);
    expect(gone(ADS)).toEqual(["_ga", "_ga_TEST123", "_gid", "_gat", "_gat_gtag_X"]);
    expect(gone(STATS)).toEqual(["_fbp", "_fbc", "_gcl_au", "_gcl_aw"]);
    expect(gone(NONE)).toHaveLength(9);
  });
  it("Google signals", () => {
    expect(googleConsent(STATS)).toEqual({ analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    expect(Object.values(googleConsent(BOTH))).toEqual(Array(4).fill("granted"));
    expect(Object.values(googleConsent(NONE))).toEqual(Array(4).fill("denied"));
  });
});

describe("texts", () => {
  const KEYS = [
    "cookieBannerText",
    "cookieBannerTextAds",
    "cookieAccept",
    "cookieDecline",
    "cookieChoose",
    "cookieSave",
    "cookieNecessary",
    "cookieNecessaryText",
    "cookieAlwaysOn",
    "cookieStats",
    "cookieStatsText",
    "cookieAds",
    "cookieAdsText",
  ] as const;
  it("all three languages, each naming Google and Meta and personalised ads", () => {
    for (const lang of SHOP_LANGS) {
      const t = shopT(lang);
      for (const k of KEYS) expect(t(k).trim(), `${lang} ${k}`).not.toBe("");
      for (const k of ["cookieBannerText", "cookieBannerTextAds", "cookieAdsText"] as const) {
        expect(t(k), `${lang} ${k}`).toMatch(/Google.*Meta/);
        expect(t(k), `${lang} ${k}`).toMatch(/personaliz|personalis|персональн/);
      }
    }
  });
  it("changed texts need a new COOKIE_TEXT_VERSION (the log proves which text was agreed to)", () => {
    const all = SHOP_LANGS.map((l) => KEYS.map((k) => shopT(l)(k)).join("\n")).join("\n");
    const hash = createHash("sha256").update(all).digest("hex").slice(0, 16);
    // Texts changed? Bump COOKIE_TEXT_VERSION, keep the old one in COOKIE_TEXT_VERSIONS, then update this pair.
    expect([COOKIE_TEXT_VERSION, hash]).toEqual(["2026-12-12", "502624ab2e8e2be4"]);
  });
});
