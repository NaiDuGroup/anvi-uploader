"use client";

import Link from "next/link";
import Script from "next/script";
import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  THIRD_PARTY,
  THIRD_PARTY_ON,
  bannerReopened,
  readConsent,
  reopenConsentBanner,
  replayPageView,
  setConsent,
  subscribeConsent,
} from "@/lib/storefront/thirdPartyAnalytics";
import type { ConsentState } from "@/lib/shop/analytics/thirdParty";
import { useShopLang } from "./ShopLangProvider";

/** Server render and hydration: nothing (the choice lives in the browser). */
const SSR = "ssr";

function snapshot(): string {
  return `${readConsent()}|${bannerReopened() ? 1 : 0}`;
}

function useConsent(): { state: ConsentState | typeof SSR; reopened: boolean } {
  const snap = useSyncExternalStore(subscribeConsent, snapshot, () => SSR);
  if (snap === SSR) return { state: SSR, reopened: false };
  const [state, r] = snap.split("|");
  return { state: state as ConsentState, reopened: r === "1" };
}

/**
 * GA4 + Meta Pixel on the storefront (rendered by the shop layout only, never
 * on the uploader / admin / cabinet): the cookie banner, and the two scripts
 * once the visitor accepted. Off when neither id is configured. Events
 * themselves come from the first-party funnel (`trackShopEvent` → adapter).
 */
export function ShopThirdPartyAnalytics() {
  const { state, reopened } = useConsent();
  const granted = state === "granted";
  const prev = useRef<string>(SSR);

  useEffect(() => {
    // Accepted on this page: its page view was skipped before, send it now.
    if (granted && prev.current !== SSR && prev.current !== "granted") replayPageView();
    prev.current = state;
  }, [state, granted]);

  if (!THIRD_PARTY_ON || state === SSR) return null;
  const showBanner = state !== "optout" && (state === "unknown" || reopened);
  return (
    <>
      {granted && THIRD_PARTY.ga4Id ? (
        <Script
          id="anvi-gtag"
          src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(THIRD_PARTY.ga4Id)}`}
          strategy="afterInteractive"
        />
      ) : null}
      {granted && THIRD_PARTY.metaPixelId ? (
        <Script id="anvi-fbevents" src="https://connect.facebook.net/en_US/fbevents.js" strategy="afterInteractive" />
      ) : null}
      {showBanner ? <CookieBanner /> : null}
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

function CookieBanner() {
  const { t, href } = useShopLang();
  const ref = useRef<HTMLElement>(null);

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

  const choose = (choice: "granted" | "denied") => {
    const hadFocus = ref.current?.contains(document.activeElement) ?? false;
    setConsent(choice);
    if (hadFocus) window.setTimeout(focusMain, 0);
  };

  const btn =
    "min-h-11 flex-1 cursor-pointer rounded-xl border border-(--ink) bg-white px-4 py-2 text-sm font-bold text-(--ink) hover:bg-(--soft) focus-visible:outline-2 focus-visible:outline-offset-2 md:min-h-10 md:py-1.5";
  return (
    // Early in the DOM (right after «skip to content») so keyboard users reach it first; never focused on its own.
    <section
      ref={ref}
      aria-label={t("cookieBannerLabel")}
      data-cookie-banner
      className="fixed inset-x-3 bottom-[calc(80px+env(safe-area-inset-bottom))] z-50 flex flex-col gap-3 rounded-2xl border border-(--line) bg-white p-4 text-sm leading-snug text-(--ink) shadow-lg md:inset-x-auto md:bottom-3 md:left-3 md:max-w-[380px] md:gap-2.5 md:p-3 md:text-[13px]"
    >
      <p className="m-0">
        {t("cookieBannerText")}{" "}
        <Link href={href("/shop/confidentialitate")} className="font-semibold underline">
          {t("cookieMore")}
        </Link>
      </p>
      <div className="flex gap-2">
        <button type="button" className={btn} onClick={() => choose("granted")}>
          {t("cookieAccept")}
        </button>
        <button type="button" className={btn} onClick={() => choose("denied")}>
          {t("cookieDecline")}
        </button>
      </div>
    </section>
  );
}

function bannerShownSnapshot(): boolean {
  const s = readConsent();
  return s !== "optout" && (s === "unknown" || bannerReopened());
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
  return readConsent() === "optout";
}

/** «Cookie settings» in the shop footer: shows the banner again (absent when no id is set or DNT / GPC is on). */
export function CookieSettingsButton({ className = "" }: { className?: string }) {
  const { t } = useShopLang();
  // Server / hydration: shown; hidden after hydration when the browser opts out.
  const optOut = useSyncExternalStore(subscribeConsent, optOutSnapshot, () => false);
  if (!THIRD_PARTY_ON || optOut) return null;
  return (
    <button
      type="button"
      onClick={reopenConsentBanner}
      className={`cursor-pointer border-0 bg-transparent p-0 text-left text-inherit ${className}`}
    >
      {t("cookieSettings")}
    </button>
  );
}
