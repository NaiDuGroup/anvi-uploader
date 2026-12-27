"use client";

import { Info } from "lucide-react";
import type { useLanguageStore } from "@/stores/useLanguageStore";
import { orderHash } from "@/lib/orderMerge/orderHash";
import { orderNumberPinFromSearch } from "@/lib/orderNumberPin";
import { searchHiddenCountQuery, useOrdersStore } from "@/stores/useOrdersStore";

type T = ReturnType<typeof useLanguageStore.getState>["t"];

/**
 * Quiet lines above the orders list for a search (see `orderSearchScope`):
 * - the order named by number is shown whatever the filters (said when a filter is on);
 * - «Ещё N заказов по этому поиску скрыты фильтрами — показать»: «показать»
 *   resets the filters (the search stays), like the chips' «Сбросить».
 * Shown on the empty list too.
 */
export function OrderSearchNotice({ t }: { t: T }) {
  const search = useOrdersStore((s) => s.search);
  const pinnedOrderId = useOrdersStore((s) => s.pinnedOrderId);
  // Only the answer for the current search + filters (not one still loading for older ones).
  const hiddenByFilters = useOrdersStore((s) =>
    s.hiddenByFiltersQuery != null && s.hiddenByFiltersQuery === searchHiddenCountQuery(s) ? s.hiddenByFilters : 0,
  );
  const pinnedOrderNumber = useOrdersStore((s) =>
    s.pinnedOrderId ? s.orders.find((o) => o.id === s.pinnedOrderId)?.orderNumber ?? null : null,
  );
  const resetFilters = useOrdersStore((s) => s.resetFilters);
  const filtersOn = useOrdersStore((s) => searchHiddenCountQuery(s) != null);

  if (!search.trim()) return null;
  // Only worth saying when a filter is on (it would have hidden the order otherwise).
  const showPinned = pinnedOrderId != null && pinnedOrderNumber != null && filtersOn;
  // The number typed is of an order merged into the one shown.
  const typedNumber = orderNumberPinFromSearch(search);
  const showMerged = typedNumber != null && pinnedOrderNumber != null && pinnedOrderNumber !== typedNumber;
  const showHidden = hiddenByFilters > 0;
  if (!showPinned && !showHidden && !showMerged) return null;

  return (
    <div className="mb-2 space-y-1 text-xs text-gray-500" data-testid="orders-search-notice">
      {showMerged ? (
        <p className="flex items-start gap-1.5" data-testid="orders-search-merged-note">
          <Info className="mt-px h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden />
          <span>{t.orderMerge.searchMerged(orderHash(typedNumber), orderHash(pinnedOrderNumber))}</span>
        </p>
      ) : null}
      {showPinned ? (
        <p className="flex items-start gap-1.5" data-testid="orders-search-pinned-note">
          <Info className="mt-px h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
          <span>{t.admin.searchPinnedNote(pinnedOrderNumber)}</span>
        </p>
      ) : null}
      {showHidden ? (
        <p className="flex items-start gap-1.5" data-testid="orders-search-hidden-hint">
          <Info className="mt-px h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
          <span>
            {t.admin.searchHiddenByFilters(hiddenByFilters)} —{" "}
            <button
              type="button"
              onClick={resetFilters}
              // Bigger tap area on phones without moving the text.
              className="-mx-1 -my-2 px-1 py-2 font-medium text-amber-700 underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none"
              data-testid="orders-search-hidden-show"
            >
              {t.admin.searchHiddenShow}
            </button>
          </span>
        </p>
      ) : null}
    </div>
  );
}
