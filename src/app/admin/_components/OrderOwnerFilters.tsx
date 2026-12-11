"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Building2, Check, ChevronDown, Search, UserRound, X } from "lucide-react";
import { useAnchoredPopover } from "@/components/ui/useAnchoredPopover";
import { isUuid } from "@/lib/orderOwnerFilterParams";
import { clientPickerLabel } from "@/lib/studioClient";
import { useOrderAuthors } from "@/lib/swr/useOrderAuthors";
import { cn } from "@/lib/utils";
import type { useLanguageStore } from "@/stores/useLanguageStore";
import { useOrdersStore } from "@/stores/useOrdersStore";
import type { OrderStatus } from "@/lib/validations";

type T = ReturnType<typeof useLanguageStore.getState>["t"];

/** Same look as the status filter trigger (amber when a value is picked). */
function triggerClass(active: boolean): string {
  return cn(
    "inline-flex w-[170px] items-center gap-1.5 rounded-lg border px-2.5 py-[7px] text-xs font-medium transition-colors cursor-pointer hover:bg-gray-50 max-sm:min-h-10 max-sm:w-full",
    active ? "border-amber-300 bg-amber-50 text-amber-800" : "border-gray-300 bg-white text-gray-600",
  );
}

function FilterPopover({
  open,
  onClose,
  trigger,
  children,
  contentKey,
}: {
  open: boolean;
  onClose: () => void;
  trigger: (refs: { triggerRef: React.RefObject<HTMLButtonElement | null> }) => ReactNode;
  children: ReactNode;
  contentKey?: string | number;
}) {
  const { containerRef, triggerRef, popoverRef, popoverStyle, mounted } = useAnchoredPopover({
    open,
    onClose,
    minWidthPx: 260,
    maxHeightPx: 380,
    contentKey,
  });
  return (
    <div ref={containerRef} className="relative max-sm:min-w-0">
      {trigger({ triggerRef })}
      {mounted && open && popoverStyle
        ? createPortal(
            <div
              ref={popoverRef}
              className="fixed z-[130] flex flex-col overflow-hidden rounded-lg border border-gray-200 bg-white text-gray-950 shadow-lg"
              style={popoverStyle}
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => ref.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="shrink-0 border-b border-gray-100 p-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
        <input
          ref={ref}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-md border border-gray-200 bg-white py-1.5 pl-8 pr-2 text-sm text-gray-950 outline-none transition-colors focus:border-gray-300"
        />
      </div>
    </div>
  );
}

function OptionRow({
  label,
  selected,
  onSelect,
  hint,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
  hint?: string;
}) {
  return (
    <li role="option" aria-selected={selected}>
      <button
        type="button"
        onClick={onSelect}
        className={cn(
          "flex w-full items-center gap-2 px-3 py-2 text-left text-xs transition-colors max-sm:min-h-10",
          selected ? "bg-amber-50 text-amber-900" : "text-gray-700 hover:bg-gray-50",
        )}
      >
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {hint ? <span className="shrink-0 text-[10px] uppercase tracking-wide text-gray-400">{hint}</span> : null}
        {selected ? <Check className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden /> : null}
      </button>
    </li>
  );
}

/** Label of a «Кто создал» value; `null` while a staff name is still loading. */
export function createdByLabel(
  value: string,
  t: T,
  authors: ReadonlyArray<{ id: string; name: string }>,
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
      return authors.find((a) => a.id === value)?.name ?? null;
  }
}

/** «Кто создал»: Все · Мои · Сотрудники (by name) · Дилеры (кабинет) · Сайт · Гости. */
export const CreatedByFilter = memo(function CreatedByFilter({
  value,
  onChange,
  t,
}: {
  value: string;
  onChange: (next: string) => void;
  t: T;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
  }, []);
  // Staff list: only once the menu opens, or to name the picked staff user.
  const { authors, isLoading } = useOrderAuthors(open || isUuid(value));

  const q = query.trim().toLowerCase();
  const match = (label: string) => !q || label.toLowerCase().includes(q);
  const pick = (next: string) => {
    onChange(next);
    close();
  };

  const fixedTop = [
    { value: "", label: t.admin.filterCreatedByAll },
    { value: "mine", label: t.admin.filterMine },
  ].filter((o) => match(o.label));
  const fixedBottom = [
    { value: "dealers", label: t.admin.filterCreatedByDealers },
    { value: "shop", label: t.admin.filterCreatedByShop },
    { value: "guests", label: t.admin.filterCreatedByGuests },
  ].filter((o) => match(o.label));
  const staff = authors.filter((a) => match(a.name));

  const label = createdByLabel(value, t, authors) ?? "…";
  const active = value !== "";

  return (
    <FilterPopover
      open={open}
      onClose={close}
      contentKey={`${staff.length}:${q}`}
      trigger={({ triggerRef }) => (
        <button
          ref={triggerRef}
          type="button"
          data-testid="admin-filter-created-by"
          onClick={() => (open ? close() : setOpen(true))}
          className={triggerClass(active)}
          aria-haspopup="listbox"
          aria-expanded={open}
          title={`${t.admin.filterCreatedBy}: ${label}`}
        >
          <UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="flex-1 truncate text-left">{label}</span>
          <ChevronDown className={cn("h-3 w-3 shrink-0 opacity-50 transition-transform", open && "rotate-180")} />
        </button>
      )}
    >
      <SearchBox value={query} onChange={setQuery} placeholder={t.admin.filterCreatedBySearch} />
      <ul role="listbox" aria-label={t.admin.filterCreatedBy} data-popover-scroll="" className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
        {fixedTop.map((o) => (
          <OptionRow key={o.value || "all"} label={o.label} selected={value === o.value} onSelect={() => pick(o.value)} />
        ))}
        {(staff.length > 0 || (isLoading && !q)) && (
          <li role="presentation" className="mt-1 border-t border-gray-100 px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
            {t.admin.filterCreatedByStaff}
          </li>
        )}
        {isLoading && authors.length === 0 && !q ? (
          <li className="px-3 py-1.5 text-xs text-gray-400">…</li>
        ) : (
          staff.map((a) => (
            <OptionRow key={a.id} label={a.name} selected={value === a.id} onSelect={() => pick(a.id)} />
          ))
        )}
        {fixedBottom.length > 0 && <li role="presentation" className="my-1 border-t border-gray-100" />}
        {fixedBottom.map((o) => (
          <OptionRow key={o.value} label={o.label} selected={value === o.value} onSelect={() => pick(o.value)} />
        ))}
      </ul>
    </FilterPopover>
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
  onChange,
  t,
}: {
  value: string;
  /** Saved label of a specific client ("" → looked up once). */
  label: string;
  onChange: (next: string, label?: string) => void;
  t: T;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ query: string; rows: ClientSearchRow[] } | null>(null);
  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setResults(null);
  }, []);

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
    if (!isClientId || label) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`/api/admin/clients/${value}`, { signal: controller.signal });
        if (!res.ok) return;
        const c = (await res.json()) as ClientSearchRow;
        onChange(value, clientPickerLabel(c));
      } catch {
        // keep the placeholder label
      }
    })();
    return () => controller.abort();
  }, [isClientId, label, value, onChange]);

  const pick = (next: string, nextLabel?: string) => {
    onChange(next, nextLabel);
    close();
  };

  const triggerLabel =
    value === "" ? t.admin.filterClientAll : value === "dealers" ? t.admin.filterClientDealers : label || "…";
  const rows = results && results.query === trimmed ? results.rows : null;
  const searching = trimmed.length >= 2 && rows === null;

  return (
    <FilterPopover
      open={open}
      onClose={close}
      contentKey={`${rows?.length ?? -1}:${trimmed}`}
      trigger={({ triggerRef }) => (
        <button
          ref={triggerRef}
          type="button"
          data-testid="admin-filter-client"
          onClick={() => (open ? close() : setOpen(true))}
          className={triggerClass(value !== "")}
          aria-haspopup="listbox"
          aria-expanded={open}
          title={`${t.admin.filterClient}: ${triggerLabel}`}
        >
          <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="flex-1 truncate text-left">{triggerLabel}</span>
          <ChevronDown className={cn("h-3 w-3 shrink-0 opacity-50 transition-transform", open && "rotate-180")} />
        </button>
      )}
    >
      <SearchBox value={query} onChange={setQuery} placeholder={t.admin.filterClientSearch} />
      <ul role="listbox" aria-label={t.admin.filterClient} data-popover-scroll="" className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
        {trimmed.length < 2 ? (
          <>
            <OptionRow label={t.admin.filterClientAll} selected={value === ""} onSelect={() => pick("")} />
            <OptionRow label={t.admin.filterClientDealers} selected={value === "dealers"} onSelect={() => pick("dealers")} />
            {isClientId && label ? <OptionRow label={label} selected onSelect={close} /> : null}
            <li className="border-t border-gray-100 px-3 pb-1 pt-2 text-[11px] text-gray-400">{t.admin.filterClientTypeHint}</li>
          </>
        ) : searching ? (
          <li className="px-3 py-2 text-xs text-gray-400">{t.admin.clientPickerLoading}</li>
        ) : rows && rows.length === 0 ? (
          <li className="px-3 py-2 text-xs text-gray-400">{t.admin.clientPickerEmpty}</li>
        ) : (
          rows?.map((c) => {
            const l = clientPickerLabel(c);
            return (
              <OptionRow
                key={c.id}
                label={l}
                hint={c.isDealer ? t.admin.filterClientDealerBadge : undefined}
                selected={value === c.id}
                onSelect={() => pick(c.id, l)}
              />
            );
          })
        )}
      </ul>
    </FilterPopover>
  );
});

function formatDay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

interface Chip {
  key: string;
  label: string;
  onRemove: () => void;
}

/** One chip per active filter (✕ removes it) + «Сбросить всё». Hidden when nothing is filtered. */
export const ActiveFilterChips = memo(function ActiveFilterChips({ t }: { t: T }) {
  const statuses = useOrdersStore((s) => s.statuses);
  const dateFrom = useOrdersStore((s) => s.dateFrom);
  const dateTo = useOrdersStore((s) => s.dateTo);
  const createdBy = useOrdersStore((s) => s.createdBy);
  const client = useOrdersStore((s) => s.client);
  const clientLabel = useOrdersStore((s) => s.clientLabel);
  const hideDelivered = useOrdersStore((s) => s.hideDelivered);
  const needsProcurementOnly = useOrdersStore((s) => s.needsProcurementOnly);
  const needsLayoutOnly = useOrdersStore((s) => s.needsLayoutOnly);
  const setStatusFilter = useOrdersStore((s) => s.setStatusFilter);
  const setDateFilter = useOrdersStore((s) => s.setDateFilter);
  const setCreatedByFilter = useOrdersStore((s) => s.setCreatedByFilter);
  const setClientFilter = useOrdersStore((s) => s.setClientFilter);
  const setFilter = useOrdersStore((s) => s.setFilter);
  const resetFilters = useOrdersStore((s) => s.resetFilters);
  const { authors } = useOrderAuthors(isUuid(createdBy));

  const chips = useMemo(() => {
    const out: Chip[] = [];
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
        label: `${t.admin.filterCreatedBy}: ${createdByLabel(createdBy, t, authors) ?? "…"}`,
        onRemove: () => setCreatedByFilter(""),
      });
    }
    if (client) {
      out.push({
        key: "client",
        label: `${t.admin.filterClient}: ${client === "dealers" ? t.admin.filterClientDealers : clientLabel || "…"}`,
        onRemove: () => setClientFilter(""),
      });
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
    return out;
  }, [
    statuses, dateFrom, dateTo, createdBy, client, clientLabel, hideDelivered, needsProcurementOnly,
    needsLayoutOnly, authors, t, setStatusFilter, setDateFilter, setCreatedByFilter, setClientFilter, setFilter,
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
