"use client";

import { startTransition } from "react";
import { create } from "zustand";
import type { WorkshopBoardData } from "@/lib/workshopBoard/types";
import { parseSavedQueue, type QueueKey } from "@/lib/workshopBoard/boardQueue";
import { showRefetchFailedToast } from "@/stores/refetchFailedToast";

export class WorkshopBoardFetchError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "WorkshopBoardFetchError";
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }
}

export interface WorkshopBoardFilters {
  search: string;
  dateFrom: string;
  dateTo: string;
  includeDelivered: boolean;
}

interface WorkshopBoardState {
  data: WorkshopBoardData | null;
  loading: boolean;
  error: string | null;
  lastFetchedAt: number;

  filters: WorkshopBoardFilters;

  fetch: (isPolling?: boolean) => Promise<void>;
  setSearch: (search: string) => void;
  setDateFilter: (dateFrom: string, dateTo: string) => void;
  setIncludeDelivered: (value: boolean) => void;

  /** Queue rows picked (sections / items, `boardQueue`); empty shows everything («Все»). Client-side only. */
  queueSelection: QueueKey[];
  setQueueSelection: (keys: QueueKey[]) => void;
}

const LS_BOARD_DATE_FROM = "wb-filter-date-from";
const LS_BOARD_DATE_TO = "wb-filter-date-to";
const LS_BOARD_INCLUDE_DELIVERED = "wb-filter-include-delivered";
/** The queue selection (since 2026-12-17). */
const LS_BOARD_QUEUE = "wb-queue";
/** The overview tiles' section filter, and the older type filter: moved into the queue once. */
const LS_BOARD_SECTIONS_OLD = "wb-filter-sections";
const LS_BOARD_TYPES_OLD = "wb-filter-types";

function initString(key: string): string {
  return typeof window !== "undefined" ? (localStorage.getItem(key) ?? "") : "";
}

function initBool(key: string): boolean {
  return typeof window !== "undefined" && localStorage.getItem(key) === "true";
}

function initQueue(): QueueKey[] {
  if (typeof window === "undefined") return [];
  try {
    const queue: string | null = localStorage.getItem(LS_BOARD_QUEUE);
    const sections: string | null = localStorage.getItem(LS_BOARD_SECTIONS_OLD);
    const types: string | null = localStorage.getItem(LS_BOARD_TYPES_OLD);
    const keys: QueueKey[] = parseSavedQueue(queue, sections, types);
    // Move an old tiles filter over once (notebooks / pens / UV-DTF / mugs become items).
    if (queue === null && (sections !== null || types !== null)) localStorage.setItem(LS_BOARD_QUEUE, keys.join(","));
    localStorage.removeItem(LS_BOARD_SECTIONS_OLD);
    localStorage.removeItem(LS_BOARD_TYPES_OLD);
    return keys;
  } catch {
    return [];
  }
}

export const useWorkshopBoardStore = create<WorkshopBoardState>((set, get) => {
  let inFlight: AbortController | null = null;

  const buildUrl = (filters: WorkshopBoardFilters): string => {
    const params = new URLSearchParams();
    if (filters.search) params.set("search", filters.search);
    if (filters.dateFrom) params.set("dateFrom", filters.dateFrom);
    if (filters.dateTo) params.set("dateTo", filters.dateTo);
    if (filters.includeDelivered) params.set("includeDelivered", "true");
    return `/api/orders/workshop-board?${params}`;
  };

  /** `fetch` keeps failures in `error` (the board does not render it), so say it once. */
  const refetchAfterFilterChange = (): void => {
    void get()
      .fetch()
      .then(() => {
        if (get().error) showRefetchFailedToast();
      });
  };

  return {
    data: null,
    loading: true,
    error: null,
    lastFetchedAt: 0,

    filters: {
      search: "",
      dateFrom: initString(LS_BOARD_DATE_FROM),
      dateTo: initString(LS_BOARD_DATE_TO),
      includeDelivered: initBool(LS_BOARD_INCLUDE_DELIVERED),
    },

    queueSelection: initQueue(),

    fetch: async (isPolling = false) => {
      if (!isPolling) {
        if (inFlight) {
          inFlight.abort();
          inFlight = null;
        }
        set({ loading: true, error: null });
      }

      const controller = new AbortController();
      inFlight = controller;

      try {
        const url = buildUrl(get().filters);
        const res = await fetch(url, { signal: controller.signal });

        if (!res.ok) {
          throw new WorkshopBoardFetchError(
            `Failed to fetch workshop board (${res.status})`,
            res.status,
          );
        }

        const data = (await res.json()) as WorkshopBoardData;

        if (isPolling) {
          startTransition(() =>
            set({ data, loading: false, error: null, lastFetchedAt: Date.now() }),
          );
        } else {
          set({ data, loading: false, error: null, lastFetchedAt: Date.now() });
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        if (!isPolling) {
          set({
            error: err instanceof Error ? err.message : "Unknown error",
            loading: false,
          });
        }
      } finally {
        if (inFlight === controller) {
          inFlight = null;
        }
      }
    },

    setSearch: (search: string) => {
      if (get().filters.search === search) return;
      set((s) => ({ filters: { ...s.filters, search } }));
      refetchAfterFilterChange();
    },

    setDateFilter: (dateFrom: string, dateTo: string) => {
      set((s) => ({ filters: { ...s.filters, dateFrom, dateTo } }));
      if (dateFrom) localStorage.setItem(LS_BOARD_DATE_FROM, dateFrom);
      else localStorage.removeItem(LS_BOARD_DATE_FROM);
      if (dateTo) localStorage.setItem(LS_BOARD_DATE_TO, dateTo);
      else localStorage.removeItem(LS_BOARD_DATE_TO);
      refetchAfterFilterChange();
    },

    setIncludeDelivered: (value: boolean) => {
      if (get().filters.includeDelivered === value) return;
      set((s) => ({ filters: { ...s.filters, includeDelivered: value } }));
      localStorage.setItem(LS_BOARD_INCLUDE_DELIVERED, String(value));
      refetchAfterFilterChange();
    },

    setQueueSelection: (keys: QueueKey[]) => {
      set({ queueSelection: keys });
      try {
        localStorage.setItem(LS_BOARD_QUEUE, keys.join(","));
      } catch {
        // Storage blocked: the pick lasts for this visit.
      }
    },
  };
});
