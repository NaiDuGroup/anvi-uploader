"use client";

import { createPortal } from "react-dom";
import { useSelectMenu } from "@/components/ui/useSelectMenu";
import { manrope } from "./shopFont";
import { CheckIcon, ChevronDownIcon } from "./ShopIcons";

export interface ShopSelectOption<TValue extends string | number> {
  value: TValue;
  label: string;
  disabled?: boolean;
  /** Shown on the closed control instead of `label` (e.g. «RO» for «Română»). */
  short?: string;
  /** Small grey note at the right edge of the row. */
  hint?: string;
  lang?: string;
}

export interface ShopSelectProps<TValue extends string | number> {
  value: TValue;
  options: ReadonlyArray<ShopSelectOption<TValue>>;
  onChange: (next: TValue) => void;
  /** Look of the closed control: the same classes as the inputs next to it (height, border, padding). */
  className: string;
  id?: string;
  disabled?: boolean;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  invalid?: boolean;
  title?: string;
  /** Text (muted) when `value` is not among `options`. */
  placeholder?: string;
}

/** A longer list grows past its control up to this width, then its labels wrap. */
const GROW_TO_PX = 360;

/**
 * Storefront select in the shop's own look (the OS popup of a native
 * `<select>` cannot be styled): a white rounded card like the language menu,
 * 44 px rows on phones, the gold check on the chosen one. The behaviour comes
 * from `useSelectMenu`, shared with the admin `MenuSelect`. The list sits on
 * `<body>` inside its own `shop-root contents`, so it keeps the shop tokens
 * and no dialog or scrolling panel cuts it.
 */
export function ShopSelect<TValue extends string | number>({
  value,
  options,
  onChange,
  className,
  id,
  disabled = false,
  ariaLabel,
  ariaDescribedBy,
  invalid = false,
  title,
  placeholder,
}: ShopSelectProps<TValue>) {
  const {
    open,
    shown,
    placement,
    selected,
    visibleOptions,
    activeIndex,
    containerRef,
    triggerRef,
    popoverRef,
    listRef,
    triggerProps,
    panelProps,
    listProps,
    getOptionProps,
  } = useSelectMenu<TValue, ShopSelectOption<TValue>>({
    value,
    options,
    onChange,
    disabled,
    id,
    ignoreReselect: true,
    growToPx: GROW_TO_PX,
  });
  // «Choose…» (the empty value) reads as a placeholder.
  const muted: boolean = !selected || selected.value === "";

  return (
    <div ref={containerRef} className="relative min-w-0">
      <button
        ref={triggerRef}
        {...triggerProps}
        role="combobox"
        aria-expanded={open}
        aria-controls={triggerProps["aria-controls"]}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={invalid || undefined}
        title={title}
        className={`flex items-center gap-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${className} ${
          open ? "border-(--ink)!" : "enabled:hover:border-(--muted2)"
        }`}
      >
        <span className={`min-w-0 flex-1 truncate ${muted ? "text-(--muted2)" : ""}`}>
          {selected ? (selected.short ?? selected.label) : placeholder}
        </span>
        <ChevronDownIcon
          size={18}
          className={`shrink-0 text-(--muted2) transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
        />
      </button>
      {shown
        ? createPortal(
            <div className={`shop-root ${manrope.variable} contents`}>
              <div
                ref={popoverRef}
                {...panelProps}
                data-placement={placement}
                className="shop-select-panel fixed z-[130] flex flex-col overflow-hidden rounded-xl border border-(--line) bg-white text-(--ink) shadow-[0_12px_32px_-8px_rgba(20,33,61,0.22),0_2px_6px_rgba(20,33,61,0.06)]"
              >
                <ul
                  ref={listRef}
                  {...listProps}
                  aria-label={ariaLabel}
                  className="m-0 min-h-0 flex-1 list-none overflow-y-auto overscroll-contain p-1.5"
                >
                  {visibleOptions.map((o, i) => {
                    const isSelected = o.value === value;
                    return (
                      <li
                        key={String(o.value)}
                        {...getOptionProps(o, i)}
                        lang={o.lang}
                        className={`flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[15px] leading-snug select-none md:min-h-10 ${
                          o.value === "" ? "font-medium text-(--muted2)" : isSelected ? "font-bold" : "font-medium"
                        } ${i === activeIndex ? "bg-(--soft)" : ""} ${
                          o.disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer active:bg-(--line)"
                        }`}
                      >
                        <span data-popover-label="" className="min-w-0 flex-1 overflow-hidden break-words">
                          {o.label}
                        </span>
                        {o.hint ? <span className="shrink-0 text-xs font-bold text-(--muted2)">{o.hint}</span> : null}
                        <span className="grid w-[18px] shrink-0 place-items-center text-(--gold-ink)">
                          {isSelected ? <CheckIcon size={18} /> : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
