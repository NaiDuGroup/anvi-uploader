"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { LazyPart } from "@/lib/chunks/lazyPart";
import type { ShopLang } from "@/lib/storefront/i18n";
import { loadingT } from "@/lib/studio/i18n.loading";

/** A spinner this long is no longer «a moment». */
export const TELL_AFTER_MS = 20_000;
/** The button's own try. */
const TRY_MS = 10_000;

/** What opening the page anew costs; said before the customer does it. */
export interface LazyPartReload {
  note: "keepsModel" | "losesNothing" | "losesFile" | "keepsDesign" | "losesOrder";
  /** Instead of a plain reload. */
  go?: () => void;
}

/** True once the part has been waited for too long, or cannot be loaded. The load itself goes on. */
export function useLazyPartLate(part: LazyPart): boolean {
  const state = useSyncExternalStore(part.subscribe, part.state, () => "loading" as const);
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (state === "done") return;
    const h = setTimeout(() => setLong(true), TELL_AFTER_MS);
    window.addEventListener("online", part.retry);
    return () => {
      clearTimeout(h);
      window.removeEventListener("online", part.retry);
    };
  }, [part, state]);
  return state === "failed" || (long && state !== "done");
}

/** While a lazy part loads: its spinner, then a calm message with a button. */
export function LazyPartWait({ part, lang, spinner, view3d = false, reload }: { part: LazyPart; lang: ShopLang; spinner: ReactNode; view3d?: boolean; reload?: LazyPartReload }) {
  return useLazyPartLate(part) ? <LazyPartMessage part={part} lang={lang} view3d={view3d} reload={reload} /> : spinner;
}

export function LazyPartMessage({ part, lang, view3d = false, reload }: { part: LazyPart; lang: ShopLang; view3d?: boolean; reload?: LazyPartReload }) {
  const t = loadingT(lang);
  const canReload: boolean = reload != null;
  const [step, setStep] = useState<"ask" | "trying" | "tried">("ask");
  useEffect(() => {
    if (step !== "trying") return;
    const h = setTimeout(() => setStep(canReload ? "tried" : "ask"), TRY_MS);
    return () => clearTimeout(h);
  }, [step, canReload]);
  const anew: LazyPartReload | null = step === "tried" && reload ? reload : null;
  return (
    <div role="status" data-lazy-late={step} className={`flex h-full min-h-[120px] w-full flex-col items-center justify-center overflow-y-auto text-center ${view3d ? "gap-2 rounded-[10px] bg-(--soft) p-2" : "gap-4 p-6"}`}>
      <p className={`m-0 max-w-sm leading-snug font-semibold text-balance text-(--ink) ${view3d ? "text-xs" : "text-[15px]"}`}>{t(anew ? "still" : view3d ? "slow3d" : "slow")}</p>
      {anew ? <p className="-mt-2 mb-0 max-w-sm text-sm leading-snug text-balance text-(--muted)">{t(anew.note)}</p> : null}
      <button
        type="button"
        disabled={step === "trying"}
        onClick={() => {
          if (anew) return anew.go ? anew.go() : window.location.reload();
          setStep("trying");
          part.retry();
        }}
        className={`shop-btn-dark flex-none rounded-xl bg-(--ink) font-extrabold text-white disabled:opacity-60 ${view3d ? "min-h-11 px-4 text-sm" : "min-h-12 px-6 text-[15px]"}`}
      >
        {t(step === "trying" ? "retrying" : anew ? "reload" : "retry")}
      </button>
    </div>
  );
}
