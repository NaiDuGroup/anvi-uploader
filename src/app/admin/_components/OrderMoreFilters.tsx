"use client";

import { memo, useMemo, useState } from "react";
import { Banknote, Camera, Flame, Layers, SlidersHorizontal, Truck, Warehouse } from "lucide-react";
import { createdByForUser, idLabelOrFallback, lookedUpAuthorLabel } from "@/lib/filterMenuNav";
import {
  ORDER_DELIVERY_FILTER_VALUES,
  ORDER_LAB_FILTER_VALUES,
  countOrderExtraFilters,
  type OrderDeliveryFilter,
  type OrderExtraFilters,
  type OrderLabFilter,
  type OrderTypeFilterValue,
} from "@/lib/orderExtraFilterParams";
import { isUuid } from "@/lib/orderOwnerFilterParams";
import { PRODUCT_TYPE_ICONS, lineTypeLabel, type LineTypeKey } from "@/lib/productTypeIcons";
import { useOrderAuthorLookup, useOrderSenders } from "@/lib/swr/useOrderAuthors";
import { cn } from "@/lib/utils";
import type { useLanguageStore } from "@/stores/useLanguageStore";
import { useOrdersStore } from "@/stores/useOrdersStore";
import { ActiveFilterChips, FilterMenu, type FilterChip, type MenuRow } from "./OrderOwnerFilters";

type T = ReturnType<typeof useLanguageStore.getState>["t"];

/** «Тип продукции» menu order: the common studio products first, UV next to UV-DTF. */
export const TYPE_MENU_ORDER: readonly OrderTypeFilterValue[] = [
  "paper_print",
  "large_format_print",
  "notebook",
  "mug",
  "pen",
  "business_card",
  "flyer",
  "postcard",
  "sticker_sheet",
  "dtf_apparel",
  "uv_print",
  "uv_dtf",
  "sublimation_print",
  "custom_item",
  "stock_item",
  "set_box",
];

/** A filter value → the line type key of its icon / label (the box line stands for «Набор»). */
function typeKey(v: OrderTypeFilterValue): LineTypeKey {
  return v === "set_box" ? "gift_set" : v;
}

export function orderTypeFilterLabel(v: OrderTypeFilterValue, t: T): string {
  return lineTypeLabel(typeKey(v), t);
}

export function paidFilterLabel(v: OrderExtraFilters["paid"], t: T): string {
  return v === "paid" ? t.admin.filterPaidYes : v === "unpaid" ? t.admin.filterPaidNo : t.admin.filterPaidAll;
}

export function deliveryFilterLabel(v: OrderExtraFilters["delivery"], t: T): string {
  switch (v) {
    case "pickup":
      return t.admin.filterDeliveryPickup;
    case "courier_chisinau":
      return t.admin.filterDeliveryCourierChisinau;
    case "courier_moldova":
      return t.admin.filterDeliveryCourierMoldova;
    default:
      return t.admin.filterDeliveryAll;
  }
}

/**
 * Label of a «Передал в цех» value: «Мои», a name from the senders list, or a
 * staff user looked up by id (a link naming someone who is not in the list);
 * `null` while loading. `menuOpen` also loads the list for the menu.
 */
export function useSentByLabel(shown: string, menuOpen: boolean, t: T) {
  const isId = isUuid(shown);
  const { senders, isLoading, error } = useOrderSenders(menuOpen || isId);
  const inList = isId && senders.some((a) => a.id === shown);
  const needLookup = isId && !inList && (!isLoading || Boolean(error));
  const lookup = useOrderAuthorLookup(needLookup ? shown : null);
  let label: string | null;
  if (shown === "") label = t.admin.filterSentByAll;
  else if (shown === "mine") label = t.admin.filterMine;
  else if (inList) label = senders.find((a) => a.id === shown)?.name ?? null;
  else if (isLoading && !error) label = null;
  else if (lookup.user) {
    label = lookedUpAuthorLabel(lookup.user, {
      dealer: t.admin.filterCreatedByDealerUser,
      cabinet: t.admin.filterCreatedByCabinetUser,
    });
  } else {
    label = idLabelOrFallback(
      null,
      lookup.error ? "failed" : lookup.isLoading ? "loading" : "done",
      t.admin.filterCreatedByNotFound,
    );
  }
  return { senders, isLoading, label };
}

const ICON_CLASS = "h-3.5 w-3.5 shrink-0";

const TypeFilter = memo(function TypeFilter({
  value,
  onChange,
  t,
}: {
  value: OrderTypeFilterValue[];
  onChange: (next: OrderTypeFilterValue[]) => void;
  t: T;
}) {
  const [query, setQuery] = useState("");
  const rows = useMemo<MenuRow[]>(() => {
    const q = query.trim().toLowerCase();
    const out: MenuRow[] = [];
    if (value.length > 0 && !q) {
      out.push({ type: "option", key: "__all", value: "", label: t.admin.filterTypeClear }, { type: "separator", key: "s" });
    }
    for (const v of TYPE_MENU_ORDER) {
      const label = orderTypeFilterLabel(v, t);
      if (q && !label.toLowerCase().includes(q)) continue;
      const Icon = PRODUCT_TYPE_ICONS[typeKey(v)];
      out.push({
        type: "option",
        key: v,
        value: v,
        label,
        icon: <Icon className={cn(ICON_CLASS, "text-gray-500")} aria-hidden />,
      });
    }
    return out;
  }, [query, value.length, t]);

  const triggerLabel =
    value.length === 0
      ? t.admin.filterTypeAll
      : value.length === 1
        ? orderTypeFilterLabel(value[0]!, t)
        : t.admin.filterTypeCount(value.length);

  return (
    <FilterMenu
      testId="admin-filter-type"
      icon={<Layers className={ICON_CLASS} aria-hidden />}
      triggerLabel={triggerLabel}
      ariaLabel={t.admin.filterType}
      active={value.length > 0}
      value=""
      multiple
      selectedValues={value}
      rows={rows}
      query={query}
      onQueryChange={setQuery}
      searchPlaceholder={t.admin.filterTypeSearch}
      onPick={(v) => {
        if (v === "") onChange([]);
        else {
          const tv = v as OrderTypeFilterValue;
          onChange(value.includes(tv) ? value.filter((x) => x !== tv) : [...value, tv]);
        }
      }}
    />
  );
});

const PaidFilter = memo(function PaidFilter({
  value,
  onChange,
  t,
}: {
  value: OrderExtraFilters["paid"];
  onChange: (next: OrderExtraFilters["paid"]) => void;
  t: T;
}) {
  const rows = useMemo<MenuRow[]>(
    () =>
      (["", "paid", "unpaid"] as const).map((v) => ({
        type: "option" as const,
        key: v || "all",
        value: v,
        label: paidFilterLabel(v, t),
      })),
    [t],
  );
  return (
    <FilterMenu
      testId="admin-filter-paid"
      icon={<Banknote className={ICON_CLASS} aria-hidden />}
      triggerLabel={paidFilterLabel(value, t)}
      ariaLabel={t.admin.filterPaid}
      active={value !== ""}
      value={value}
      rows={rows}
      query=""
      onQueryChange={() => {}}
      searchPlaceholder=""
      searchable={false}
      onPick={(v) => onChange(v as OrderExtraFilters["paid"])}
    />
  );
});

const DeliveryFilter = memo(function DeliveryFilter({
  value,
  onChange,
  t,
}: {
  value: OrderExtraFilters["delivery"];
  onChange: (next: OrderExtraFilters["delivery"]) => void;
  t: T;
}) {
  const rows = useMemo<MenuRow[]>(
    () =>
      (["", ...ORDER_DELIVERY_FILTER_VALUES] as Array<"" | OrderDeliveryFilter>).map((v) => ({
        type: "option" as const,
        key: v || "all",
        value: v,
        label: deliveryFilterLabel(v, t),
      })),
    [t],
  );
  return (
    <FilterMenu
      testId="admin-filter-delivery"
      icon={<Truck className={ICON_CLASS} aria-hidden />}
      triggerLabel={deliveryFilterLabel(value, t)}
      ariaLabel={t.admin.filterDelivery}
      active={value !== ""}
      value={value}
      rows={rows}
      query=""
      onQueryChange={() => {}}
      searchPlaceholder=""
      searchable={false}
      onPick={(v) => onChange(v as OrderExtraFilters["delivery"])}
    />
  );
});

export function labFilterLabel(v: OrderExtraFilters["lab"], t: T): string {
  const l = t.photoLab;
  return { "": l.filterAll, not_handed: l.filterNotHanded, queued: l.filterQueued, at_lab: l.filterAtLab, waiting: l.filterWaiting }[v];
}

const LabFilter = memo(function LabFilter({
  value,
  onChange,
  t,
}: {
  value: OrderExtraFilters["lab"];
  onChange: (next: OrderExtraFilters["lab"]) => void;
  t: T;
}) {
  const rows = useMemo<MenuRow[]>(
    () =>
      (["", ...ORDER_LAB_FILTER_VALUES] as Array<"" | OrderLabFilter>).map((v) => ({
        type: "option" as const,
        key: v || "all",
        value: v,
        label: labFilterLabel(v, t),
      })),
    [t],
  );
  return (
    <FilterMenu
      testId="admin-filter-lab"
      icon={<Camera className={ICON_CLASS} aria-hidden />}
      triggerLabel={labFilterLabel(value, t)}
      ariaLabel={t.photoLab.filter}
      active={value !== ""}
      value={value}
      rows={rows}
      query=""
      onQueryChange={() => {}}
      searchPlaceholder=""
      searchable={false}
      onPick={(v) => onChange(v as OrderExtraFilters["lab"])}
    />
  );
});

/** «Передал в цех»: Все · Мои · staff who sent orders to the workshop (without me). */
const SentByFilter = memo(function SentByFilter({
  value,
  onChange,
  currentUserId,
  t,
}: {
  value: string;
  onChange: (next: string) => void;
  currentUserId: string;
  t: T;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const shown = createdByForUser(value, currentUserId);
  const { senders, isLoading, label } = useSentByLabel(shown, open, t);

  const rows = useMemo<MenuRow[]>(() => {
    const q = query.trim().toLowerCase();
    const match = (l: string) => !q || l.toLowerCase().includes(q);
    const out: MenuRow[] = [];
    if (match(t.admin.filterSentByAll)) out.push({ type: "option", key: "all", value: "", label: t.admin.filterSentByAll });
    if (match(t.admin.filterMine)) out.push({ type: "option", key: "mine", value: "mine", label: t.admin.filterMine });
    const self = currentUserId.toLowerCase();
    const staff = senders.filter((a) => a.id.toLowerCase() !== self && match(a.name));
    if (staff.length > 0 || (isLoading && !q)) {
      out.push({ type: "header", key: "h-staff", label: t.admin.filterCreatedByStaff });
    }
    if (isLoading && senders.length === 0 && !q) out.push({ type: "note", key: "n-loading", label: "…" });
    if (!isLoading && senders.length === 0 && !q) out.push({ type: "note", key: "n-empty", label: t.admin.filterSentByEmpty });
    for (const a of staff) out.push({ type: "option", key: a.id, value: a.id, label: a.name });
    return out;
  }, [query, t, senders, isLoading, currentUserId]);

  return (
    <FilterMenu
      testId="admin-filter-sent-by"
      icon={<Warehouse className={ICON_CLASS} aria-hidden />}
      triggerLabel={label ?? "…"}
      ariaLabel={t.admin.filterSentBy}
      active={value !== ""}
      value={shown}
      rows={rows}
      query={query}
      onQueryChange={setQuery}
      searchPlaceholder={t.admin.filterSentBySearch}
      onPick={(v) => onChange(v)}
      onOpenChange={setOpen}
    />
  );
});

/** «Ещё фильтры» button: count badge of the active stage-2 filters, opens / closes the panel. */
export const MoreFiltersToggle = memo(function MoreFiltersToggle({
  open,
  onToggle,
  panelId,
  t,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  panelId: string;
  t: T;
  className?: string;
}) {
  const count = useOrdersStore((s) => countOrderExtraFilters(s.extra));
  return (
    <button
      type="button"
      data-testid="admin-filter-more"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={panelId}
      aria-label={count > 0 ? `${t.admin.filterMore} (${t.admin.filterMoreActive(count)})` : t.admin.filterMore}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-[7px] text-xs font-medium transition-colors cursor-pointer hover:bg-gray-50 max-sm:min-h-10",
        count > 0 ? "border-amber-300 bg-amber-50 text-amber-800" : "border-gray-300 bg-white text-gray-600",
        open && "ring-1 ring-gray-300",
        className,
      )}
    >
      <SlidersHorizontal className={ICON_CLASS} aria-hidden />
      <span>{t.admin.filterMore}</span>
      {count > 0 ? (
        <span
          className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold leading-none text-white"
          aria-hidden
        >
          {count}
        </span>
      ) : null}
    </button>
  );
});

/** The second filter row: type · urgent · payment · delivery · «Передал в цех». */
export const MoreFiltersPanel = memo(function MoreFiltersPanel({
  id,
  currentUserId,
  t,
}: {
  id: string;
  currentUserId: string;
  t: T;
}) {
  const extra = useOrdersStore((s) => s.extra);
  const setExtraFilter = useOrdersStore((s) => s.setExtraFilter);
  return (
    <div
      id={id}
      role="group"
      aria-label={t.admin.filterMore}
      data-testid="admin-filter-more-panel"
      className="grid grid-cols-2 gap-2 rounded-lg border border-gray-200 bg-gray-50/70 p-2 sm:flex sm:flex-wrap sm:items-center"
    >
      <TypeFilter value={extra.types} onChange={(types) => setExtraFilter({ types })} t={t} />
      <PaidFilter value={extra.paid} onChange={(paid) => setExtraFilter({ paid })} t={t} />
      <DeliveryFilter value={extra.delivery} onChange={(delivery) => setExtraFilter({ delivery })} t={t} />
      <LabFilter value={extra.lab} onChange={(lab) => setExtraFilter({ lab })} t={t} />
      <SentByFilter
        value={extra.sentBy}
        onChange={(sentBy) => setExtraFilter({ sentBy })}
        currentUserId={currentUserId}
        t={t}
      />
      <label className="col-span-2 flex cursor-pointer select-none items-center gap-2 px-1 max-sm:min-h-10">
        <input
          type="checkbox"
          data-testid="admin-filter-urgent"
          checked={extra.urgent}
          onChange={(e) => setExtraFilter({ urgent: e.target.checked })}
          className="h-4 w-4 cursor-pointer rounded border-gray-300 accent-red-500"
        />
        <Flame className={cn(ICON_CLASS, "text-red-500")} aria-hidden />
        <span className="text-xs text-gray-600">{t.admin.filterUrgentOnly}</span>
      </label>
    </div>
  );
});

/** Chips of «Ещё фильтры» (one per product type, one per other filter). */
function useExtraFilterChips(t: T, currentUserId: string): FilterChip[] {
  const extra = useOrdersStore((s) => s.extra);
  const setExtraFilter = useOrdersStore((s) => s.setExtraFilter);
  const shownSentBy = createdByForUser(extra.sentBy, currentUserId);
  const { label: sentByName } = useSentByLabel(shownSentBy, false, t);
  return useMemo(() => {
    const out: FilterChip[] = [];
    for (const v of extra.types) {
      out.push({
        key: `type:${v}`,
        label: `${t.admin.filterType}: ${orderTypeFilterLabel(v, t)}`,
        onRemove: () => setExtraFilter({ types: extra.types.filter((x) => x !== v) }),
      });
    }
    if (extra.urgent) {
      out.push({ key: "urgent", label: t.admin.filterUrgentChip, onRemove: () => setExtraFilter({ urgent: false }) });
    }
    if (extra.paid) {
      out.push({
        key: "paid",
        label: `${t.admin.filterPaid}: ${paidFilterLabel(extra.paid, t)}`,
        onRemove: () => setExtraFilter({ paid: "" }),
      });
    }
    if (extra.delivery) {
      out.push({
        key: "delivery",
        label: `${t.admin.filterDelivery}: ${deliveryFilterLabel(extra.delivery, t)}`,
        onRemove: () => setExtraFilter({ delivery: "" }),
      });
    }
    if (extra.lab) {
      out.push({
        key: "lab",
        label: `${t.photoLab.filter}: ${labFilterLabel(extra.lab, t)}`,
        onRemove: () => setExtraFilter({ lab: "" }),
      });
    }
    if (extra.sentBy) {
      out.push({
        key: "sentBy",
        label: `${t.admin.filterSentBy}: ${sentByName ?? "…"}`,
        onRemove: () => setExtraFilter({ sentBy: "" }),
      });
    }
    return out;
  }, [extra, t, setExtraFilter, sentByName]);
}

/** Active filter chips row (stage 1 + «Ещё фильтры») with «Сбросить всё». */
export const OrderFilterChips = memo(function OrderFilterChips({
  t,
  currentUserId,
}: {
  t: T;
  currentUserId: string;
}) {
  const extraChips = useExtraFilterChips(t, currentUserId);
  return <ActiveFilterChips t={t} currentUserId={currentUserId} extraChips={extraChips} />;
});
