"use client";

import { useSyncExternalStore } from "react";
import { DEBT_SORT_STORAGE_PREFIX, parseDebtSort, type DebtSort } from "@/lib/settlements/simple";
import type { SimpleLabels } from "@/lib/settlements/simpleLabels";
import { cn } from "@/lib/utils";

/** «По сумме | По сроку» toggle shared by the debt lists (the old «Кто кому должен» view is gone). */
const sortListeners = new Set<() => void>();
/** Fallback when localStorage is unavailable (private mode): this page only. */
const sortMemory = new Map<string, DebtSort>();

function subscribeSort(cb: () => void): () => void {
  sortListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    sortListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

function readSort(key: string): DebtSort {
  try {
    const v = window.localStorage.getItem(DEBT_SORT_STORAGE_PREFIX + key);
    if (v) return parseDebtSort(v);
  } catch {
    /* fall through */
  }
  return sortMemory.get(key) ?? "amount";
}

/** «По сумме | По сроку» for one debt list, remembered in localStorage per key (shared by Сальдо and «Кто кому должен»). */
export function useDebtSort(key: string | null): [DebtSort, (s: DebtSort) => void] {
  const sort = useSyncExternalStore(
    subscribeSort,
    () => (key ? readSort(key) : "amount"),
    () => "amount" as DebtSort,
  );
  function set(s: DebtSort) {
    if (!key) return;
    sortMemory.set(key, s);
    try {
      window.localStorage.setItem(DEBT_SORT_STORAGE_PREFIX + key, s);
    } catch {
      /* memory only */
    }
    for (const l of sortListeners) l();
  }
  return [sort, set];
}

export function DebtSortToggle({
  value,
  onChange,
  S,
}: {
  value: DebtSort;
  onChange: (s: DebtSort) => void;
  S: SimpleLabels;
}) {
  return (
    <div className="inline-flex rounded-lg bg-gray-100 p-0.5" role="group" aria-label={S.who.sortTitle}>
      {(["amount", "age"] as const).map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={value === s}
          onClick={() => onChange(s)}
          className={cn(
            "min-h-10 rounded-md px-3 text-xs font-medium md:min-h-8",
            value === s ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900",
          )}
        >
          {S.who.sort[s]}
        </button>
      ))}
    </div>
  );
}

