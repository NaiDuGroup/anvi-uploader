"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Script from "next/script";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  STATS_OFFERED,
  THIRD_PARTY,
  THIRD_PARTY_ON,
  allowedTrackers,
  clearRefusedCookies,
  closeConsentSettings,
  flushConsentLog,
  readConsent,
  reopenConsentSettings,
  replayPageView,
  saveConsent,
  settingsReopened,
  subscribeConsent,
} from "@/lib/storefront/thirdPartyAnalytics";
import type { ConsentChoice, ConsentVia } from "@/lib/shop/analytics/cookieConsent";
import { useShopLang } from "./ShopLangProvider";

/** Server render and hydration: nothing (the choice lives in the browser). */
const SSR = "ssr";

/** `status | ga | pixel | reopened`, a string so that equal states are equal snapshots. */
function snapshot(): string {
  const c = readConsent();
  const on = allowedTrackers(c);
  return [c.status, on.ga ? 1 : 0, on.pixel ? 1 : 0, settingsReopened()].join("|");
}

/**
 * GA4 + Meta Pixel on the storefront (rendered by the shop layout only, never
 * on the uploader / admin / cabinet): the cookie banner, and each script once
 * the visitor allowed its category. Off when neither id is configured. Events
 * themselves come from the first-party funnel (`trackShopEvent` → adapter).
 */
export function ShopThirdPartyAnalytics() {
  const snap = useSyncExternalStore(subscribeConsent, snapshot, () => SSR);
  const pathname = usePathname();
  const [status, gaOn, pixelOn, reopened] = snap.split("|");
  const ga = gaOn === "1";
  const pixel = pixelOn === "1";
  const prev = useRef<{ ga: boolean; pixel: boolean } | null>(null);

  useEffect(() => {
    if (snap === SSR) return;
    // Allowed on this page: its page view was skipped before, send it now.
    if (prev.current && ((ga && !prev.current.ga) || (pixel && !prev.current.pixel))) replayPageView();
    prev.current = { ga, pixel };
  }, [snap, ga, pixel]);

  useEffect(() => clearRefusedCookies(), []);
  // Changes of consent the server has not confirmed yet.
  useEffect(() => flushConsentLog(), [pathname]);

  if (!THIRD_PARTY_ON || snap === SSR) return null;
  const inSettings = reopened !== "0";
  return (
    <>
      {ga && THIRD_PARTY.ga4Id ? (
        <Script
          id="anvi-gtag"
          src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(THIRD_PARTY.ga4Id)}`}
          strategy="afterInteractive"
        />
      ) : null}
      {pixel ? <Script id="anvi-fbevents" src="https://connect.facebook.net/en_US/fbevents.js" strategy="afterInteractive" /> : null}
      {status !== "optout" && (status === "unknown" || inSettings) ? <CookieBanner key={reopened} startInSettings={inSettings} /> : null}
    </>
  );
}

/** CSS variable with the banner's height: {@link CookieBannerSpacer} keeps that much room under the footer. */
const BANNER_H_VAR = "--anvi-cookie-banner-h";

/** After a choice the banner unmounts: keyboard focus goes to the page content, not `<body>`. */
function focusMain(): void {
  const main = document.getElementById("shop-main");
  if (!main) return;
  if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
  main.focus({ preventScroll: true });
}

function CookieBanner({ startInSettings }: { startInSettings: boolean }) {
  const { t, href, lang } = useShopLang();
  const ref = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);
  const [settings, setSettings] = useState(startInSettings);
  // Off until chosen; the saved choice when there is one.
  const [draft, setDraft] = useState<ConsentChoice>(() => {
    const c = readConsent();
    return { analytics: c.analytics, marketing: c.marketing };
  });

  useEffect(() => {
    const el = ref.current;
    const root = document.documentElement;
    if (!el) return;
    const sync = () => root.style.setProperty(BANNER_H_VAR, `${Math.ceil(el.getBoundingClientRect().height)}px`);
    sync();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sync);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty(BANNER_H_VAR);
    };
  }, []);

  // The settings only open on a click, so moving the focus there is expected (never on page load).
  useEffect(() => {
    if (settings) titleRef.current?.focus({ preventScroll: true });
  }, [settings]);

  /** The card goes away: the focus returns to the footer link that opened it, else to the page content. */
  const restoreFocus = (opener: HTMLElement | null) => {
    if (!ref.current?.contains(document.activeElement)) return;
    window.setTimeout(() => {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
      else focusMain();
    }, 0);
  };

  const choose = (choice: ConsentChoice, via: ConsentVia) => {
    restoreFocus(closeConsentSettings());
    saveConsent(choice, via, lang);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape" || !settings) return;
    if (readConsent().status === "chosen") {
      restoreFocus(closeConsentSettings());
    } else {
      // No choice yet: back to the first level, still nothing allowed.
      setSettings(false);
      window.setTimeout(() => settingsBtnRef.current?.focus({ preventScroll: true }), 0);
    }
  };

  const btn =
    "min-h-11 flex-1 cursor-pointer rounded-xl border border-(--ink) bg-white px-3 py-2 text-sm font-bold text-(--ink) hover:bg-(--soft) focus-visible:outline-2 focus-visible:outline-offset-2 md:min-h-10 md:py-1.5";
  const details = (
    <Link href={href("/shop/confidentialitate")} className="font-semibold underline">
      {t("cookieMore")}
    </Link>
  );
  return (
    // Early in the DOM (right after «skip to content») so keyboard users reach it first; never focused on page load.
    <section
      ref={ref}
      aria-label={t("cookieBannerLabel")}
      data-cookie-banner
      onKeyDown={onKeyDown}
      className="fixed inset-x-3 bottom-[calc(80px+env(safe-area-inset-bottom))] z-50 flex max-h-[calc(100dvh-92px-env(safe-area-inset-bottom))] flex-col gap-3 overflow-y-auto overscroll-contain rounded-2xl border border-(--line) bg-white p-4 text-sm leading-snug text-(--ink) shadow-lg md:inset-x-auto md:bottom-3 md:left-3 md:max-h-[calc(100dvh-24px)] md:max-w-[380px] md:gap-2.5 md:p-3 md:text-[13px]"
    >
      {settings ? (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <h2 ref={titleRef} tabIndex={-1} className="m-0 text-base font-extrabold">
              {t("cookieSettings")}
            </h2>
            {details}
          </div>
          <div className="flex items-start justify-between gap-3">
            <CategoryText name={t("cookieNecessary")}>{t("cookieNecessaryText")}</CategoryText>
            <span className="shrink-0 text-xs font-bold text-(--muted)">{t("cookieAlwaysOn")}</span>
          </div>
          {STATS_OFFERED ? (
            <CategorySwitch
              name={t("cookieStats")}
              text={t("cookieStatsText")}
              checked={draft.analytics}
              onChange={(analytics) => setDraft((d) => ({ ...d, analytics }))}
            />
          ) : null}
          <CategorySwitch
            name={t("cookieAds")}
            text={t("cookieAdsText")}
            checked={draft.marketing}
            onChange={(marketing) => setDraft((d) => ({ ...d, marketing }))}
          />
          <button type="button" className={`${btn} flex-none`} onClick={() => choose(draft, "save")}>
            {t("cookieSave")}
          </button>
        </>
      ) : (
        <p className="m-0">
          {t(STATS_OFFERED ? "cookieBannerText" : "cookieBannerTextAds")} {details}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" className={btn} onClick={() => choose({ analytics: STATS_OFFERED, marketing: true }, "accept_all")}>
          {t("cookieAccept")}
        </button>
        <button type="button" className={btn} onClick={() => choose({ analytics: false, marketing: false }, "decline")}>
          {t("cookieDecline")}
        </button>
      </div>
      {settings ? null : (
        <button
          ref={settingsBtnRef}
          type="button"
          className="-my-2 min-h-11 cursor-pointer rounded-xl border-0 bg-transparent px-3 text-sm font-semibold text-(--ink) underline focus-visible:outline-2 focus-visible:-outline-offset-2 md:min-h-8"
          onClick={() => setSettings(true)}
        >
          {t("cookieChoose")}
        </button>
      )}
    </section>
  );
}

function CategoryText({ name, children, textId }: { name: string; children: ReactNode; textId?: string }) {
  return (
    <span className="min-w-0">
      <span className="block font-bold">{name}</span>
      <span id={textId} className="block text-(--muted)">
        {children}
      </span>
    </span>
  );
}

/** One optional category: a native checkbox drawn as a switch; the whole row is its label. */
function CategorySwitch({
  name,
  text,
  checked,
  onChange,
}: {
  name: string;
  text: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  const textId = useId();
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3">
      <CategoryText name={name} textId={textId}>
        {text}
      </CategoryText>
      <input
        type="checkbox"
        role="switch"
        aria-label={name}
        aria-describedby={textId}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="relative m-0 h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-(--muted2) bg-white transition-colors before:absolute before:top-[3px] before:left-[3px] before:h-3.5 before:w-3.5 before:rounded-full before:bg-(--muted2) before:transition-[transform,background-color] before:content-[''] checked:border-(--ink) checked:bg-(--ink) checked:before:translate-x-5 checked:before:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 forced-colors:appearance-auto"
      />
    </label>
  );
}

function bannerShownSnapshot(): boolean {
  const { status } = readConsent();
  return status !== "optout" && (status === "unknown" || settingsReopened() > 0);
}

/**
 * Room under the footer while the banner is shown (it sits over the page's
 * bottom edge): the footer links can still be scrolled
 * clear of it. Rendered at the end of the shop layout; nothing once a choice is made.
 */
export function CookieBannerSpacer() {
  const shown = useSyncExternalStore(subscribeConsent, bannerShownSnapshot, () => false);
  if (!THIRD_PARTY_ON || !shown) return null;
  return <div aria-hidden="true" className="shrink-0" style={{ height: `calc(var(${BANNER_H_VAR}, 0px) + 12px)` }} />;
}

function optOutSnapshot(): boolean {
  return readConsent().status === "optout";
}

/** «Cookie settings» in the shop footer: opens the banner's settings with the saved choice (absent when no id is set or DNT / GPC is on). */
export function CookieSettingsButton({ className = "" }: { className?: string }) {
  const { t } = useShopLang();
  // Server / hydration: shown; hidden after hydration when the browser opts out.
  const optOut = useSyncExternalStore(subscribeConsent, optOutSnapshot, () => false);
  if (!THIRD_PARTY_ON || optOut) return null;
  return (
    <button
      type="button"
      onClick={(e) => reopenConsentSettings(e.currentTarget)}
      className={`cursor-pointer border-0 bg-transparent p-0 text-left text-inherit ${className}`}
    >
      {t("cookieSettings")}
    </button>
  );
}
