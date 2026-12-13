"use client";

/**
 * Orders list pagination (page / pages (total) · rows-per-page · prev/next)
 * and sortable table header. Shared by the staff orders table and the
 * customer cabinet orders list so both behave the same.
 */

import React, { memo } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MenuSelect } from "@/components/ui/MenuSelect";
import { ORDER_PAGE_SIZE_OPTIONS } from "@/lib/orderPagination";
import type { OrderPageSize } from "@/lib/orderPagination";
import { cn } from "@/lib/utils";

const PAGE_SIZE_OPTIONS = ORDER_PAGE_SIZE_OPTIONS.map((n) => ({ value: n, label: String(n) }));

export const OrdersPageSizeSelect = memo(function OrdersPageSizeSelect({
  value,
  onChange,
  disabled,
  ariaLabel,
}: {
  value: OrderPageSize;
  onChange: (size: OrderPageSize) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <MenuSelect<OrderPageSize>
      className="w-[5.25rem]"
      buttonClassName="border-gray-300 pl-2.5 pr-2 text-xs font-medium text-gray-600"
      ariaLabel={ariaLabel}
      value={value}
      options={PAGE_SIZE_OPTIONS}
      onChange={onChange}
      disabled={disabled}
      ignoreReselect
    />
  );
});

/** «1000+» for a capped count (a lower bound), else the plain number. */
export function formatOrdersCount(count: number, capped = false): string {
  return capped ? `${count}+` : String(count);
}

export function OrdersPaginationBar({
  page,
  pageSize,
  totalPages,
  totalCount,
  countCapped = false,
  loading,
  t,
  setPage,
  setPageSize,
}: {
  page: number;
  pageSize: OrderPageSize;
  totalPages: number;
  totalCount: number;
  /**
   * `totalCount` is a lower bound (staff list counts at most ~1000 archived
   * orders): show «N+» and keep «next» enabled — a capped count always has a
   * next page.
   */
  countCapped?: boolean;
  loading: boolean;
  /** Only these labels are read (shared by staff and cabinet lists). */
  t: {
    admin: { rowsPerPage: string; ordersCountCappedHint?: (n: number) => string };
    common: { prevPage: string; nextPage: string };
  };
  setPage: (p: number) => void;
  setPageSize: (size: OrderPageSize) => void;
}) {
  if (totalCount <= 0) return null;
  const hasNext = countCapped || page < totalPages;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 mt-4 px-1">
      <span
        className="text-sm text-gray-500"
        title={countCapped ? t.admin.ordersCountCappedHint?.(totalCount) : undefined}
      >
        {page} / {formatOrdersCount(totalPages, countCapped)} ({formatOrdersCount(totalCount, countCapped)})
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-gray-600">
          <span className="whitespace-nowrap">{t.admin.rowsPerPage}</span>
          <OrdersPageSizeSelect
            value={pageSize}
            onChange={setPageSize}
            disabled={loading}
            ariaLabel={t.admin.rowsPerPage}
          />
        </label>
        {(totalPages > 1 || countCapped) && (
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setPage(page - 1)} disabled={loading || page <= 1} aria-label={t.common.prevPage} title={t.common.prevPage}>
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <span className="text-sm font-medium tabular-nums min-w-[3ch] text-center">{page}</span>
            <Button variant="outline" size="sm" onClick={() => setPage(page + 1)} disabled={loading || !hasNext} aria-label={t.common.nextPage} title={t.common.nextPage}>
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}


export type SortDir = "asc" | "desc";

/** Clickable `<th>` with the ↑ / ↓ / ⇅ indicator used by the orders tables. */
export function SortableTh<C extends string | null>({
  col,
  current,
  dir,
  onSort,
  className,
  children,
}: {
  col: C;
  current: C | null;
  dir: SortDir;
  onSort: (col: C) => void;
  className?: string;
  children: React.ReactNode;
}) {
  const active = current === col;
  return (
    <th
      className={cn(
        "px-3 py-3 cursor-pointer select-none hover:text-gray-700 transition-colors",
        className,
      )}
      onClick={() => onSort(col)}
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
    >
      <span className="inline-flex items-center gap-1">
        {children}
        {active ? (
          dir === "asc" ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />
        ) : (
          <ArrowUpDown className="w-3 h-3 opacity-30" />
        )}
      </span>
    </th>
  );
}
