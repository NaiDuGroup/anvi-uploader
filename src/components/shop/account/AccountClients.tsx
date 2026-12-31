"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { newLineId } from "@/lib/storefront/cart";
import { forgetAccountDraft } from "@/lib/storefront/checkoutDraft";
import { dispatchCart } from "@/lib/storefront/cartStore";
import type { RepeatLine } from "@/lib/shop/account/accountRules";
import { useShopLang } from "../ShopLangProvider";
import { turnstileHeaders, turnstileRejected } from "@/lib/turnstile/client";
import { TURNSTILE_ERROR } from "@/lib/turnstile/config";
import { turnstileText } from "@/lib/turnstile/texts";

const inputCls =
  "w-full rounded-[10px] border-[1.5px] border-(--line2) bg-white px-3.5 py-3 text-base font-medium text-(--ink) aria-[invalid=true]:border-(--err)";
const btnDark = "shop-btn-dark rounded-xl bg-(--ink) px-6 py-3.5 font-bold text-white disabled:opacity-60";

async function postJson(
  url: string,
  body: unknown,
  method = "POST",
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json", ...extraHeaders }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json().catch(() => null)) as Record<string, unknown> | null };
}

/** Pause before «Trimite din nou» can be pressed. */
const RESEND_WAIT_SEC = 60;

/** «Intră în cont»: e-mail → link + 6-digit code; the code can be typed here or asked for again. */
export function AccountLogin({ next = null }: { next?: string | null }) {
  const { t, lang, href } = useShopLang();
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [resent, setResent] = useState(false);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const errorText = (status: number, body: Record<string, unknown> | null): string => {
    const code = body?.error;
    if (code === "email_rate_limited") return t("accEmailLimit", { n: Math.max(1, Math.ceil(Number(body?.retryAfterSec ?? 0) / 60)) });
    if (code === "email_failed") return t("accEmailFailed");
    if (status === 429) return t("accRateLimited");
    if (code === "invalid_email") return t("errEmail");
    if (code === "accounts_unavailable") return t("accUnavailable");
    if (code === TURNSTILE_ERROR) return turnstileText(lang, "failed");
    return t("accError");
  };

  /** Ask for an e-mail; on success (or when the address already got its limit) the code field is shown. */
  const request = async (again: boolean) => {
    setError(null);
    setResent(false);
    setBusy(true);
    try {
      const r = await postJson("/api/shop/account/login", { email: email.trim(), lang }, "POST", await turnstileHeaders());
      if (r.status === 200) {
        setStep("code");
        setResendIn(RESEND_WAIT_SEC);
        setResent(again);
      } else {
        if (r.body?.error === TURNSTILE_ERROR) turnstileRejected();
        if (r.body?.error === "email_rate_limited") setStep("code");
        setError(errorText(r.status, r.body));
      }
    } catch {
      setError(t("errNetwork"));
    }
    setBusy(false);
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim()) {
      setError(t("errEmailEmpty"));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError(t("errEmail"));
      return;
    }
    await request(false);
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResent(false);
    setBusy(true);
    try {
      const r = await postJson("/api/shop/account/verify", { email: email.trim(), code, next });
      if (r.status === 200) {
        const to = typeof r.body?.next === "string" ? r.body.next : "/cont";
        window.location.assign(href(`/shop${to}`));
        return;
      }
      setError(r.status === 400 ? t("accCodeWrong") : errorText(r.status, r.body));
    } catch {
      setError(t("errNetwork"));
    }
    setBusy(false);
  };

  return (
    <div className="flex max-w-md flex-col gap-4">
      {step === "email" ? (
        <form onSubmit={send} noValidate className="flex flex-col gap-3.5">
          <p className="m-0 leading-relaxed text-(--muted)">{t("accLoginText")}</p>
          <label htmlFor="acc-email" className="text-sm font-semibold">
            {t("accEmail")}
          </label>
          <input
            id="acc-email"
            type="email"
            autoComplete="email"
            inputMode="email"
            className={inputCls}
            value={email}
            aria-invalid={error ? true : undefined}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ana@example.md"
          />
          <button type="submit" disabled={busy} className={btnDark}>
            {busy ? t("accSending") : t("accSendLink")}
          </button>
        </form>
      ) : (
        <form onSubmit={verify} noValidate className="flex flex-col gap-3.5">
          <h2 className="m-0 text-xl font-extrabold">{t("accSentTitle")}</h2>
          <p role="status" className="m-0 leading-relaxed text-(--muted)">
            {t("accSentText", { email: email.trim() })} {t("accSpamHint")}
          </p>
          <label htmlFor="acc-code" className="text-sm font-semibold">
            {t("accCodeLabel")}
          </label>
          <input
            id="acc-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            className={`${inputCls} text-center text-2xl tracking-[0.4em]`}
            value={code}
            aria-invalid={error ? true : undefined}
            onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, "").slice(0, 6))}
          />
          <button type="submit" disabled={busy || code.length !== 6} className={btnDark}>
            {t("accCodeSubmit")}
          </button>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <button
              type="button"
              disabled={busy || resendIn > 0}
              onClick={() => void request(true)}
              className="inline-flex min-h-10 items-center font-semibold tabular-nums underline disabled:text-(--muted) disabled:no-underline"
            >
              {resendIn > 0 ? t("accResendIn", { n: resendIn }) : t("accResend")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setStep("email");
                setCode("");
                setError(null);
                setResent(false);
              }}
              className="inline-flex min-h-10 items-center font-semibold underline"
            >
              {t("accOtherEmail")}
            </button>
          </div>
          {resent ? (
            <p role="status" className="m-0 text-sm font-semibold">
              {t("accResent")}
            </p>
          ) : null}
        </form>
      )}
      {error ? (
        <p role="alert" className="m-0 text-sm font-semibold text-(--err)">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * «/cont/verifica?token=…»: one click signs in. A button (not an automatic
 * request on load), so mail scanners that open links do not burn the
 * single-use token.
 */
export function AccountVerify({ token, next = null }: { token: string; next?: string | null }) {
  const { t, href } = useShopLang();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(token ? null : t("accVerifyFailed"));
  const go = async () => {
    setBusy(true);
    setFailed(null);
    try {
      const r = await postJson("/api/shop/account/verify", { token, next });
      if (r.status === 200) {
        const to = typeof r.body?.next === "string" ? r.body.next : "/cont";
        window.location.assign(href(`/shop${to}`));
        return;
      }
      setFailed(r.status === 429 ? t("accRateLimited") : r.status === 400 ? t("accVerifyFailed") : t("accError"));
    } catch {
      setFailed(t("errNetwork"));
    }
    setBusy(false);
  };
  return (
    <div className="flex max-w-md flex-col gap-4">
      {token ? <p className="m-0 leading-relaxed text-(--muted)">{t("accVerifyText")}</p> : null}
      {token ? (
        <button type="button" onClick={go} disabled={busy} className={btnDark}>
          {t("accLoginTitle")}
        </button>
      ) : null}
      {failed ? (
        <>
          <p role="alert" className="m-0 font-semibold text-(--err)">
            {failed}
          </p>
          <Link href={href("/shop/cont")} className="self-start font-semibold underline">
            {t("accNewLink")}
          </Link>
        </>
      ) : null}
    </div>
  );
}

/** The account menu's list; on a phone the row starts scrolled to the current page. */
export function AccountMenuRow({ className, children }: { className: string; children: React.ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const row = ref.current;
    const item = row?.querySelector<HTMLElement>("[aria-current]");
    if (row && item) row.scrollLeft += item.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - item.offsetWidth) / 2;
  }, []);
  return (
    <ul ref={ref} className={className}>
      {children}
    </ul>
  );
}

export function LogoutButton({ className }: { className: string }) {
  const { t, href } = useShopLang();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await fetch("/api/shop/account/logout", { method: "POST" }).catch(() => null);
        forgetAccountDraft();
        window.location.assign(href("/shop/cont"));
      }}
      className={className}
    >
      {t("accLogout")}
    </button>
  );
}

/** The session ended while the page was open: what to do, instead of «something went wrong». `next`: back to this page after the login. */
export function SessionEnded({ next }: { next: string }) {
  const { t, href } = useShopLang();
  return (
    <>
      {t("accSessionEnded")}{" "}
      <Link href={href(`/shop/cont?next=${encodeURIComponent(next)}`)} className="relative inline-flex min-h-11 items-center underline">
        {t("accLoginTitle")}
      </Link>
    </>
  );
}

/**
 * «Repetă comanda»: the order's lines (same stored files) go into the cart, then the cart opens.
 * `compact`: the short «Repetă» of an order card.
 */
export function RepeatOrderButton({ orderNumber, compact = false }: { orderNumber: number; compact?: boolean }) {
  const { t, lang, href } = useShopLang();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<React.ReactNode>(null);
  const run = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/shop/account/orders/${orderNumber}/repeat?lang=${lang}`, { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as { lines?: RepeatLine[]; skipped?: number } | null;
      if (!res.ok || !body?.lines) {
        setMsg(res.status === 401 ? <SessionEnded next="/cont/comenzi" /> : t("accError"));
        setBusy(false);
        return;
      }
      if (body.lines.length === 0) {
        setMsg(t("repeatNothing"));
        setBusy(false);
        return;
      }
      const now = Date.now();
      // A full cart takes what fits; the rest is refused with the «max N lines» notice (shown on the cart too).
      for (const l of body.lines) {
        if (!dispatchCart({ type: "add", line: { ...l, id: newLineId(), addedAt: now } })) break;
      }
      if (body.skipped) window.alert(t("repeatSkipped", { n: body.skipped }));
      router.push(href("/shop/cos"));
    } catch {
      setMsg(t("errNetwork"));
      setBusy(false);
    }
  };
  return (
    <div className={`flex flex-col gap-2 ${compact ? "items-end" : ""}`}>
      <button
        type="button"
        onClick={run}
        disabled={busy}
        aria-label={compact && !busy ? t("accRepeatAria", { number: orderNumber }) : undefined}
        className={compact ? "shop-btn-dark min-h-11 rounded-xl bg-(--ink) px-4 text-[15px] font-bold disabled:opacity-60" : `${btnDark} self-start`}
      >
        {busy ? t("repeatAdding") : t(compact ? "accRepeat" : "repeatOrder")}
      </button>
      {msg ? (
        <span role="alert" className="text-sm font-semibold text-(--err)">
          {msg}
        </span>
      ) : null}
    </div>
  );
}
