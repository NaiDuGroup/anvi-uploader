"use client";

import { createPortal } from "react-dom";
import { Check, ChevronDown, Globe } from "lucide-react";
import { useSelectMenu } from "@/components/ui/useSelectMenu";
import { LOCALES, LOCALE_LABELS } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";

const OPTIONS: ReadonlyArray<{ value: Locale; label: string }> = LOCALES.map((loc: Locale) => ({
  value: loc,
  label: LOCALE_LABELS[loc],
}));

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useLanguageStore();
  // Visible text is only «RO» / «RU» / «EN»: give screen readers «Язык: Русский».
  const buttonLabel = `${t.common.language}: ${LOCALE_LABELS[locale]}`;
  const { open, shown, activeIndex, containerRef, triggerRef, popoverRef, listRef, triggerProps, panelProps, listProps, getOptionProps } =
    useSelectMenu<Locale, (typeof OPTIONS)[number]>({
      value: locale,
      options: OPTIONS,
      onChange: setLocale,
      minWidthPx: 144,
    });

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        {...triggerProps}
        className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm font-medium text-gray-700 shadow-sm transition-colors hover:bg-gray-50 active:bg-gray-100"
        aria-label={buttonLabel}
        title={buttonLabel}
      >
        <Globe className="w-4 h-4 text-gray-500" aria-hidden="true" />
        <span>{locale.toUpperCase()}</span>
        <ChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {shown
        ? createPortal(
            <div
              ref={popoverRef}
              {...panelProps}
              className="fixed z-[130] flex flex-col overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg"
            >
              <ul
                ref={listRef}
                {...listProps}
                aria-label={t.common.language}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1"
              >
                {OPTIONS.map((opt, index) => (
                  <li
                    key={opt.value}
                    {...getOptionProps(opt, index)}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-center justify-between px-3 py-2 text-sm transition-colors md:min-h-0",
                      opt.value === locale ? "bg-gray-100 font-medium text-gray-900" : "text-gray-700",
                      index === activeIndex && (opt.value === locale ? "bg-gray-200/70" : "bg-gray-50"),
                    )}
                  >
                    <span>{opt.label}</span>
                    {opt.value === locale && <Check className="w-3.5 h-3.5 text-gray-500" aria-hidden="true" />}
                  </li>
                ))}
              </ul>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
