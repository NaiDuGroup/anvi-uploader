"use client";

import { ArtworkSizeError, artworkProblemOf } from "@/lib/files/lineArtwork";
import { OrderSendError, sendOrder } from "@/lib/orderSubmit/sendOrder";
import { startTransition } from "react";
import { create } from "zustand";
import { orderPollFingerprint } from "@/lib/orderPollFingerprint";
import { normalizeClientParam, normalizeCreatedByParam } from "@/lib/orderOwnerFilterParams";
import {
  EMPTY_ORDER_EXTRA_FILTERS,
  normalizeOrderExtraFilters,
  orderExtraFiltersKey,
  setOrderExtraFilterParams,
  type OrderExtraFilters,
} from "@/lib/orderExtraFilterParams";
import type { OrdersUrlFilters } from "@/lib/ordersFilterUrl";
import { showRefetchFailedToast } from "@/stores/refetchFailedToast";
import { readOrderStatusWriteResponse, type OrderStatusWriteOutcome } from "@/lib/orderStatusWriteClient";
import {
  ORDER_STATUSES,
  type UpdateOrderInput,
  type CreateAdminOrderInput,
  type OrderStatus,
} from "@/lib/validations";
import {
  DEFAULT_ORDER_PAGE_SIZE,
  normalizeOrderPageLimit,
  type OrderPageSize,
} from "@/lib/orderPagination";

export class FetchOrdersError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "FetchOrdersError";
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }
}

interface OrderFile {
  id: string;
  orderLineId?: string;
  fileName: string;
  fileUrl: string;
  copies: number;
  color: string;
  paperType: string | null;
  pageCount: number | null;
}

interface OrderComment {
  id: string;
  text: string;
  createdAt: string;
  /** ISO timestamp set by PATCH /api/orders/[id]/comments/[commentId]; null for never-edited messages. */
  editedAt: string | null;
  userName: string;
  userRole: string;
  isOwn: boolean;
}

interface Order {
  id: string;
  orderNumber: number;
  phone: string;
  status: string;
  notes: string | null;
  issueReason: string | null;
  assignedTo: string | null;
  assignedToName: string | null;
  createdBy: string | null;
  createdByName: string | null;
  sentToWorkshopBy: string | null;
  sentToWorkshopByName: string | null;
  clientName: string | null;
  clientId: string | null;
  productType: string;
  mugLayoutData: Record<string, unknown> | null;
  mugProductSnapshot: Record<string, unknown> | null;
  notebookLayoutData: Record<string, unknown> | null;
  notebookProductSnapshot: Record<string, unknown> | null;
  approvalFeedback: string | null;
  isWorkshop: boolean;
  isPrio: boolean;
  price: number | null;
  isPaid: boolean;
  publicToken: string;
  expiresAt: string;
  createdAt: string;
  needsProcurement?: boolean;
  procurementMeta?: Record<string, unknown> | null;
  /** Last dealer edit from the cabinet (ISO): «Изменён дилером …» marker. */
  dealerEditedAt?: string | null;
  /** The order's client is a dealer (`StudioCustomer.isDealer`): «Дилер» chip next to the number. */
  isDealerOrder?: boolean;
  /**
   * «Без цены» rules apply while `price` is empty (a dealer's or a staff goods order,
   * `orderPriceGuard.ts`): chip, no print / hand-over / «оплачен» until priced.
   */
  priceGuarded?: boolean;
  /** «срочно по заявке дилера · +50 лей» (null = no dealer request). */
  dealerUrgency?: { feeMdl: number; waived: boolean } | null;
  /** "studio" | "shop" (storefront checkout); absent on stale payloads. */
  source?: string;
  /** Storefront online payment: unpaid | pending | paid | failed | refunded. */
  paymentStatus?: string;
  /** Storefront payment provider: "test" marks a test order (fake payment). */
  paymentProvider?: string | null;
  /** Provider payment reference; Paynet: `paynet:<Paynet order>:<payment id>`. */
  paymentRef?: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  deliveryMethod?: string | null;
  deliveryCity?: string | null;
  deliveryAddress?: string | null;
  deliveryNote?: string | null;
  deliveryPriceMdl?: number | null;
  /** Storefront promo code and its discount (already off `price`). */
  promoCode?: string | null;
  promoDiscountMdl?: number | null;
  trackingNumber?: string | null;
  shippedAt?: string | null;
  files: OrderFile[];
  commentCount: number;
  unreadCommentCount: number;
  /** Red «@» chip: the reader has an unseen mention in this order's comments. */
  hasUnseenMention?: boolean;
  /** Staff discussion per order line: «Ветка · 3» / «Решено» chips on line cards. */
  lineThreads?: Record<string, { count: number; resolved: boolean }>;
  /** Total messages in the separate client-facing channel. */
  clientMessageCount: number;
  /** Client (customer-authored) messages unread by the current staff user. */
  unreadClientMessageCount: number;
  comments: OrderComment[];
  /**
   * Issued-invoice line items pointing at this order. Drives the
   * "Cont N" badge in the admin orders table. Always present on
   * server payloads built by `fetchOrdersData` /
   * `fetchWorkshopSidebarData`; defaults to `[]` defensively for any
   * stale RSC cache from a pre-rollout build.
   */
  invoiceLinks?: Array<{
    id: string;
    invoice: { id: string; number: string | null };
  }>;
  orderLines?: Array<{
    id: string;
    sortOrder: number;
    productType: string;
    mugLayoutData?: Record<string, unknown> | null;
    notebookLayoutData?: Record<string, unknown> | null;
    mugProductSnapshot: Record<string, unknown> | null;
    notebookProductSnapshot: Record<string, unknown> | null;
    largeFormatLineData?: unknown;
    businessCardLineData?: unknown;
    shopLineData?: unknown;
    /** «Другое изделие» (`OrderLine.customItemData`). */
    customItemData?: unknown;
    /** Sublimation / UV stock item: storage key of its photo on the stock card (`fillStockLinePhotoKeys`). */
    stockItemPhotoKey?: string | null;
    /** `OrderLine.productionStatus` (WAITING / NEEDS_LAYOUT / PRINTING / DONE). */
    productionStatus?: string;
    /** «Нужен макет» details (only while `productionStatus` is NEEDS_LAYOUT). */
    layoutIssueReason?: string | null;
    layoutIssueNote?: string | null;
    layoutIssueAt?: string | null;
    /** Last fix of a flagged line (ISO): «✓ Макет исправлен». */
    layoutFixedAt?: string | null;
    /** Step 4: the owner replaced the file of the waiting line (ISO) + who ("dealer" | "client"). */
    ownerReplacedAt?: string | null;
    ownerReplacedRole?: string | null;
    files: OrderFile[];
  }>;
}

/** A live order with a «Нужен макет» line (`layoutIssueOrders` of `/api/orders`). */
export interface LayoutIssueOrderSummary {
  id: string;
  orderNumber: number;
  lineCount: number;
  since: string | null;
}

/** Store key of a boolean list filter → its localStorage key. */
const FILTER_STORAGE_KEYS = {
  hideDelivered: "admin-filter-in-progress",
  needsProcurementOnly: "admin-filter-procurement",
  needsLayoutOnly: "admin-filter-needs-layout",
  noPriceOnly: "admin-filter-no-price",
} as const;

export type OrdersBoolFilter = keyof typeof FILTER_STORAGE_KEYS;

/** «Кто создал» (`createdBy` param) and «Клиент / дилер» (`client` param + its label). */
const CREATED_BY_STORAGE_KEY = "admin-filter-created-by";
const CLIENT_STORAGE_KEY = "admin-filter-client";
const CLIENT_LABEL_STORAGE_KEY = "admin-filter-client-label";
/** «Ещё фильтры» (type / urgency / payment / delivery / «Передал в цех») as one JSON value. */
const EXTRA_FILTERS_STORAGE_KEY = "admin-filter-extra";
/** Old «Мои заказы» checkbox: migrated once to `createdBy = "mine"`. */
const LEGACY_ONLY_MINE_STORAGE_KEY = "admin-filter-mine";

function persistString(key: string, value: string): void {
  if (value) localStorage.setItem(key, value);
  else localStorage.removeItem(key);
}

function persistExtraFilters(extra: OrderExtraFilters): void {
  if (orderExtraFiltersKey(extra) === orderExtraFiltersKey(EMPTY_ORDER_EXTRA_FILTERS)) {
    localStorage.removeItem(EXTRA_FILTERS_STORAGE_KEY);
  } else {
    localStorage.setItem(EXTRA_FILTERS_STORAGE_KEY, JSON.stringify(extra));
  }
}

/** Query string of `GET /api/orders/workshop-sidebar` for the current filters. */
export function workshopSidebarQuery(s: {
  search: string;
  createdBy: string;
  client: string;
  needsProcurementOnly: boolean;
  statuses: readonly string[];
  dateFrom: string;
  dateTo: string;
  extra: OrderExtraFilters;
}): string {
  const params = new URLSearchParams();
  if (s.search) params.set("search", s.search);
  if (s.createdBy) params.set("createdBy", s.createdBy);
  if (s.client) params.set("client", s.client);
  if (s.needsProcurementOnly) params.set("needsProcurement", "true");
  if (s.statuses.length > 0) params.set("statuses", s.statuses.join(","));
  if (s.dateFrom) params.set("dateFrom", s.dateFrom);
  if (s.dateTo) params.set("dateTo", s.dateTo);
  setOrderExtraFilterParams(params, s.extra);
  return params.toString();
}

/**
 * Query string of `GET /api/orders/search-hidden-count`, or null when there is
 * nothing to count (no search, or no filter on).
 */
export function searchHiddenCountQuery(s: {
  search: string;
  createdBy: string;
  client: string;
  hideDelivered: boolean;
  needsProcurementOnly: boolean;
  needsLayoutOnly: boolean;
  noPriceOnly: boolean;
  statuses: readonly string[];
  dateFrom: string;
  dateTo: string;
  extra: OrderExtraFilters;
}): string | null {
  const search = s.search.trim();
  if (!search) return null;
  const params = new URLSearchParams();
  params.set("search", search);
  if (s.createdBy) params.set("createdBy", s.createdBy);
  if (s.client) params.set("client", s.client);
  if (s.hideDelivered) params.set("hideDelivered", "true");
  if (s.needsProcurementOnly) params.set("needsProcurement", "true");
  if (s.needsLayoutOnly) params.set("needsLayout", "true");
  if (s.noPriceOnly) params.set("noPrice", "true");
  if (s.statuses.length > 0) params.set("statuses", s.statuses.join(","));
  if (s.dateFrom) params.set("dateFrom", s.dateFrom);
  if (s.dateTo) params.set("dateTo", s.dateTo);
  setOrderExtraFilterParams(params, s.extra);
  return [...params.keys()].length > 1 ? params.toString() : null;
}

function layoutIssueOrdersKey(list: readonly LayoutIssueOrderSummary[]): string {
  return list.map((o) => `${o.id}:${o.lineCount}:${o.since ?? ""}`).join("|");
}

interface OrdersState {
  orders: Order[];
  workshopOrders: Order[];
  loading: boolean;
  /** Search request in flight; the current rows stay rendered meanwhile. */
  searching: boolean;
  error: string | null;

  page: number;
  pageSize: OrderPageSize;
  totalPages: number;
  totalCount: number;
  /** `totalCount` is a lower bound («1000+», see `fetchOrdersData`). */
  totalCountCapped: boolean;
  /** The search named this order's number: shown first, filters ignored (`orderSearchScope`). */
  pinnedOrderId: string | null;
  /** Search matches the filters hide (0 = none, or no search / no filter). */
  hiddenByFilters: number;
  /** `searchHiddenCountQuery` the `hiddenByFilters` value answers (null = none asked). */
  hiddenByFiltersQuery: string | null;

  search: string;
  /** «Кто создал»: "" (все) | mine | dealers | shop | guests | <staff user id>. */
  createdBy: string;
  /** «Клиент / дилер»: "" (все) | dealers | <client id>. */
  client: string;
  /** Display label of a specific `client` (chips / trigger), "" when unknown. */
  clientLabel: string;
  /** The picked client could not be loaded (deleted / no access): show «Клиент не найден». */
  clientLabelMissing: boolean;
  hideDelivered: boolean;
  needsProcurementOnly: boolean;
  /** Only orders with a «Нужен макет» line (`needsLayout=true`). */
  needsLayoutOnly: boolean;
  /** «Без цены»: only dealer orders the studio has not priced yet (`noPrice=true`). */
  noPriceOnly: boolean;
  statuses: OrderStatus[];
  dateFrom: string;
  dateTo: string;
  /** «Ещё фильтры»: type / urgency / payment / delivery / «Передал в цех». */
  extra: OrderExtraFilters;
  procurementTodayCount: number;
  /** Every live order with a «Нужен макет» line (ignores the filters): banner + nav badge. */
  layoutIssueOrders: LayoutIssueOrderSummary[];
  lastFetchKey: string | null;
  lastFetchedAt: number;
  includeWorkshopOrders: boolean;

  hydrate: (data: {
    orders: Order[];
    workshopOrders?: Order[];
    page: number;
    totalPages: number;
    totalCount: number;
    totalCountCapped?: boolean;
    pinnedOrderId?: string;
    procurementTodayCount?: number;
  }) => void;
  fetchOrders: (
    isPolling?: boolean,
    options?: { replaceList?: boolean },
  ) => Promise<{ id: string; name: string; role: string } | null>;
  /** Resolves `false` when the sidebar could not be loaded (callers may ignore it). */
  fetchWorkshopSidebar: () => Promise<boolean>;
  setPage: (page: number) => void;
  setPageSize: (size: OrderPageSize) => void;
  setSearch: (search: string) => void;
  /** Re-asks `hiddenByFilters` when the search / filters changed since the last answer. */
  refreshSearchHiddenCount: () => Promise<void>;
  setFilter: (key: OrdersBoolFilter, value: boolean) => void;
  setStatusFilter: (statuses: OrderStatus[]) => void;
  setDateFilter: (dateFrom: string, dateTo: string) => void;
  setCreatedByFilter: (createdBy: string) => void;
  setClientFilter: (client: string, label?: string) => void;
  /** Changes some «Ещё фильтры» (validated), page 1, one refetch. */
  setExtraFilter: (patch: Partial<OrderExtraFilters>) => void;
  /** Label lookup for the active `client` failed: show the «not found» fallback. */
  markClientLabelMissing: (client: string) => void;
  /** Every filter back to its default (the search box keeps its text), one refetch. */
  resetFilters: () => void;
  /**
   * Filters read from the page URL (they win over localStorage). Persists them
   * and does NOT fetch — the caller decides. Returns whether anything changed.
   */
  applyUrlFilters: (filters: Omit<OrdersUrlFilters, "search">) => boolean;
  setIncludeWorkshopOrders: (value: boolean) => void;
  /** With `status`: the outcome for the «Нужен макет» notice (`orderStatusWriteNotice`); null on a network error. */
  updateOrder: (id: string, data: UpdateOrderInput) => Promise<OrderStatusWriteOutcome | null>;
  deleteOrder: (id: string) => Promise<void>;
  createAdminOrder: (data: CreateAdminOrderInput) => Promise<void>;
  markAllCommentsRead: () => Promise<void>;
}

export const useOrdersStore = create<OrdersState>((set, get) => {
  let fetchGen = 0;
  let inFlight:
    | {
        key: string;
        controller: AbortController;
        promise: Promise<{ id: string; name: string; role: string } | null>;
      }
    | null = null;
  /** ЦЕХ request on its way: the same query asked again meanwhile shares it. */
  let sidebarInFlight: { query: string; promise: Promise<boolean> } | null = null;
  const buildFetchKey = (params: {
    page: number;
    pageSize: number;
    search: string;
    createdBy: string;
    client: string;
    hideDelivered: boolean;
    needsProcurementOnly: boolean;
    needsLayoutOnly: boolean;
    noPriceOnly: boolean;
    statuses: OrderStatus[];
    dateFrom: string;
    dateTo: string;
    extra: OrderExtraFilters;
    includeWorkshopOrders: boolean;
  }): string =>
    [
      params.page,
      params.pageSize,
      params.search,
      params.createdBy,
      params.client,
      params.hideDelivered ? 1 : 0,
      params.needsProcurementOnly ? 1 : 0,
      params.needsLayoutOnly ? 1 : 0,
      params.noPriceOnly ? 1 : 0,
      params.statuses.join(","),
      params.dateFrom,
      params.dateTo,
      orderExtraFiltersKey(params.extra),
      params.includeWorkshopOrders ? 1 : 0,
    ].join("|");

  const initBool = (key: string): boolean =>
    typeof window !== "undefined" && localStorage.getItem(key) === "true";

  const initJson = <T>(key: string, fallback: T): T => {
    if (typeof window === "undefined") return fallback;
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch { return fallback; }
  };

  const initString = (key: string): string =>
    typeof window !== "undefined" ? (localStorage.getItem(key) ?? "") : "";

  const initPageSize = (): OrderPageSize =>
    typeof window !== "undefined"
      ? normalizeOrderPageLimit(localStorage.getItem("admin-orders-page-size"))
      : DEFAULT_ORDER_PAGE_SIZE;

  const validStatusSet = new Set<string>(ORDER_STATUSES);

  /** Saved «Кто создал»; the old «Мои заказы» checkbox becomes «Мои» once. */
  const initCreatedBy = (): string => {
    if (typeof window === "undefined") return "";
    const saved = normalizeCreatedByParam(localStorage.getItem(CREATED_BY_STORAGE_KEY));
    if (saved) return saved;
    if (localStorage.getItem(LEGACY_ONLY_MINE_STORAGE_KEY) === "true") {
      localStorage.setItem(CREATED_BY_STORAGE_KEY, "mine");
      localStorage.removeItem(LEGACY_ONLY_MINE_STORAGE_KEY);
      return "mine";
    }
    return "";
  };
  const initClient = (): string =>
    typeof window !== "undefined"
      ? normalizeClientParam(localStorage.getItem(CLIENT_STORAGE_KEY))
      : "";

  const initExtraFilters = (): OrderExtraFilters =>
    normalizeOrderExtraFilters(initJson<unknown>(EXTRA_FILTERS_STORAGE_KEY, null));

  const initStatusesFilter = (): OrderStatus[] => {
    const parsed = initJson<OrderStatus[]>("admin-filter-statuses", []);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s): s is OrderStatus => validStatusSet.has(s));
  };

  return {
    orders: [],
    workshopOrders: [],
    loading: true,
    searching: false,
    error: null,
    page: 1,
    pageSize: initPageSize(),
    totalPages: 1,
    totalCount: 0,
    totalCountCapped: false,
    pinnedOrderId: null,
    hiddenByFilters: 0,
    hiddenByFiltersQuery: null,
    search: "",
    createdBy: initCreatedBy(),
    client: initClient(),
    clientLabel: initString(CLIENT_LABEL_STORAGE_KEY),
    clientLabelMissing: false,
    hideDelivered: initBool("admin-filter-in-progress"),
    needsProcurementOnly: initBool(FILTER_STORAGE_KEYS.needsProcurementOnly),
    needsLayoutOnly: initBool(FILTER_STORAGE_KEYS.needsLayoutOnly),
    noPriceOnly: initBool(FILTER_STORAGE_KEYS.noPriceOnly),
    statuses: initStatusesFilter(),
    dateFrom: initString("admin-filter-date-from"),
    dateTo: initString("admin-filter-date-to"),
    extra: initExtraFilters(),
    procurementTodayCount: 0,
    layoutIssueOrders: [],
    lastFetchKey: null,
    lastFetchedAt: 0,
    includeWorkshopOrders: true,

    hydrate: (data) => {
      set({
        orders: data.orders,
        workshopOrders: data.workshopOrders ?? [],
        page: data.page,
        totalPages: data.totalPages,
        totalCount: data.totalCount,
        totalCountCapped: data.totalCountCapped === true,
        pinnedOrderId: data.pinnedOrderId ?? null,
        procurementTodayCount: data.procurementTodayCount ?? 0,
        lastFetchedAt: Date.now(),
        loading: false,
        error: null,
      });
    },

    fetchOrders: async (isPolling = false, options?: { replaceList?: boolean }) => {
      const replaceList = options?.replaceList === true;

      const {
        page,
        pageSize,
        search,
        createdBy,
        client,
        hideDelivered,
        needsProcurementOnly,
        needsLayoutOnly,
        noPriceOnly,
        statuses,
        dateFrom,
        dateTo,
        extra,
        includeWorkshopOrders,
      } = get();
      const requestKey = buildFetchKey({
        page,
        pageSize,
        search,
        createdBy,
        client,
        hideDelivered,
        needsProcurementOnly,
        needsLayoutOnly,
        noPriceOnly,
        statuses,
        dateFrom,
        dateTo,
        extra,
        includeWorkshopOrders,
      });

      if (inFlight && inFlight.key === requestKey) {
        if (isPolling) return inFlight.promise;
        const joinedGen = fetchGen;
        return inFlight.promise.finally(() => {
          if (fetchGen === joinedGen && get().searching) set({ searching: false });
        });
      }

      if (!isPolling) {
        fetchGen++;
      }
      const gen = fetchGen;

      if (!isPolling && inFlight) {
        inFlight.controller.abort();
        inFlight = null;
      }

      const controller = new AbortController();

      if (!isPolling) {
        set({
          ...(replaceList ? { loading: true } : {}),
          error: null,
        });
      }
      let inFlightEntry: {
        key: string;
        controller: AbortController;
        promise: Promise<{ id: string; name: string; role: string } | null>;
      } | null = null;

      const requestPromise: Promise<{ id: string; name: string; role: string } | null> = (async () => {
        try {
          const params = new URLSearchParams();
          params.set("page", String(page));
          params.set("limit", String(pageSize));
          if (search) params.set("search", search);
          if (createdBy) params.set("createdBy", createdBy);
          if (client) params.set("client", client);
          if (hideDelivered) params.set("hideDelivered", "true");
          if (needsProcurementOnly) params.set("needsProcurement", "true");
          if (needsLayoutOnly) params.set("needsLayout", "true");
          if (noPriceOnly) params.set("noPrice", "true");
          if (statuses.length > 0) params.set("statuses", statuses.join(","));
          if (dateFrom) params.set("dateFrom", dateFrom);
          if (dateTo) params.set("dateTo", dateTo);
          setOrderExtraFilterParams(params, extra);
          // Workshop sidebar is fetched separately via /api/orders/workshop-sidebar
          // on its own polling cadence — do not pay for it on every main-list refresh.
          params.set("includeWorkshop", "false");

          const res = await fetch(`/api/orders?${params}`, { signal: controller.signal });
          if (!res.ok) {
            throw new FetchOrdersError(
              `Failed to fetch orders (${res.status})`,
              res.status,
            );
          }

          if (fetchGen !== gen) return null;

          const data = await res.json();

          if (
            data.orders.length === 0 &&
            data.totalCount > 0 &&
            data.page > data.totalPages
          ) {
            set({ page: data.totalPages });
            return get().fetchOrders(false, { replaceList: true });
          }

          const prev = get();

          const ordersChanged =
            prev.orders.length !== data.orders.length ||
            orderPollFingerprint(prev.orders) !== orderPollFingerprint(data.orders);
          const nextProcurement =
            typeof data.procurementTodayCount === "number" ? data.procurementTodayCount : 0;
          const nextLayoutIssues: LayoutIssueOrderSummary[] = Array.isArray(data.layoutIssueOrders)
            ? data.layoutIssueOrders
            : [];
          const nextPinnedOrderId: string | null =
            typeof data.pinnedOrderId === "string" ? data.pinnedOrderId : null;
          const metaChanged =
            prev.totalCount !== data.totalCount ||
            prev.pinnedOrderId !== nextPinnedOrderId ||
            prev.totalPages !== data.totalPages ||
            prev.totalCountCapped !== (data.totalCountCapped === true) ||
            prev.procurementTodayCount !== nextProcurement ||
            layoutIssueOrdersKey(prev.layoutIssueOrders) !== layoutIssueOrdersKey(nextLayoutIssues);

          if (ordersChanged || metaChanged) {
            const update: Partial<OrdersState> = {
              orders: data.orders,
              page: data.page,
              totalPages: data.totalPages,
              totalCount: data.totalCount,
              totalCountCapped: data.totalCountCapped === true,
              pinnedOrderId: nextPinnedOrderId,
              procurementTodayCount: nextProcurement,
              layoutIssueOrders: nextLayoutIssues,
              lastFetchKey: requestKey,
              lastFetchedAt: Date.now(),
              loading: false,
              error: null,
            };
            if (isPolling) {
              startTransition(() => set(update as OrdersState));
            } else {
              set(update as OrdersState);
            }
          } else if (!isPolling) {
            set({
              loading: false,
              lastFetchKey: requestKey,
              lastFetchedAt: Date.now(),
            });
          }

          // «Ещё N … скрыты фильтрами»: asked after the list, on a search / filter change only.
          if (!isPolling) void get().refreshSearchHiddenCount();
          return data.currentUser ?? null;
        } catch (err) {
          if (err instanceof Error && err.name === "AbortError") {
            return null;
          }
          if (fetchGen !== gen) return null;
          if (!isPolling) {
            set({
              error: err instanceof Error ? err.message : "Unknown error",
              loading: false,
            });
          }
          throw err;
        } finally {
          if (inFlight === inFlightEntry) {
            inFlight = null;
          }
          if (!isPolling && fetchGen === gen && get().searching) {
            set({ searching: false });
          }
        }
      })();

      inFlightEntry = { key: requestKey, controller, promise: requestPromise };
      inFlight = inFlightEntry;
      return requestPromise;
    },

    fetchWorkshopSidebar: async () => {
      if (!get().includeWorkshopOrders) return true;
      const query = workshopSidebarQuery(get());
      // A page opened with filters in the URL asks twice in one tick (before and
      // after they are applied): one request, not two identical ones.
      if (sidebarInFlight?.query === query) return sidebarInFlight.promise;
      const promise = (async () => {
        try {
          const res = await fetch(`/api/orders/workshop-sidebar?${query}`);
          if (!res.ok) return false;
          const data = (await res.json()) as { workshopOrders: Order[] };
          if (!Array.isArray(data.workshopOrders)) return false;
          // Filters changed while this request was in flight (fast switching): an older,
          // slower answer must not overwrite the panel the newer request already filled.
          if (!get().includeWorkshopOrders || workshopSidebarQuery(get()) !== query) return true;

          const prev = get();
          if (
            prev.workshopOrders.length !== data.workshopOrders.length ||
            orderPollFingerprint(prev.workshopOrders) !== orderPollFingerprint(data.workshopOrders)
          ) {
            startTransition(() => set({ workshopOrders: data.workshopOrders }));
          }
          return true;
        } catch {
          // sidebar is best-effort; polling callers ignore the result
          return false;
        }
      })();
      const entry = { query, promise };
      sidebarInFlight = entry;
      try {
        return await promise;
      } finally {
        if (sidebarInFlight === entry) sidebarInFlight = null;
      }
    },

    setPage: (page: number) => {
      set({ page });
      get().fetchOrders(false, { replaceList: true });
    },

    setPageSize: (size: OrderPageSize) => {
      const next = normalizeOrderPageLimit(size);
      if (get().pageSize === next) return;
      set({ pageSize: next, page: 1 });
      localStorage.setItem("admin-orders-page-size", String(next));
      get().fetchOrders(false, { replaceList: true });
    },

    refreshSearchHiddenCount: async () => {
      const query = searchHiddenCountQuery(get());
      if (query === get().hiddenByFiltersQuery) return;
      // A stale hint (other search / filters) must not stay while the new count loads.
      set({ hiddenByFilters: 0, hiddenByFiltersQuery: query });
      if (query == null) return;
      try {
        const res = await fetch(`/api/orders/search-hidden-count?${query}`);
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { hiddenByFilters?: unknown };
        if (get().hiddenByFiltersQuery !== query) return;
        set({ hiddenByFilters: typeof data.hiddenByFilters === "number" ? data.hiddenByFilters : 0 });
      } catch {
        // Best-effort hint: ask again on the next search / filter change.
        if (get().hiddenByFiltersQuery === query) set({ hiddenByFiltersQuery: null });
      }
    },

    setSearch: (search: string) => {
      if (search === get().search) return;
      // No `replaceList`: swapping the whole table for a spinner mid-typing
      // made the search input lose focus and drop keystrokes.
      set({ search, page: 1, searching: true });
      get().fetchOrders(false);
    },

    setFilter: (key: OrdersBoolFilter, value: boolean) => {
      if (get()[key] === value) return;
      set({ [key]: value, page: 1 });
      localStorage.setItem(FILTER_STORAGE_KEYS[key], String(value));
      get().fetchOrders(false, { replaceList: true });
    },

    setStatusFilter: (statuses: OrderStatus[]) => {
      set({ statuses, page: 1 });
      localStorage.setItem("admin-filter-statuses", JSON.stringify(statuses));
      get().fetchOrders(false, { replaceList: true });
    },

    setDateFilter: (dateFrom: string, dateTo: string) => {
      set({ dateFrom, dateTo, page: 1 });
      if (dateFrom) localStorage.setItem("admin-filter-date-from", dateFrom);
      else localStorage.removeItem("admin-filter-date-from");
      if (dateTo) localStorage.setItem("admin-filter-date-to", dateTo);
      else localStorage.removeItem("admin-filter-date-to");
      get().fetchOrders(false, { replaceList: true });
    },

    setCreatedByFilter: (raw: string) => {
      const createdBy = normalizeCreatedByParam(raw);
      if (get().createdBy === createdBy) return;
      set({ createdBy, page: 1 });
      persistString(CREATED_BY_STORAGE_KEY, createdBy);
      get().fetchOrders(false, { replaceList: true });
    },

    setClientFilter: (raw: string, label = "") => {
      const client = normalizeClientParam(raw);
      const clientLabel = client && client !== "dealers" ? label : "";
      if (get().client === client) {
        if (clientLabel && get().clientLabel !== clientLabel) {
          set({ clientLabel, clientLabelMissing: false });
          persistString(CLIENT_LABEL_STORAGE_KEY, clientLabel);
        }
        return;
      }
      set({ client, clientLabel, clientLabelMissing: false, page: 1 });
      persistString(CLIENT_STORAGE_KEY, client);
      persistString(CLIENT_LABEL_STORAGE_KEY, clientLabel);
      get().fetchOrders(false, { replaceList: true });
    },

    setExtraFilter: (patch) => {
      const cur = get().extra;
      const extra = normalizeOrderExtraFilters({ ...cur, ...patch });
      if (orderExtraFiltersKey(extra) === orderExtraFiltersKey(cur)) return;
      set({ extra, page: 1 });
      persistExtraFilters(extra);
      get().fetchOrders(false, { replaceList: true });
    },

    markClientLabelMissing: (client: string) => {
      if (get().client === client && !get().clientLabel) set({ clientLabelMissing: true });
    },

    resetFilters: () => {
      get().applyUrlFilters({
        statuses: [],
        dateFrom: "",
        dateTo: "",
        createdBy: "",
        client: "",
        hideDelivered: false,
        needsProcurementOnly: false,
        needsLayoutOnly: false,
        noPriceOnly: false,
        extra: EMPTY_ORDER_EXTRA_FILTERS,
      });
      set({ page: 1 });
      get().fetchOrders(false, { replaceList: true });
    },

    applyUrlFilters: (f) => {
      const cur = get();
      const changed =
        cur.statuses.join(",") !== f.statuses.join(",") ||
        cur.dateFrom !== f.dateFrom ||
        cur.dateTo !== f.dateTo ||
        cur.createdBy !== f.createdBy ||
        cur.client !== f.client ||
        cur.hideDelivered !== f.hideDelivered ||
        cur.needsProcurementOnly !== f.needsProcurementOnly ||
        cur.needsLayoutOnly !== f.needsLayoutOnly ||
        cur.noPriceOnly !== f.noPriceOnly ||
        orderExtraFiltersKey(cur.extra) !== orderExtraFiltersKey(f.extra);
      if (!changed) return false;
      const clientLabel = f.client && f.client === cur.client ? cur.clientLabel : "";
      const clientLabelMissing = f.client === cur.client && cur.clientLabelMissing;
      set({ ...f, clientLabel, clientLabelMissing, page: 1 });
      localStorage.setItem("admin-filter-statuses", JSON.stringify(f.statuses));
      persistString("admin-filter-date-from", f.dateFrom);
      persistString("admin-filter-date-to", f.dateTo);
      persistString(CREATED_BY_STORAGE_KEY, f.createdBy);
      persistString(CLIENT_STORAGE_KEY, f.client);
      persistString(CLIENT_LABEL_STORAGE_KEY, clientLabel);
      persistExtraFilters(f.extra);
      for (const key of Object.keys(FILTER_STORAGE_KEYS) as OrdersBoolFilter[]) {
        localStorage.setItem(FILTER_STORAGE_KEYS[key], String(f[key]));
      }
      return true;
    },

    setIncludeWorkshopOrders: (value: boolean) => {
      if (get().includeWorkshopOrders === value) return;
      set({
        includeWorkshopOrders: value,
        ...(value ? {} : { workshopOrders: [] }),
      });
      if (value) {
        // Turned on by hand: an empty sidebar must not look like "no workshop orders".
        void get()
          .fetchWorkshopSidebar()
          .then((ok) => {
            if (!ok) showRefetchFailedToast();
          });
      }
    },

    updateOrder: async (id: string, data: UpdateOrderInput) => {
      try {
        const res = await fetch(`/api/orders/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        const outcome = await readOrderStatusWriteResponse(res);
        // Refused because a line waits for a layout: the caller shows why.
        if (outcome.kind === "linesNeedLayout") return outcome;
        if (outcome.kind === "error") throw new Error("Failed to update order");
        await get().fetchOrders(true);
        return outcome;
      } catch (err) {
        set({
          error: err instanceof Error ? err.message : "Unknown error",
        });
        return null;
      }
    },

    deleteOrder: async (id: string) => {
      const res = await fetch(`/api/orders/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete order");
      await get().fetchOrders(true);
    },

    markAllCommentsRead: async () => {
      const { orders, workshopOrders } = get();
      const unreadIds = [
        ...orders.filter((o) => o.unreadCommentCount > 0 || o.unreadClientMessageCount > 0),
        ...workshopOrders.filter((o) => o.unreadCommentCount > 0 || o.unreadClientMessageCount > 0),
      ]
        .map((o) => o.id)
        .filter((id, i, arr) => arr.indexOf(id) === i);

      if (unreadIds.length === 0) return;

      // Optimistic update — zero out badges immediately so the UI feels instant.
      const zero = (list: Order[]): Order[] =>
        list.map((o) =>
          o.unreadCommentCount > 0 || o.unreadClientMessageCount > 0
            ? { ...o, unreadCommentCount: 0, unreadClientMessageCount: 0 }
            : o,
        );
      set((s) => ({ orders: zero(s.orders), workshopOrders: zero(s.workshopOrders) }));

      try {
        await fetch("/api/orders/mark-all-read", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderIds: unreadIds }),
        });
      } catch {
        // Background failure: the next poll will re-sync the correct counts.
      }
    },

    createAdminOrder: async (data: CreateAdminOrderInput) => {
      await sendOrder("/api/admin/orders", data).catch((err: unknown) => {
        const artwork = err instanceof OrderSendError ? artworkProblemOf(err.body) : null;
        if (artwork) throw new ArtworkSizeError(artwork);
        // The wizard words the server's reason by its `error`.
        throw err instanceof OrderSendError && err.kind === "rejected" ? new Error(err.body.error ?? "Failed to create order") : err;
      });
      // The order is placed: a list that did not reload is no failure of it.
      set({ page: 1 });
      await get()
        .fetchOrders(false, { replaceList: true })
        .catch((err: unknown) => console.error("[createAdminOrder] list reload failed:", err));
    },
  };
});
