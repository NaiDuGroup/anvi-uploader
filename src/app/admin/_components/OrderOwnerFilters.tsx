"use client";

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { Building2, Check, ChevronDown, Search, UserRound, X } from "lucide-react";
import { useAnchoredPopover } from "@/components/ui/useAnchoredPopover";
import {
  createdByForUser,
  idLabelOrFallback,
  isMenuNavKey,
  lookedUpAuthorLabel,
  nextActiveIndex,
  staffWithoutSelf,
  tidyMenuRows,
} from "@/lib/filterMenuNav";
import { isUuid } from "@/lib/orderOwnerFilterParams";
import { clientPickerLabel } from "@/lib/studioClient";
import { useOrderAuthorLookup, useOrderAuthors } from "@/lib/swr/useOrderAuthors";
import { cn } from "@/lib/utils";
import type { useLanguageStore } from "@/stores/useLanguageStore";
import { useOrdersStore } from "@/stores/useOrdersStore";
import type { OrderStatus } from "@/lib/validations";

type T = ReturnType<typeof useLanguageStore.getState>["t"];

/** Same look as the status filter trigger (amber when a value is picked). */
export function triggerClass(active: boolean): string {
  return cn(
    "inline-flex w-[170px] items-center gap-1.5 rounded-lg border px-2.5 py-[7px] text-xs font-medium transition-colors cursor-pointer hover:bg-gray-50 max-sm:min-h-10 max-sm:w-full",
    active ? "border-amber-300 bg-amber-50 text-amber-800" : "border-gray-300 bg-white text-gray-600",
  );
}

/**
 * Search box gets focus on open only on desktop: on a phone / touch screen the
 * on-screen keyboard would cover the list.
 */
function shouldAutofocusSearch(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return true;
  return window.matchMedia("(min-width: 768px)").matches && !window.matchMedia("(pointer: coarse)").matches;
}

/** Rows of a filter menu: only `option` rows can be highlighted / picked. */
export type MenuRow =
  | { type: "option"; key: string; value: string; label: string; hint?: string; icon?: ReactNode }
  | { type: "header"; key: string; label: string }
  | { type: "separator"; key: string }
  | { type: "note"; key: string; label: string };

/**
 * Trigger + portal popover with a search box and a keyboard-navigable listbox
 * (↑/↓/Home/End move, Enter picks, Esc closes and returns focus, Tab closes).
 *
 * `multiple`: a checkmark list — picking toggles a value and keeps the menu
 * open (`selectedValues` are the checked ones; `value` is ignored).
 * `searchable = false`: no search box (short fixed lists); the listbox itself
 * takes the keyboard focus.
 */
export function FilterMenu({
  testId,
  icon,
  triggerLabel,
  ariaLabel,
  active,
  value,
  rows,
  query,
  onQueryChange,
  searchPlaceholder,
  onPick,
  onOpenChange,
  multiple = false,
  selectedValues,
  searchable = true,
  widthClass,
}: {
  testId: string;
  icon: ReactNode;
  triggerLabel: string;
  ariaLabel: string;
  active: boolean;
  value: string;
  rows: MenuRow[];
  query: string;
  onQueryChange: (q: string) => void;
  searchPlaceholder: string;
  onPick: (value: string, label: string) => void;
  onOpenChange?: (open: boolean) => void;
  multiple?: boolean;
  selectedValues?: readonly string[];
  searchable?: boolean;
  /** Trigger width override (default: the 170px of the stage-1 menus). */
  widthClass?: string;
}) {
  const [open, setOpenState] = useState(false);
  const isSelected = (v: string) => (multiple ? (selectedValues ?? []).includes(v) : v === value);

  /** Highlighted option by key, so it stays put when rows load / change around it. */
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const baseId = useId();
  const listId = `${baseId}-list`;
  const searchRef = useRef<HTMLInputElement | null>(null);
  /** Set when a menu opens on desktop: the search box focuses itself as soon as it mounts. */
  const focusOnMountRef = useRef(false);
  const searchInputRef = useCallback((el: HTMLInputElement | null) => {
    searchRef.current = el;
    if (el && focusOnMountRef.current) {
      focusOnMountRef.current = false;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, []);

  // Separators / group headers only around rows the search left visible.
  const visibleRows = useMemo(() => tidyMenuRows(rows), [rows]);
  const options = useMemo(
    () => visibleRows.filter((r): r is Extract<MenuRow, { type: "option" }> => r.type === "option"),
    [visibleRows],
  );
  const optionIndexByKey = useMemo(() => new Map(options.map((o, i) => [o.key, i])), [options]);
  const keyIdx = activeKey === null ? -1 : options.findIndex((o) => o.key === activeKey);
  // Highlight gone (e.g. filtered out by the search): fall back to the first option.
  const activeIdx = keyIdx >= 0 ? keyIdx : options.length > 0 ? 0 : -1;
  const setActiveIdx = (idx: number) => setActiveKey(options[idx]?.key ?? null);

  const setOpen = useCallback(
    (next: boolean) => {
      setOpenState(next);
      onOpenChange?.(next);
      if (!next) onQueryChange("");
    },
    [onOpenChange, onQueryChange],
  );
  const close = useCallback(() => setOpen(false), [setOpen]);

  const { containerRef, triggerRef, popoverRef, popoverStyle, mounted } = useAnchoredPopover({
    open,
    onClose: close,
    minWidthPx: 260,
    maxHeightPx: 380,
    contentKey: `${rows.length}:${query}`,
    steady: true,
  });

  const openMenu = () => {
    const selected = options.findIndex((o) => isSelected(o.value));
    setActiveKey(options[selected >= 0 ? selected : 0]?.key ?? null);
    focusOnMountRef.current = searchable && shouldAutofocusSearch();
    setOpen(true);
  };

  // Keep the highlighted row visible.
  useEffect(() => {
    if (!open || activeIdx < 0) return;
    document.getElementById(`${baseId}-opt-${activeIdx}`)?.scrollIntoView({ block: "nearest" });
  }, [open, activeIdx, baseId]);

  const pick = (opt: Extract<MenuRow, { type: "option" }>) => {
    onPick(opt.value, opt.label);
    if (multiple) {
      setActiveKey(opt.key);
      return;
    }
    close();
    triggerRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    const inSearch = e.currentTarget === searchRef.current;
    // Space picks / toggles the highlighted row when the focus is not in a search box.
    if (e.key === " " && !inSearch && (multiple || !searchable)) {
      const opt = options[activeIdx];
      if (opt) {
        e.preventDefault();
        pick(opt);
      }
      return;
    }
    // Typed while the trigger still had focus (menu just opened, page busy): goes into the search.
    if (searchable && !inSearch && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      onQueryChange(query + e.key);
      setActiveKey(null);
      if (searchRef.current) searchRef.current.focus();
      else focusOnMountRef.current = true;
      return;
    }
    if (isMenuNavKey(e.key)) {
      // Home / End keep moving the caret while something is typed in the search box.
      if ((e.key === "Home" || e.key === "End") && inSearch && query) return;
      e.preventDefault();
      setActiveIdx(nextActiveIndex(options.length, activeIdx, e.key as Parameters<typeof nextActiveIndex>[2]));
      return;
    }
    if (e.key === "Enter") {
      const opt = options[activeIdx];
      if (!opt) return;
      e.preventDefault();
      pick(opt);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
      triggerRef.current?.focus();
      return;
    }
    if (e.key === "Tab") {
      // Close and let the browser move on from the trigger (the popover lives at the end of <body>).
      close();
      triggerRef.current?.focus();
    }
  };

  const activeId = open && activeIdx >= 0 && options[activeIdx] ? `${baseId}-opt-${activeIdx}` : undefined;

  return (
    <div ref={containerRef} className="relative max-sm:min-w-0">
      <button
        ref={triggerRef}
        type="button"
        data-testid={testId}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKeyDown}
        className={cn(triggerClass(active), widthClass)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        // No search box: the trigger keeps the focus (select-only combobox) and names the highlighted row.
        role={searchable ? undefined : "combobox"}
        aria-activedescendant={searchable ? undefined : activeId}
        aria-label={`${ariaLabel}: ${triggerLabel}`}
        title={`${ariaLabel}: ${triggerLabel}`}
      >
        {icon}
        <span className="flex-1 truncate text-left">{triggerLabel}</span>
        <ChevronDown className={cn("h-3 w-3 shrink-0 opacity-50 transition-transform", open && "rotate-180")} />
      </button>
      {mounted && open && popoverStyle
        ? createPortal(
            <div
              ref={popoverRef}
              className="fixed z-[130] flex flex-col overflow-hidden rounded-lg border border-gray-200 bg-white text-gray-950 shadow-lg"
              style={popoverStyle}
            >
              {searchable ? (
              <div className="shrink-0 border-b border-gray-100 p-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
                    aria-hidden
                  />
                  <input
                    ref={searchInputRef}
                    type="text"
                    role="combobox"
                    aria-expanded
                    aria-controls={listId}
                    aria-autocomplete="list"
                    aria-activedescendant={activeId}
                    aria-label={searchPlaceholder}
                    value={query}
                    onChange={(e) => {
                      onQueryChange(e.target.value);
                      setActiveKey(null);
                    }}
                    onKeyDown={onKeyDown}
                    placeholder={searchPlaceholder}
                    className="w-full rounded-md border border-gray-200 bg-white py-1.5 pl-8 pr-2 text-sm text-gray-950 outline-none transition-colors focus:border-gray-300"
                  />
                </div>
              </div>
              ) : null}
              <ul
                id={listId}
                role="listbox"
                aria-label={ariaLabel}
                aria-multiselectable={multiple || undefined}
                data-popover-scroll=""
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1"
              >
                {visibleRows.map((r) => {
                  if (r.type === "header") {
                    return (
                      <li
                        key={r.key}
                        role="presentation"
                        className="mt-1 border-t border-gray-100 px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-gray-400"
                      >
                        {r.label}
                      </li>
                    );
                  }
                  if (r.type === "separator") {
                    return <li key={r.key} role="presentation" className="my-1 border-t border-gray-100" />;
                  }
                  if (r.type === "note") {
                    return (
                      <li key={r.key} role="presentation" className="px-3 py-2 text-[11px] text-gray-400">
                        {r.label}
                      </li>
                    );
                  }
                  const idx = optionIndexByKey.get(r.key) ?? -1;
                  const selected = isSelected(r.value);
                  const highlighted = idx === activeIdx;
                  return (
                    <li
                      key={r.key}
                      id={`${baseId}-opt-${idx}`}
                      role="option"
                      aria-selected={selected}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => pick(r)}
                      className={cn(
                        "flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-xs transition-colors max-sm:min-h-10",
                        selected ? "text-amber-900" : "text-gray-700",
                        highlighted
                          ? cn("outline outline-1 -outline-offset-1", selected ? "bg-amber-100 outline-amber-300" : "bg-gray-100 outline-gray-300")
                          : selected
                            ? "bg-amber-50"
                            : "",
                      )}
                    >
                      {r.icon ?? null}
                      <span className="min-w-0 flex-1 truncate">{r.label}</span>
                      {r.hint ? (
                        <span className="shrink-0 text-[10px] uppercase tracking-wide text-gray-400">{r.hint}</span>
                      ) : null}
                      {selected ? <Check className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden /> : null}
                    </li>
                  );
                })}
              </ul>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

/**
 * Label of a «Кто создал» value. A staff id: its name, «Сотрудник не найден»
 * once the list is loaded (or failed) without it, `null` while loading.
 */
export function createdByLabel(
  value: string,
  t: T,
  authors: ReadonlyArray<{ id: string; name: string }>,
  lookup: "loading" | "done" | "failed" = "done",
): string | null {
  switch (value) {
    case "":
      return t.admin.filterCreatedByAll;
    case "mine":
      return t.admin.filterMine;
    case "dealers":
      return t.admin.filterCreatedByDealers;
    case "shop":
      return t.admin.filterCreatedByShop;
    case "guests":
      return t.admin.filterCreatedByGuests;
    default:
      return idLabelOrFallback(
        authors.find((a) => a.id === value)?.name,
        lookup,
        t.admin.filterCreatedByNotFound,
      );
  }
}

/**
 * Label of the active «Кто создал» value. A staff id comes from the staff
 * list; an id not in it (a cabinet / dealer user from a link) is looked up by
 * id once; «Сотрудник не найден» only when that finds nobody or fails.
 * `menuOpen` also loads the staff list for the menu.
 */
function useCreatedByLabel(shown: string, menuOpen: boolean, t: T) {
  const isId = isUuid(shown);
  const { authors, isLoading, error } = useOrderAuthors(menuOpen || isId);
  const inList = isId && authors.some((a) => a.id === shown);
  const needLookup = isId && !inList && (!isLoading || Boolean(error));
  const lookup = useOrderAuthorLookup(needLookup ? shown : null);
  let label: string | null;
  if (!isId || inList) label = createdByLabel(shown, t, authors);
  else if (isLoading && !error) label = null;
  else if (lookup.user) {
    label = lookedUpAuthorLabel(lookup.user, {
      dealer: t.admin.filterCreatedByDealerUser,
      cabinet: t.admin.filterCreatedByCabinetUser,
    });
  } else label = idLabelOrFallback(null, lookup.error ? "failed" : lookup.isLoading ? "loading" : "done", t.admin.filterCreatedByNotFound);
  return { authors, isLoading, label };
}

/** «Кто создал»: Все · Мои · Сотрудники (by name, without me) · Дилеры (кабинет) · Сайт · Гости. */
export const CreatedByFilter = memo(function CreatedByFilter({
  value,
  onChange,
  currentUserId,
  t,
}: {
  value: string;
  onChange: (next: string) => void;
  /** Signed-in user: left out of «Сотрудники» (that's «Мои»). */
  currentUserId: string;
  t: T;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const shown = createdByForUser(value, currentUserId);
  // Staff list: only once the menu opens, or to name the picked staff user.
  const { authors, isLoading, label: shownLabel } = useCreatedByLabel(shown, open, t);

  const rows = useMemo<MenuRow[]>(() => {
    const q = query.trim().toLowerCase();
    const match = (label: string) => !q || label.toLowerCase().includes(q);
    const opt = (v: string, label: string): MenuRow => ({ type: "option", key: v || "all", value: v, label });
    const top = [opt("", t.admin.filterCreatedByAll), opt("mine", t.admin.filterMine)].filter(
      (o) => o.type === "option" && match(o.label),
    );
    const staff = staffWithoutSelf(authors, currentUserId).filter((a) => match(a.name));
    const bottom = [
      opt("dealers", t.admin.filterCreatedByDealers),
      opt("shop", t.admin.filterCreatedByShop),
      opt("guests", t.admin.filterCreatedByGuests),
    ].filter((o) => o.type === "option" && match(o.label));
    const out: MenuRow[] = [...top];
    if (staff.length > 0 || (isLoading && !q)) {
      out.push({ type: "header", key: "h-staff", label: t.admin.filterCreatedByStaff });
    }
    if (isLoading && authors.length === 0 && !q) out.push({ type: "note", key: "n-loading", label: "…" });
    for (const a of staff) out.push({ type: "option", key: a.id, value: a.id, label: a.name });
    if (bottom.length > 0) out.push({ type: "separator", key: "s-bottom" }, ...bottom);
    if (q && !out.some((r) => r.type === "option")) return [{ type: "note", key: "empty", label: t.admin.clientPickerEmpty }];
    return out;
  }, [query, t, authors, currentUserId, isLoading]);

  const label = shownLabel ?? "…";

  return (
    <FilterMenu
      testId="admin-filter-created-by"
      icon={<UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden />}
      triggerLabel={label}
      ariaLabel={t.admin.filterCreatedBy}
      active={value !== ""}
      value={shown}
      rows={rows}
      query={query}
      onQueryChange={setQuery}
      searchPlaceholder={t.admin.filterCreatedBySearch}
      onPick={(v) => onChange(v)}
      onOpenChange={setOpen}
    />
  );
});

interface ClientSearchRow {
  id: string;
  kind: string;
  phone: string | null;
  personName: string | null;
  companyName: string | null;
  isDealer: boolean;
}

/** «Клиент / дилер»: Все · Все дилеры · any client found by name / phone / company. */
export const ClientFilter = memo(function ClientFilter({
  value,
  label,
  labelMissing,
  onChange,
  onLabelMissing,
  t,
}: {
  value: string;
  /** Saved label of a specific client ("" → looked up once). */
  label: string;
  /** The lookup failed (deleted client / no access). */
  labelMissing: boolean;
  onChange: (next: string, label?: string) => void;
  onLabelMissing: (client: string) => void;
  t: T;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ query: string; rows: ClientSearchRow[] } | null>(null);

  // Typeahead against the existing clients search (debounced, latest wins).
  const trimmed = query.trim();
  useEffect(() => {
    if (!open || trimmed.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ search: trimmed, limit: "20" });
        const res = await fetch(`/api/admin/clients?${params}`, { signal: controller.signal });
        if (!res.ok) {
          // Show «nothing found» instead of «Загрузка…» forever (403 / 500).
          setResults({ query: trimmed, rows: [] });
          return;
        }
        const data = (await res.json()) as { clients: ClientSearchRow[] };
        setResults({ query: trimmed, rows: data.clients ?? [] });
      } catch {
        // aborted / network: keep the previous rows
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, trimmed]);

  // A client picked via URL (or before labels were saved): fetch its name once.
  const isClientId = isUuid(value);
  useEffect(() => {
    if (!isClientId || label || labelMissing) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`/api/admin/clients/${value}`, { signal: controller.signal });
        if (!res.ok) {
          onLabelMissing(value);
          return;
        }
        const c = (await res.json()) as ClientSearchRow;
        onChange(value, clientPickerLabel(c));
      } catch (err) {
        if (!(err instanceof Error && err.name === "AbortError")) onLabelMissing(value);
      }
    })();
    return () => controller.abort();
  }, [isClientId, label, labelMissing, value, onChange, onLabelMissing]);

  const specificLabel = idLabelOrFallback(label, labelMissing ? "failed" : "loading", t.admin.filterClientNotFound);
  const triggerLabel =
    value === "" ? t.admin.filterClientAll : value === "dealers" ? t.admin.filterClientDealers : specificLabel ?? "…";
  const found = results && results.query === trimmed ? results.rows : null;

  const rows = useMemo<MenuRow[]>(() => {
    if (trimmed.length < 2) {
      const out: MenuRow[] = [
        { type: "option", key: "all", value: "", label: t.admin.filterClientAll },
        { type: "option", key: "dealers", value: "dealers", label: t.admin.filterClientDealers },
      ];
      if (isClientId && specificLabel) out.push({ type: "option", key: value, value, label: specificLabel });
      out.push({ type: "note", key: "hint", label: t.admin.filterClientTypeHint });
      return out;
    }
    if (found === null) return [{ type: "note", key: "loading", label: t.admin.clientPickerLoading }];
    if (found.length === 0) return [{ type: "note", key: "empty", label: t.admin.clientPickerEmpty }];
    return found.map((c) => ({
      type: "option" as const,
      key: c.id,
      value: c.id,
      label: clientPickerLabel(c),
      hint: c.isDealer ? t.admin.filterClientDealerBadge : undefined,
    }));
  }, [trimmed, found, t, isClientId, specificLabel, value]);

  return (
    <FilterMenu
      testId="admin-filter-client"
      icon={<Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden />}
      triggerLabel={triggerLabel}
      ariaLabel={t.admin.filterClient}
      active={value !== ""}
      value={value}
      rows={rows}
      query={query}
      onQueryChange={(q) => {
        setQuery(q);
        if (!q) setResults(null);
      }}
      searchPlaceholder={t.admin.filterClientSearch}
      onPick={(v, l) => {
        if (v !== value) onChange(v, isUuid(v) ? l : undefined);
      }}
      onOpenChange={setOpen}
    />
  );
});

function formatDay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

export interface FilterChip {
  key: string;
  label: string;
  onRemove: () => void;
}

/** One chip per active filter (✕ removes it) + «Сбросить всё». Hidden when nothing is filtered. */
export const ActiveFilterChips = memo(function ActiveFilterChips({
  t,
  currentUserId,
  extraChips,
}: {
  t: T;
  currentUserId: string;
  /** «Ещё фильтры» chips (built in `OrderMoreFilters.tsx`), shown after these. */
  extraChips?: readonly FilterChip[];
}) {
  const statuses = useOrdersStore((s) => s.statuses);
  const dateFrom = useOrdersStore((s) => s.dateFrom);
  const dateTo = useOrdersStore((s) => s.dateTo);
  const createdBy = useOrdersStore((s) => s.createdBy);
  const client = useOrdersStore((s) => s.client);
  const clientLabel = useOrdersStore((s) => s.clientLabel);
  const clientLabelMissing = useOrdersStore((s) => s.clientLabelMissing);
  const hideDelivered = useOrdersStore((s) => s.hideDelivered);
  const needsProcurementOnly = useOrdersStore((s) => s.needsProcurementOnly);
  const needsLayoutOnly = useOrdersStore((s) => s.needsLayoutOnly);
  const noPriceOnly = useOrdersStore((s) => s.noPriceOnly);
  const setStatusFilter = useOrdersStore((s) => s.setStatusFilter);
  const setDateFilter = useOrdersStore((s) => s.setDateFilter);
  const setCreatedByFilter = useOrdersStore((s) => s.setCreatedByFilter);
  const setClientFilter = useOrdersStore((s) => s.setClientFilter);
  const setFilter = useOrdersStore((s) => s.setFilter);
  const resetFilters = useOrdersStore((s) => s.resetFilters);
  const shownCreatedBy = createdByForUser(createdBy, currentUserId);
  const { label: createdByName } = useCreatedByLabel(shownCreatedBy, false, t);

  const chips = useMemo(() => {
    const out: FilterChip[] = [];
    for (const s of statuses) {
      out.push({
        key: `status:${s}`,
        label: `${t.admin.filterByStatus}: ${t.statuses[s as OrderStatus] ?? s}`,
        onRemove: () => setStatusFilter(statuses.filter((x) => x !== s)),
      });
    }
    if (dateFrom || dateTo) {
      const range =
        dateFrom && dateTo
          ? `${formatDay(dateFrom)} – ${formatDay(dateTo)}`
          : dateFrom
            ? `${t.admin.filterDateFrom} ${formatDay(dateFrom)}`
            : `${t.admin.filterDateTo} ${formatDay(dateTo)}`;
      out.push({ key: "date", label: `${t.admin.filterByDate}: ${range}`, onRemove: () => setDateFilter("", "") });
    }
    if (createdBy) {
      out.push({
        key: "createdBy",
        label: `${t.admin.filterCreatedBy}: ${createdByName ?? "…"}`,
        onRemove: () => setCreatedByFilter(""),
      });
    }
    if (client) {
      const name =
        client === "dealers"
          ? t.admin.filterClientDealers
          : (idLabelOrFallback(clientLabel, clientLabelMissing ? "failed" : "loading", t.admin.filterClientNotFound) ??
            "…");
      out.push({ key: "client", label: `${t.admin.filterClient}: ${name}`, onRemove: () => setClientFilter("") });
    }
    if (hideDelivered) {
      out.push({ key: "hideDelivered", label: t.admin.filterInProgress, onRemove: () => setFilter("hideDelivered", false) });
    }
    if (needsProcurementOnly) {
      out.push({
        key: "procurement",
        label: t.admin.filterProcurementOnly,
        onRemove: () => setFilter("needsProcurementOnly", false),
      });
    }
    if (needsLayoutOnly) {
      out.push({ key: "needsLayout", label: t.layoutIssue.adminFilter, onRemove: () => setFilter("needsLayoutOnly", false) });
    }
    if (noPriceOnly) {
      out.push({ key: "noPrice", label: t.pricePending.noPriceFilter, onRemove: () => setFilter("noPriceOnly", false) });
    }
    if (extraChips) out.push(...extraChips);
    return out;
  }, [
    extraChips,
    statuses, dateFrom, dateTo, createdBy, createdByName, client, clientLabel, clientLabelMissing, hideDelivered,
    needsProcurementOnly, needsLayoutOnly, noPriceOnly, t, setStatusFilter, setDateFilter, setCreatedByFilter,
    setClientFilter, setFilter,
  ]);

  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label={t.admin.filterActiveLabel} data-testid="admin-filter-chips">
      {chips.map((c) => (
        <span
          key={c.key}
          className="inline-flex max-w-full items-center gap-1 rounded-full border border-amber-300 bg-amber-50 py-0.5 pl-2.5 pr-1 text-xs font-medium text-amber-800"
        >
          <span className="truncate">{c.label}</span>
          <button
            type="button"
            onClick={c.onRemove}
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-amber-700 hover:bg-amber-100 hover:text-amber-950 max-sm:h-7 max-sm:w-7"
            aria-label={`${t.admin.filterChipRemove}: ${c.label}`}
            title={t.admin.filterChipRemove}
          >
            <X className="h-3 w-3" aria-hidden />
          </button>
        </span>
      ))}
      <button
        type="button"
        onClick={resetFilters}
        data-testid="admin-filter-reset-all"
        className="px-1.5 py-0.5 text-xs font-medium text-gray-500 underline-offset-2 hover:text-gray-800 hover:underline max-sm:min-h-8"
      >
        {t.admin.filterResetAll}
      </button>
    </div>
  );
});
