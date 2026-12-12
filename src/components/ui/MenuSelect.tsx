"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSelectMenu } from "./useSelectMenu";

/**
 * Single-value select rendered as a custom popup so it can be styled
 * consistently with the rest of the app (the native `<select>` popup is
 * rendered by the OS and can't be themed).
 *
 * Visual contract aligns with admin filters (e.g. orders status): thin gray
 * border (`border-gray-200` / hover `gray-300`), rounded-lg trigger, list
 * `border-gray-200` + `shadow-lg` — no gold ring/stack when open.
 *
 * The list renders in a `fixed` portal so wrappers with `overflow-x-auto`
 * (e.g. data tables) do not clip the menu or change row heights. Keyboard,
 * typeahead and ARIA come from `useSelectMenu` (shared with the storefront's
 * `ShopSelect`).
 */
export interface MenuSelectOption<TValue extends string | number> {
  value: TValue;
  label: string;
  /** Decorative preview left of label (use `alt=""` on images). Shown on the trigger when selected. */
  leading?: ReactNode;
  /** Secondary line under `label`, e.g. SKU. */
  description?: string;
  disabled?: boolean;
  /** Tooltip of the row, e.g. an explanation of the choice. */
  title?: string;
}

export interface MenuSelectProps<TValue extends string | number> {
  value: TValue;
  options: ReadonlyArray<MenuSelectOption<TValue>>;
  onChange: (next: TValue) => void;
  disabled?: boolean;
  className?: string;
  id?: string;
  ariaLabel?: string;
  buttonClassName?: string;
  leadingIcon?: ReactNode;
  /** Extra classes on the list (scroll, padding tweaks). Geometry uses inline styles. */
  listClassName?: string;
  /**
   * Minimum dropdown width (px); useful for catalog scans. Effective width respects viewport.
   */
  popoverMinWidthPx?: number;
  /** Show a search box at the top of the list that filters by label/description. */
  searchable?: boolean;
  /** Placeholder for the search box (when `searchable`). */
  searchPlaceholder?: string;
  /** Shown on the trigger (muted) when `value` is not among `options`. */
  placeholder?: string;
  /** Tooltip of the trigger. */
  title?: string;
  /** Choosing the current value again does not call `onChange`, like a native select. */
  ignoreReselect?: boolean;
  /**
   * The trigger is as wide as its longest option (like a native select without a set width), so a
   * toolbar does not jump when the value changes. Pair with a `w-auto` `className`.
   */
  fitOptions?: boolean;
}

/** A longer list grows past its trigger up to this width, then its labels wrap. */
const GROW_TO_PX = 440;

export function MenuSelect<TValue extends string | number>({
  value,
  options,
  onChange,
  disabled = false,
  className,
  id,
  ariaLabel,
  buttonClassName,
  leadingIcon,
  listClassName,
  popoverMinWidthPx = 0,
  searchable = false,
  searchPlaceholder,
  placeholder,
  title,
  ignoreReselect = false,
  fitOptions = false,
}: MenuSelectProps<TValue>) {
  const {
    open,
    shown,
    selected,
    visibleOptions,
    activeIndex,
    containerRef,
    triggerRef,
    popoverRef,
    listRef,
    searchInputRef,
    triggerProps,
    searchInputProps,
    panelProps,
    listProps,
    getOptionProps,
  } = useSelectMenu<TValue, MenuSelectOption<TValue>>({
    value,
    options,
    onChange,
    disabled,
    id,
    searchable,
    ignoreReselect,
    minWidthPx: popoverMinWidthPx,
    growToPx: GROW_TO_PX,
  });

  const triggerLeading = selected?.leading ?? leadingIcon;
  const longestLabel: string | undefined = fitOptions
    ? options.reduce((longest, o) => (o.label.length > longest.length ? o.label : longest), "")
    : undefined;

  const dropdown = shown ? (
    <div
      ref={popoverRef}
      {...panelProps}
      className="pointer-events-auto fixed z-[130] flex flex-col overflow-hidden rounded-lg border border-gray-200 bg-white text-gray-950 shadow-lg"
    >
      {searchable ? (
        <div className="shrink-0 border-b border-gray-100 p-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="text"
              autoComplete="off"
              aria-label={searchPlaceholder || ariaLabel}
              placeholder={searchPlaceholder}
              {...searchInputProps}
              className="w-full rounded-md border border-gray-200 bg-white py-1.5 pl-8 pr-2 text-sm text-gray-950 outline-none transition-colors focus:border-gray-300"
            />
          </div>
        </div>
      ) : null}
      <ul
        ref={listRef}
        {...listProps}
        aria-label={ariaLabel}
        className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain py-1", listClassName)}
      >
        {visibleOptions.length === 0 ? (
          <li className="px-3 py-2 text-sm text-gray-400">—</li>
        ) : (
          visibleOptions.map((opt, index) => {
            const isSelected = opt.value === value;
            return (
              <li
                key={String(opt.value)}
                {...getOptionProps(opt, index)}
                title={opt.title}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-2 px-3 py-2 text-sm leading-snug transition-colors tabular-nums md:min-h-0",
                  isSelected ? "bg-gray-100 font-medium text-gray-900" : "text-gray-700",
                  index === activeIndex && (isSelected ? "bg-gray-200/70" : "bg-gray-50 text-gray-900"),
                  opt.disabled && "cursor-not-allowed opacity-45",
                )}
              >
                {opt.leading ? (
                  <span className="shrink-0" aria-hidden="true">
                    {opt.leading}
                  </span>
                ) : null}
                <span className="min-w-0 flex-1">
                  <span data-popover-label="" className="block overflow-hidden break-words">
                    {opt.label}
                  </span>
                  {opt.description ? (
                    <span className="mt-0.5 block truncate font-mono text-[11px] font-normal tracking-wide text-gray-600">
                      {opt.description}
                    </span>
                  ) : null}
                </span>
                {isSelected ? (
                  <Check className="h-3.5 w-3.5 shrink-0 text-gray-500" aria-hidden="true" />
                ) : null}
              </li>
            );
          })
        )}
      </ul>
    </div>
  ) : null;

  return (
    <>
      <div ref={containerRef} className={cn("relative block min-w-0 w-full", className)}>
        <button
          ref={triggerRef}
          {...triggerProps}
          aria-label={ariaLabel}
          title={title}
          className={cn(
            "flex min-h-9 w-full items-center rounded-lg border border-gray-200 bg-white px-3 py-0 text-[15px] leading-none tracking-tight text-gray-950 shadow-sm transition-colors tabular-nums",
            open
              ? "z-[40] border-gray-300"
              : "hover:border-gray-300 hover:bg-gray-50",
            "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-950",
            "disabled:cursor-not-allowed disabled:opacity-55",
            buttonClassName,
          )}
        >
          {triggerLeading ? (
            <span className="-ml-1 mr-2 flex shrink-0 items-center" aria-hidden="true">
              {triggerLeading}
            </span>
          ) : null}
          <span
            data-longest={longestLabel}
            className={cn(
              "min-w-0 flex-1 truncate text-left",
              longestLabel !== undefined &&
                "before:invisible before:block before:h-0 before:overflow-hidden before:content-[attr(data-longest)]",
              !selected && "text-gray-500",
            )}
          >
            {selected?.label ?? placeholder ?? ""}
          </span>
          <ChevronDown
            className={cn(
              "ml-2 h-4 w-4 shrink-0 text-gray-500 opacity-70 transition-transform",
              open && "rotate-180",
            )}
            aria-hidden="true"
          />
        </button>
      </div>
      {dropdown && createPortal(dropdown, document.body)}
    </>
  );
}
