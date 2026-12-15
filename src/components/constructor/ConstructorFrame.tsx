"use client";

import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type Ref } from "react";
import { ArrowLeft } from "lucide-react";
import type { ShopLang } from "@/lib/storefront/i18n";
import { constructorT } from "@/lib/studio/i18n.constructor";

/**
 * The frame of the constructor, the same on every step and for every product:
 * header, step bar, the step itself, and a footer with «Назад» and one main
 * button. The page owns the steps; `footerRef` is where a step that lives
 * elsewhere (ANVI Studio) puts its button. Needs the shop's styles (`shop.css`).
 */
export function ConstructorFrame({
  lang,
  title,
  tools,
  steps,
  current,
  onStep,
  onBack,
  backInFooter,
  noFooter = false,
  locked = false,
  footerRef,
  action,
  children,
}: {
  lang: ShopLang;
  title: ReactNode;
  /** Right side of the header: language, account, cart. */
  tools: ReactNode;
  steps: readonly { key: string; label: string }[];
  /** Index of the step on screen. */
  current: number;
  /** An earlier step tapped in the bar. */
  onStep: (key: string) => void;
  onBack: () => void;
  /** «Назад» in the footer too (every step but the first). */
  backInFooter: boolean;
  /** The advanced editor: its own tools are at the bottom. */
  noFooter?: boolean;
  /** Uploading or sending: the step stays. */
  locked?: boolean;
  footerRef?: Ref<HTMLDivElement>;
  action?: ReactNode;
  children: ReactNode;
}) {
  const t = constructorT(lang);
  return (
    <div className="shop-root fixed inset-0 z-[60] flex flex-col bg-white" data-constructor>
      <header className="flex-none border-b border-(--line) px-4 pt-2 pb-2.5 md:px-6">
        <div className="mx-auto flex max-w-[1180px] flex-col gap-2">
          <div className="flex min-h-11 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1">
              <button type="button" onClick={onBack} disabled={locked} aria-label={t("back")} className="-ml-2.5 flex h-11 w-11 flex-none items-center justify-center rounded-[10px] disabled:opacity-40">
                <ArrowLeft className="h-5 w-5" aria-hidden />
              </button>
              <span className={`min-w-0 text-[17px] font-extrabold ${typeof title === "string" ? "truncate" : ""}`}>{title}</span>
            </div>
            <div className="flex min-w-0 flex-none items-center gap-2">{tools}</div>
          </div>
          <StepBar lang={lang} steps={steps} current={current} onStep={onStep} locked={locked} />
        </div>
      </header>
      <main className="relative min-h-0 flex-1">{children}</main>
      <footer hidden={noFooter} className="flex-none border-t border-(--line) bg-white px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] md:px-6">
        <div className="mx-auto flex max-w-[1180px] items-end gap-2.5 md:justify-end">
          {backInFooter ? (
            <button type="button" onClick={onBack} disabled={locked} data-constructor-back className="min-h-[50px] flex-none rounded-xl border-[1.5px] border-(--line2) px-5 font-bold disabled:opacity-40">
              {t("back")}
            </button>
          ) : null}
          <div ref={footerRef} className="min-w-0 flex-1 md:max-w-[440px]">
            {action}
          </div>
        </div>
      </footer>
    </div>
  );
}

/** The main button of a step; `note` stands above it. */
export function ConstructorAction({ note, children, ...button }: { note?: ReactNode } & ComponentProps<"button">) {
  return (
    <div className="flex flex-col gap-2">
      {note ? <div className="text-center text-xs font-semibold text-(--muted)">{note}</div> : null}
      <button type="button" data-constructor-next {...button} className="shop-btn-dark min-h-[50px] w-full rounded-xl bg-(--ink) px-4 text-[16px] font-extrabold text-white disabled:opacity-40">
        {children}
      </button>
    </div>
  );
}

/** A step of the page itself: scrolls inside the frame. */
export function ConstructorStep({ title, lead, wide = false, children }: { title: string; lead?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className="absolute inset-0 overflow-y-auto">
      <div className={`mx-auto flex w-full flex-col gap-4 px-4 py-5 md:px-6 ${wide ? "max-w-[1180px]" : "max-w-[640px]"}`}>
        <ConstructorTitle title={title} lead={lead} />
        {children}
      </div>
    </div>
  );
}

export function ConstructorTitle({ title, lead }: { title: string; lead?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h1 className="m-0 text-2xl leading-tight font-extrabold md:text-3xl">{title}</h1>
      {lead ? <p className="m-0 text-sm text-(--muted)">{lead}</p> : null}
    </div>
  );
}

/** What was chosen on an earlier step, with the way back to it. */
export function ConstructorChoice({ lang, hex, text, onChange }: { lang: ShopLang; hex?: string | null; text: string; onChange: () => void }) {
  return (
    <p className="m-0 flex min-h-11 flex-wrap items-center gap-x-2 text-sm font-bold" data-constructor-choice>
      {hex ? <span className="h-[18px] w-[18px] flex-none rounded-full border border-black/15" style={{ background: hex }} aria-hidden /> : null}
      <span>{text}</span>
      <button type="button" onClick={onChange} className="min-h-11 px-1 font-bold text-(--gold-ink) underline">
        {constructorT(lang)("change")}
      </button>
    </p>
  );
}

/**
 * The steps: bars of one width with air between them, the names under them.
 * Where a name has no room under its bar (a narrow phone, a long word in
 * Romanian) the names give way to one line for the step on screen: «Шаг 2 из
 * 4: Оформление» — a name is never cut nor run into the next one.
 */
function StepBar({ lang, steps, current, onStep, locked }: { lang: ShopLang; steps: readonly { key: string; label: string }[]; current: number; onStep: (key: string) => void; locked: boolean }) {
  const t = constructorT(lang);
  const ghost = useRef<HTMLOListElement>(null);
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const el = ghost.current;
    if (!el) return;
    // The names as they would stand, each in its own cell (the bold one is the widest case).
    const check = () => setCompact([...el.querySelectorAll("span")].some((s) => s.scrollWidth > s.clientWidth + 0.5));
    check();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [steps]);
  const cell = "min-w-0 flex-1 basis-0";
  const label = "block w-full overflow-hidden text-[11px] leading-tight whitespace-nowrap sm:text-[13px]";
  return (
    <nav aria-label={t("steps")} className="relative">
      <ol className="m-0 flex list-none gap-2.5 p-0 md:gap-3" data-constructor-steps data-compact={compact || undefined}>
        {steps.map((s, i) => (
          <li key={s.key} className={cell} aria-current={i === current ? "step" : undefined}>
            <button type="button" disabled={i >= current || locked} onClick={() => onStep(s.key)} data-constructor-step={s.key} aria-label={s.label} className={`flex w-full flex-col gap-1.5 pt-1 text-left ${compact ? "min-h-6" : ""}`}>
              <span className={`h-[5px] w-full rounded-full ${i <= current ? "bg-(--gold)" : "bg-(--line)"}`} />
              <span className={`${label} ${compact ? "sr-only" : ""} ${i === current ? "font-extrabold text-(--ink)" : "font-semibold text-(--muted2)"}`}>{s.label}</span>
            </button>
          </li>
        ))}
      </ol>
      {compact ? (
        <p className="m-0 mt-1 truncate text-[12px] leading-tight font-semibold text-(--muted2)" aria-hidden="true" data-constructor-step-line>
          {t("stepOf", { n: current + 1, total: steps.length, name: "" })}
          <b className="text-(--ink)">{steps[current]?.label}</b>
        </p>
      ) : null}
      <span className="sr-only" aria-live="polite">
        {t("stepOf", { n: current + 1, total: steps.length, name: steps[current]?.label ?? "" })}
      </span>
      <ol ref={ghost} aria-hidden="true" className="pointer-events-none invisible absolute inset-x-0 top-0 m-0 flex list-none gap-2.5 p-0 md:gap-3">
        {steps.map((s) => (
          <li key={s.key} className={cell}>
            <span className={`${label} font-extrabold`}>{s.label}</span>
          </li>
        ))}
      </ol>
    </nav>
  );
}
