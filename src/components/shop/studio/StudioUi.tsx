"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { SHOP_LANGS, type ShopLang } from "@/lib/storefront/i18n";
import { SHOP_LANG_NAMES } from "@/lib/storefront/langSuggest";
import { useShopLang } from "../ShopLangProvider";
import { useShopLangSwitch } from "../ShopLangSwitch";
import { ShopSelect } from "../ShopSelect";

/** Small building blocks of the Studio panels (Manrope, navy / gold, 44–48 px targets). */

export const STUDIO_ICONS = {
  templates: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  text: "M5 6V4h14v2M12 4v16M9 20h6",
  images: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
  elements: "M12 3l3 6 6 1-4.5 4 1 6-5.5-3-5.5 3 1-6L3 10l6-1z",
  qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2",
  background: "M4 20 20 4M4 13l9-9M11 20l9-9M4 4h16v16H4z",
  mydata: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  product: "M8 3 3 6l2 5 2-1v11h10V10l2 1 2-5-5-3a4 4 0 0 1-8 0z",
  undo: "M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3",
  redo: "m15 14 5-5-5-5M20 9H9a5 5 0 0 0 0 10h3",
  duplicate: "M8 8h12v12H8zM16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3",
  lock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
  unlock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 7.5-2",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeOff: "M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.7M6.6 6.6C3.9 8.4 2 12 2 12s4 7 10 7a9.6 9.6 0 0 0 4.4-1",
  up: "m6 15 6-6 6 6",
  down: "m6 9 6 6 6-6",
  close: "M6 6l12 12M18 6 6 18",
  edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  crop: "M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2",
  back: "M15 18l-6-6 6-6",
  // Drawn, not typed: iOS fonts have no «✥» and «✦».
  move: "M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3",
  alignLeft: "M4 4v16M8 6h12v4H8zM8 14h7v4H8z",
  alignCenterX: "M12 3v3M12 10v4M12 18v3M4 6h16v4H4zM8 14h8v4H8z",
  alignRight: "M20 4v16M4 6h12v4H4zM9 14h7v4H9z",
  alignTop: "M4 4h16M6 8v12h4V8zM14 8v7h4V8z",
  alignCenterY: "M3 12h3M10 12h4M18 12h3M6 4v16h4V4zM14 8v8h4V8z",
  alignBottom: "M4 20h16M6 4v12h4V4zM14 9v7h4V9z",
  spaceX: "M4 4v16M20 4v16M9 8h6v8H9z",
  spaceY: "M4 4h16M4 20h16M8 9h8v6H8z",
  group: "M4 4h10v10H4zM10 10h10v10H10z",
  ungroup: "M3 3h7v7H3zM14 14h7v7h-7zM14 3h7M21 3v7M3 14v7M3 21h7",
  pickMore: "M20 10V4H4v16h6M17 13v8M13 17h8",
  adjust: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
} as const;

export function Icon({ d, size = 20, className = "", strokeWidth = 2 }: { d: string; size?: number; className?: string; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`flex-none ${className}`}>
      <path d={d} />
    </svg>
  );
}

export function PanelTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="m-0 text-base font-extrabold">{children}</h2>
      {action}
    </div>
  );
}

export function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="text-xs font-bold text-(--muted2)">{children}</span>;
}

export function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <FieldLabel>{label}</FieldLabel>
      {children}
    </label>
  );
}

export const inputCls =
  "h-11 w-full min-w-0 rounded-[10px] border-[1.5px] border-(--line2) bg-white px-3 text-[15px] font-semibold text-(--ink) outline-none focus:border-(--ink)";

export function StudioButton({
  children,
  onClick,
  variant = "outline",
  disabled,
  className = "",
  ariaLabel,
  pressed,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "dark" | "outline" | "soft" | "gold" | "danger";
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  pressed?: boolean;
  title?: string;
}) {
  const v =
    variant === "dark"
      ? "shop-btn-dark bg-(--ink) text-white border-transparent"
      : variant === "gold"
        ? "border-[#c9a227] bg-[#faf3dc] text-(--ink)"
        : variant === "soft"
          ? "border-transparent bg-(--soft) text-(--ink)"
          : variant === "danger"
            ? "border-(--line2) bg-white text-(--err)"
            : "border-(--line2) bg-white text-(--ink)";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-pressed={pressed}
      title={title ?? ariaLabel}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border-[1.5px] px-3 text-sm font-bold disabled:opacity-40 ${
        pressed ? "!border-(--ink) !bg-(--ink) !text-white" : ""
      } ${v} ${className}`}
    >
      {children}
    </button>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-11 w-full items-center justify-between gap-3 text-sm font-bold"
    >
      <span>{label}</span>
      <span className={`relative h-[22px] w-10 flex-none rounded-full ${checked ? "bg-(--ink)" : "bg-(--line2)"}`}>
        <span className={`absolute top-[3px] h-4 w-4 rounded-full bg-white transition-all ${checked ? "right-[3px]" : "left-[3px]"}`} />
      </span>
    </button>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  return (
    <label className="flex flex-col gap-1">
      {/* A narrow phone: the value goes under the name instead of over it. */}
      <span className="flex flex-wrap items-center justify-between gap-x-2 text-xs font-bold text-(--muted2)">
        <span>{label}</span>
        <span className="whitespace-nowrap text-(--ink)">{format ? format(value) : value}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-8 w-full accent-[#14213d]"
      />
    </label>
  );
}

export function Swatches({
  colors,
  value,
  onChange,
  otherLabel,
  allowNone,
  noneLabel,
}: {
  colors: readonly string[];
  value: string | null;
  onChange: (c: string | null) => void;
  otherLabel: string;
  allowNone?: boolean;
  noneLabel?: string;
}) {
  const v = value?.toLowerCase() ?? null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {allowNone ? (
        <button
          type="button"
          aria-label={noneLabel}
          title={noneLabel}
          aria-pressed={v == null}
          onClick={() => onChange(null)}
          className={`h-9 w-9 rounded-full border-[1.5px] border-(--line2) bg-[linear-gradient(135deg,#fff_45%,#c0392b_45%,#c0392b_55%,#fff_55%)] ${v == null ? "ring-2 ring-(--ink) ring-offset-2" : ""}`}
        />
      ) : null}
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={c}
          title={c}
          aria-pressed={v === c.toLowerCase()}
          onClick={() => onChange(c.toLowerCase())}
          className={`h-9 w-9 rounded-full border-[1.5px] border-(--line2) ${v === c.toLowerCase() ? "ring-2 ring-(--ink) ring-offset-2" : ""}`}
          style={{ background: c }}
        />
      ))}
      <label
        title={otherLabel}
        className="relative h-9 w-9 cursor-pointer overflow-hidden rounded-full bg-[conic-gradient(#c0392b,#c9a227,#1f8a4c,#2f6fed,#b0204f,#c0392b)]"
      >
        <span className="sr-only">{otherLabel}</span>
        <input
          type="color"
          value={v && /^#[0-9a-f]{6}$/.test(v) ? v : "#14213d"}
          onChange={(e) => onChange(e.target.value.toLowerCase())}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { value: T; label: ReactNode; aria?: string }[];
  value: T;
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex min-h-11 overflow-hidden rounded-[10px] border-[1.5px] border-(--line2)">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-label={o.aria}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`flex min-w-0 flex-1 items-center justify-center px-1.5 text-[13px] font-bold ${value === o.value ? "bg-(--ink) text-white" : "bg-white text-(--ink)"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Language of the Studio (the storefront header is hidden here): the same
 * `shop_lang` cookie as the storefront's RO / RU / EN switch, then a refresh —
 * the design and the editor state stay as they are.
 */
export function StudioLangSwitch({ className = "" }: { className?: string }) {
  const { t } = useShopLang();
  const { lang, pick, pending } = useShopLangSwitch();
  return (
    <div className={className} aria-busy={pending}>
      <ShopSelect<ShopLang>
        ariaLabel={t("langLabel")}
        title={t("langLabel")}
        value={lang}
        onChange={pick}
        className="h-10 gap-1! rounded-[10px] bg-(--soft) pr-1.5 pl-2.5 text-sm font-bold"
        options={SHOP_LANGS.map((l) => ({
          value: l,
          label: SHOP_LANG_NAMES[l],
          short: l.toUpperCase(),
          hint: l.toUpperCase(),
          lang: l,
        }))}
      />
    </div>
  );
}


/**
 * A one-line label that never runs past its box: drawn at `max` px, made
 * smaller (down to `min`) as far as the font in this browser needs — a phone
 * with another font, a longer word in another language. Below `min` it ends
 * with «…».
 */
export function FitLabel({ text, max, min, className = "" }: { text: string; max: number; min: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      let size: number = max;
      el.style.fontSize = `${size}px`;
      for (let i = 0; i < 12 && el.scrollWidth > el.clientWidth && size > min; i++) {
        size = Math.max(min, Math.floor(((size * el.clientWidth) / el.scrollWidth) * 10) / 10 - 0.1);
        el.style.fontSize = `${size}px`;
      }
    };
    fit();
    // A webfont arriving later changes the width of the same letters; the box changes with the screen.
    const fonts: FontFaceSet | undefined = document.fonts;
    void fonts?.ready.then(fit);
    fonts?.addEventListener("loadingdone", fit);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    ro?.observe(el);
    return () => {
      fonts?.removeEventListener("loadingdone", fit);
      ro?.disconnect();
    };
  }, [text, max, min]);
  return (
    <span ref={ref} className={`block w-full min-w-0 overflow-hidden text-center text-ellipsis whitespace-nowrap ${className}`} style={{ fontSize: max }}>
      {text}
    </span>
  );
}
