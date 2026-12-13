"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { cn } from "@/lib/utils";
import type { ShopListingDictionary } from "@/lib/i18n/shopListing/types";
import type { ShopListingState, ShopListingStateJson } from "@/lib/storefront/shopListingJson";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { stockSwrFetcher } from "./stockApi";

/** «На сайте» in the stock lists: the badge next to a name and the «Все / На сайте / Не на сайте» filter. */

const STATE_CLS: Record<ShopListingState, string> = {
  on: "bg-sky-50 text-sky-700 ring-sky-200",
  problem: "bg-amber-50 text-amber-800 ring-amber-200",
  hidden: "bg-gray-100 text-gray-600 ring-gray-200",
  off: "bg-gray-50 text-gray-500 ring-gray-200",
};

export function ShopStateBadge({
  state,
  strings: s,
  title,
  className,
}: {
  state: ShopListingState;
  strings: ShopListingDictionary;
  title?: string;
  className?: string;
}) {
  return (
    <span
      data-shop-state={state}
      title={title}
      className={cn(
        "inline-block rounded px-1.5 py-0.5 align-middle text-[10px] font-medium ring-1",
        STATE_CLS[state],
        className,
      )}
    >
      {s.states[state]}
    </span>
  );
}

export type ShopListFilter = "all" | "on" | "off";

export interface ShopListingStates {
  /** False until loaded, or when the role may not see it: no badges, no filter. */
  ready: boolean;
  byItem: ReadonlyMap<string, ShopListingStateJson>;
  filter: ShopListFilter;
  setFilter: (f: ShopListFilter) => void;
  matches: (itemId: string | null | undefined) => boolean;
  reload: () => void;
}

/** Shop state of every item of a product category, with the list filter. `category` null = not a product list. */
export function useShopListingStates(category: string | null): ShopListingStates {
  const { data, mutate } = useSWR<{ items: ShopListingStateJson[] }>(
    category ? `/api/admin/stock/shop-listings?category=${encodeURIComponent(category)}` : null,
    stockSwrFetcher,
    { shouldRetryOnError: false },
  );
  const [filter, setFilter] = useState<ShopListFilter>("all");
  const byItem = useMemo(() => new Map((data?.items ?? []).map((i) => [i.itemId, i])), [data]);
  return {
    ready: data != null,
    byItem,
    filter,
    setFilter,
    matches: (id) => filter === "all" || !data || ((id ? byItem.get(id)?.state : undefined) === "on") === (filter === "on"),
    reload: () => void mutate(),
  };
}

/** Badge of one list row; nothing for items that were never put on the site. */
export function ShopListBadge({
  states,
  itemId,
  block = false,
}: {
  states: ShopListingStates;
  itemId: string | null | undefined;
  /** On its own line (a name clipped to two lines would cut the badge off). */
  block?: boolean;
}) {
  const s = useLanguageStore((x) => x.t.shopListing);
  const st = itemId ? states.byItem.get(itemId) : undefined;
  if (!st || st.state === "off") return null;
  const badge = (
    <ShopStateBadge
      state={st.state}
      strings={s}
      className={block ? undefined : "ml-1.5"}
      title={st.issues.length ? st.issues.map((i) => s.issues[i]).join("; ") : undefined}
    />
  );
  return block ? <div className="mt-0.5">{badge}</div> : badge;
}

export function ShopListFilterBar({ states, className }: { states: ShopListingStates; className?: string }) {
  const s = useLanguageStore((x) => x.t.shopListing);
  if (!states.ready || states.byItem.size === 0) return null;
  const on: number = [...states.byItem.values()].filter((x) => x.state === "on").length;
  const counts: Record<ShopListFilter, number> = { all: states.byItem.size, on, off: states.byItem.size - on };
  const options: [ShopListFilter, string][] = [
    ["all", s.filterAll],
    ["on", s.filterOn],
    ["off", s.filterOff],
  ];
  return (
    <div
      role="group"
      aria-label={s.filterLabel}
      data-shop-filter
      className={cn("inline-flex max-w-full overflow-hidden rounded-lg border border-gray-200 bg-white", className)}
    >
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={states.filter === id}
          onClick={() => states.setFilter(id)}
          className={cn(
            "h-9 px-3 text-sm whitespace-nowrap",
            states.filter === id ? "bg-gray-900 text-white" : "text-gray-700 hover:bg-gray-50",
          )}
        >
          {label} <span className="tabular-nums opacity-60">{counts[id]}</span>
        </button>
      ))}
    </div>
  );
}
