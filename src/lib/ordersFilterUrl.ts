import { normalizeClientParam, normalizeCreatedByParam } from "./orderOwnerFilterParams";
import {
  EMPTY_ORDER_EXTRA_FILTERS,
  ORDER_EXTRA_FILTER_KEYS,
  orderExtraFiltersFromParams,
  setOrderExtraFilterParams,
  type OrderExtraFilters,
} from "./orderExtraFilterParams";
import { ORDER_STATUSES, type OrderStatus } from "./validations";

/**
 * Admin orders filters ⇄ page URL (`/admin/orders?status=NEW&createdBy=dealers…`).
 * The page mirrors its filters into the address bar (history.replaceState,
 * no navigation) so a link or a reload shows the same list; on load the URL
 * wins over the filters saved in localStorage.
 */
export interface OrdersUrlFilters {
  search: string;
  statuses: OrderStatus[];
  dateFrom: string;
  dateTo: string;
  createdBy: string;
  client: string;
  hideDelivered: boolean;
  needsProcurementOnly: boolean;
  needsLayoutOnly: boolean;
  /** «Без цены»: dealer orders not priced yet. */
  noPriceOnly: boolean;
  /** «Ещё фильтры» (`types`, `urgent`, `paid`, `delivery`, `sentBy`). */
  extra: OrderExtraFilters;
}

export const DEFAULT_ORDERS_URL_FILTERS: OrdersUrlFilters = {
  search: "",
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
};

/** Query keys owned by the filters (everything else in the URL is left alone). */
const KEYS = {
  search: "q",
  statuses: "status",
  dateFrom: "from",
  dateTo: "to",
  createdBy: "createdBy",
  client: "client",
  hideDelivered: "hideDelivered",
  needsProcurementOnly: "procurement",
  needsLayoutOnly: "needsLayout",
  noPriceOnly: "noPrice",
} as const satisfies Record<Exclude<keyof OrdersUrlFilters, "extra">, string>;

const EXTRA_KEYS: readonly string[] = Object.values(ORDER_EXTRA_FILTER_KEYS);

/** Old links: `?search=10389` (invoice page) is the same as `?q=10389`. */
const SEARCH_ALIAS = "search";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STATUS_SET = new Set<string>(ORDER_STATUSES);

/** Filter keys other than the search (`q`): when any is present the URL defines all filters. */
const NON_SEARCH_KEYS = [
  ...Object.entries(KEYS)
    .filter(([k]) => k !== "search")
    .map(([, v]) => v),
  ...EXTRA_KEYS,
];

/**
 * Filters named in the URL. `null` when the URL names none besides the search:
 * then the saved (localStorage) filters stay, as before (`?q=` only prefills
 * the search box). Otherwise every filter missing from the URL is off.
 */
export function ordersFiltersFromUrl(params: URLSearchParams): {
  search: string | null;
  filters: Omit<OrdersUrlFilters, "search"> | null;
} {
  const rawSearch = (params.get(KEYS.search) ?? params.get(SEARCH_ALIAS) ?? "").trim();
  const search = rawSearch ? rawSearch : null;
  if (!NON_SEARCH_KEYS.some((k) => params.has(k))) return { search, filters: null };

  const flag = (k: string) => {
    const v = params.get(k);
    return v === "1" || v === "true";
  };
  const date = (k: string) => {
    const v = params.get(k)?.trim() ?? "";
    return DATE_RE.test(v) ? v : "";
  };
  const statuses = (params.get(KEYS.statuses) ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s, i, arr): s is OrderStatus => STATUS_SET.has(s) && arr.indexOf(s) === i);

  return {
    search,
    filters: {
      statuses,
      dateFrom: date(KEYS.dateFrom),
      dateTo: date(KEYS.dateTo),
      createdBy: normalizeCreatedByParam(params.get(KEYS.createdBy)),
      client: normalizeClientParam(params.get(KEYS.client)),
      hideDelivered: flag(KEYS.hideDelivered),
      needsProcurementOnly: flag(KEYS.needsProcurementOnly),
      needsLayoutOnly: flag(KEYS.needsLayoutOnly),
      noPriceOnly: flag(KEYS.noPriceOnly),
      extra: orderExtraFiltersFromParams(params),
    },
  };
}

/**
 * `current` query string with the filter keys rewritten from `filters`
 * (defaults omitted, unrelated keys kept). Returns the new query without `?`.
 */
export function ordersFiltersToQuery(filters: OrdersUrlFilters, current: string): string {
  const params = new URLSearchParams(current);
  for (const key of [...Object.values(KEYS), ...EXTRA_KEYS]) params.delete(key);
  params.delete(SEARCH_ALIAS);
  const search = filters.search.trim();
  if (search) params.set(KEYS.search, search);
  if (filters.statuses.length > 0) params.set(KEYS.statuses, filters.statuses.join(","));
  if (filters.dateFrom) params.set(KEYS.dateFrom, filters.dateFrom);
  if (filters.dateTo) params.set(KEYS.dateTo, filters.dateTo);
  if (filters.createdBy) params.set(KEYS.createdBy, filters.createdBy);
  if (filters.client) params.set(KEYS.client, filters.client);
  if (filters.hideDelivered) params.set(KEYS.hideDelivered, "1");
  if (filters.needsProcurementOnly) params.set(KEYS.needsProcurementOnly, "1");
  if (filters.needsLayoutOnly) params.set(KEYS.needsLayoutOnly, "1");
  if (filters.noPriceOnly) params.set(KEYS.noPriceOnly, "1");
  setOrderExtraFilterParams(params, filters.extra);
  // Commas in `status=NEW,IN_PROGRESS` read better unescaped.
  return params.toString().replace(/%2C/gi, ",");
}
