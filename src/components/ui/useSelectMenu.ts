"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, HTMLAttributes, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from "react";
import { foldForSearch, moveActiveIndex, nextEnabledIndex, typeaheadIndex, type SelectMove } from "./selectMenuNav";
import { useAnchoredPopover } from "./useAnchoredPopover";

/** The option fields the select logic needs; each skin adds its own (icon, hint…). */
export interface SelectMenuOption<TValue extends string | number> {
  value: TValue;
  label: string;
  /** Secondary line; also searched by the search box. */
  description?: string;
  disabled?: boolean;
}

export interface SelectMenuConfig<TValue extends string | number, TOption extends SelectMenuOption<TValue>> {
  value: TValue;
  options: ReadonlyArray<TOption>;
  onChange: (next: TValue) => void;
  disabled?: boolean;
  id?: string;
  searchable?: boolean;
  /** Choosing the current value again does not call `onChange` (what a native select does). */
  ignoreReselect?: boolean;
  minWidthPx?: number;
  maxHeightPx?: number;
  growToPx?: number;
  gapPx?: number;
}

const TYPEAHEAD_RESET_MS = 600;

const MOVES: Readonly<Record<string, SelectMove>> = {
  ArrowDown: "next",
  ArrowUp: "prev",
  Home: "first",
  End: "last",
  PageDown: "pageDown",
  PageUp: "pageUp",
};

/** Cancels the click of the current tap; a scroll or the next press ends the wait. */
function swallowNextClick(): void {
  const off = (): void => {
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("pointercancel", off, true);
    window.removeEventListener("pointerdown", off, true);
  };
  const onClick = (e: MouseEvent): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
    off();
  };
  window.addEventListener("click", onClick, true);
  window.addEventListener("pointercancel", off, true);
  window.addEventListener("pointerdown", off, true);
}

/**
 * Behaviour of a native `<select>` without its OS popup, shared by the admin
 * `MenuSelect` and the storefront `ShopSelect`: a select-only combobox
 * (focus stays on the trigger, the list is followed by
 * `aria-activedescendant`), arrows / Home / End / Page keys, typeahead,
 * Enter / Space to choose, Esc closes only the list — never the dialog
 * around it — and Tab closes it and moves on.
 */
export function useSelectMenu<TValue extends string | number, TOption extends SelectMenuOption<TValue>>({
  value,
  options,
  onChange,
  disabled = false,
  id,
  searchable = false,
  ignoreReselect = false,
  minWidthPx,
  maxHeightPx,
  growToPx,
  gapPx,
}: SelectMenuConfig<TValue, TOption>) {
  const [openState, setOpen] = useState(false);
  // Disabled while open (a request started): the list goes away.
  const open: boolean = openState && !disabled;
  const [query, setQueryState] = useState("");
  const [active, setActive] = useState(-1);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const reactId = useId();
  const baseId = id ?? `menusel-${reactId}`;
  const listId = `${baseId}-list`;

  const visibleOptions = useMemo<ReadonlyArray<TOption>>(() => {
    const q = searchable ? foldForSearch(query).trim() : "";
    if (!q) return options;
    return options.filter((o) => foldForSearch(`${o.label} ${o.description ?? ""}`).includes(q));
  }, [options, query, searchable]);

  const selected: TOption | undefined = options.find((o) => o.value === value);
  const activeIndex: number = active < visibleOptions.length ? active : -1;

  const close = useCallback(() => {
    setOpen(false);
    setQueryState("");
    typed.current = { text: "", at: 0 };
  }, []);

  const { containerRef, triggerRef, popoverRef, popoverStyle, placement, mounted } = useAnchoredPopover({
    open,
    onClose: close,
    minWidthPx,
    maxHeightPx,
    growToPx,
    gapPx,
    contentKey: options.length,
  });

  const focusTrigger = useCallback(() => triggerRef.current?.focus({ preventScroll: true }), [triggerRef]);

  const openMenu = (at?: number): void => {
    if (disabled) return;
    const current = options.findIndex((o) => o.value === value);
    setActive(at ?? (current >= 0 ? current : nextEnabledIndex(options, 0, 1)));
    setOpen(true);
    // Safari does not focus a button on click; the keys are read from it.
    focusTrigger();
  };

  const choose = (option: TOption | undefined): void => {
    if (!option || option.disabled) return;
    close();
    focusTrigger();
    if (ignoreReselect && option.value === value) return;
    onChange(option.value);
  };

  const setQuery = (next: string): void => {
    setQueryState(next);
    setActive(0);
  };

  // Esc belongs to the open list. Window + capture runs before every dialog's own listener.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
      focusTrigger();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, close, focusTrigger]);

  // A tap beside the open list only closes it, as with a native select on phones: the click that
  // follows must not press what is under the finger. Another select still opens straight away.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent): void => {
      const target = e.target instanceof Element ? e.target : null;
      if (e.pointerType !== "touch" || !target) return;
      if (containerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      if (target.closest("[role=combobox]") || Array.from(triggerRef.current?.labels ?? []).some((l) => l.contains(target))) return;
      swallowNextClick();
    };
    // Window + capture: runs before the popover's own listener closes the list.
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [open, containerRef, popoverRef, triggerRef]);

  const shown: boolean = mounted && open && popoverStyle !== null;

  useEffect(() => {
    if (shown && searchable) searchInputRef.current?.focus({ preventScroll: true });
  }, [shown, searchable]);

  // Keep the highlighted option visible: scroll the list only, never the page behind it.
  // `maxHeight` may still change on opening (the side is picked after measuring), hence the dependency.
  const listHeight = popoverStyle?.maxHeight;
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!shown || !list || activeIndex < 0) return;
    const item = list.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    if (!item) return;
    const l = list.getBoundingClientRect();
    const r = item.getBoundingClientRect();
    const pad = 4;
    if (r.top < l.top + pad) list.scrollTop -= l.top + pad - r.top;
    else if (r.bottom > l.bottom - pad) list.scrollTop += r.bottom - l.bottom + pad;
  }, [shown, activeIndex, listHeight]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>): void => {
    const inSearch = e.target === searchInputRef.current;
    if (e.key === "Escape" || e.key === "Shift" || e.ctrlKey || e.metaKey) return;
    if (e.key === "Tab") {
      if (!open) return;
      // The search box lives at the end of <body>: leave from the trigger, so Tab reaches the next field.
      if (inSearch) focusTrigger();
      close();
      return;
    }
    // Keys pressed on a select are its own: page shortcuts («/», Delete, arrows in the editor) skip them.
    e.stopPropagation();

    if (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      if (open) close();
      else openMenu();
      return;
    }

    const move: SelectMove | undefined = inSearch && (e.key === "Home" || e.key === "End") ? undefined : MOVES[e.key];
    if (move) {
      e.preventDefault();
      if (open) setActive(moveActiveIndex(visibleOptions, activeIndex, move));
      else openMenu(move === "first" || move === "last" ? moveActiveIndex(options, -1, move) : undefined);
      return;
    }

    const now = Date.now();
    const typing = typed.current.text !== "" && now - typed.current.at < TYPEAHEAD_RESET_MS;
    if (e.key === "Enter" || (e.key === " " && !inSearch && !typing)) {
      e.preventDefault();
      if (!open) openMenu();
      else if (activeIndex >= 0) choose(visibleOptions[activeIndex]);
      return;
    }

    if (inSearch || e.altKey || e.key.length !== 1) return;
    e.preventDefault();
    const text = (typing ? typed.current.text : "") + e.key;
    typed.current = { text, at: now };
    const from = open ? activeIndex : options.findIndex((o) => o.value === value);
    const found = typeaheadIndex(open ? visibleOptions : options, from, text);
    if (found < 0) return;
    if (open) setActive(found);
    else openMenu(found);
  };

  const activeId: string | undefined = shown && activeIndex >= 0 ? `${baseId}-opt-${activeIndex}` : undefined;

  const triggerProps = {
    id,
    type: "button" as const,
    role: "combobox" as const,
    // Explicit: Safari's Tab stops at a native select but skips plain buttons.
    tabIndex: 0,
    disabled,
    "aria-haspopup": "listbox" as const,
    "aria-expanded": open,
    "aria-controls": shown ? listId : undefined,
    "aria-activedescendant": searchable ? undefined : activeId,
    onClick: () => (open ? close() : openMenu()),
    onKeyDown,
    // Firefox presses a focused button on the Space key-up, also when its key-down was handled.
    onKeyUp: (e: ReactKeyboardEvent<HTMLElement>) => {
      if (e.key === " ") e.preventDefault();
    },
  };

  const searchInputProps = {
    role: "combobox" as const,
    "aria-autocomplete": "list" as const,
    "aria-expanded": true,
    "aria-controls": listId,
    "aria-activedescendant": activeId,
    value: query,
    onChange: (e: { target: { value: string } }) => setQuery(e.target.value),
    onKeyDown,
  };

  const panelProps: HTMLAttributes<HTMLDivElement> & { style: CSSProperties } = {
    style: popoverStyle ?? {},
    // Focus stays on the trigger (or in the search box).
    onMouseDown: (e) => {
      if (e.target !== searchInputRef.current) e.preventDefault();
    },
    // React bubbles portal clicks to the parents: a row or a backdrop around the select must not react.
    onClick: (e) => e.stopPropagation(),
  };

  const listProps = { id: listId, role: "listbox" as const, "data-popover-scroll": "" };

  const getOptionProps = (option: TOption, index: number) => ({
    id: `${baseId}-opt-${index}`,
    role: "option" as const,
    "aria-selected": option.value === value,
    "aria-disabled": option.disabled || undefined,
    "data-index": index,
    "data-value": String(option.value),
    // Mouse only (a finger scrolling the list must not drag the highlight); `move`, so a list
    // scrolled by the keyboard under a resting cursor keeps the keyboard's option.
    onPointerMove: (e: ReactPointerEvent) => {
      if (e.pointerType === "mouse" && !option.disabled && index !== activeIndex) setActive(index);
    },
    onClick: () => choose(option),
  });

  return {
    open,
    shown,
    placement,
    selected,
    visibleOptions,
    activeIndex,
    containerRef,
    triggerRef,
    popoverRef,
    listRef: listRef as RefObject<HTMLUListElement | null>,
    searchInputRef: searchInputRef as RefObject<HTMLInputElement | null>,
    triggerProps,
    searchInputProps,
    panelProps,
    listProps,
    getOptionProps,
  };
}
