/**
 * «Ещё фильтры» of the admin orders list (stage 2): product type, urgency,
 * payment, delivery and «Передал в цех». Param parsing shared by the API
 * routes, the store and the page URL. No Prisma here, so the browser bundle
 * can import it; the SQL lives in `orderExtraFilterSql.ts`.
 *
 * Params (the same names in `/api/orders`, `/api/orders/workshop-sidebar`
 * and the page URL):
 * - `types`    — comma list of {@link ORDER_TYPE_FILTER_VALUES};
 * - `urgent`   — `1` / `true` = only urgent orders (🔥);
 * - `paid`     — `paid` | `unpaid`;
 * - `delivery` — `pickup` | `courier_chisinau` | `courier_moldova`;
 * - `lab`      — photo lab: {@link ORDER_LAB_FILTER_VALUES};
 * - `sentBy`   — `mine` | <staff user uuid>.
 * Unknown values are ignored (= no filter).
 */
import { isUuid } from "./orderOwnerFilterParams";
import { ORDER_LINE_PRODUCT_TYPES } from "./validations";

/**
 * «Тип продукции» options: every order line product type, with UV split the
 * way the workshop board splits it — `uv_print` = direct UV only, `uv_dtf` =
 * UV-DTF stickers (UV lines with technique «transfer» / sticker source).
 */
export const ORDER_TYPE_FILTER_VALUES = [
  ...ORDER_LINE_PRODUCT_TYPES.filter((t) => t !== "uv_print"),
  "uv_print",
  "uv_dtf",
] as const;
export type OrderTypeFilterValue = (typeof ORDER_TYPE_FILTER_VALUES)[number];

export const ORDER_PAID_FILTER_VALUES = ["paid", "unpaid"] as const;
export type OrderPaidFilter = (typeof ORDER_PAID_FILTER_VALUES)[number];

export const ORDER_DELIVERY_FILTER_VALUES = ["pickup", "courier_chisinau", "courier_moldova"] as const;
export type OrderDeliveryFilter = (typeof ORDER_DELIVERY_FILTER_VALUES)[number];

/** «Лаборатория»: photos not handed over, queued, at the lab, everything else done. */
export const ORDER_LAB_FILTER_VALUES = ["not_handed", "queued", "at_lab", "waiting"] as const;
export type OrderLabFilter = (typeof ORDER_LAB_FILTER_VALUES)[number];

export interface OrderExtraFilters {
  /** Sorted in {@link ORDER_TYPE_FILTER_VALUES} order, no duplicates; [] = all. */
  types: OrderTypeFilterValue[];
  urgent: boolean;
  paid: "" | OrderPaidFilter;
  delivery: "" | OrderDeliveryFilter;
  lab: "" | OrderLabFilter;
  /** "" | "mine" | <staff user uuid, lower case>. */
  sentBy: string;
}

export const EMPTY_ORDER_EXTRA_FILTERS: OrderExtraFilters = {
  types: [],
  urgent: false,
  paid: "",
  delivery: "",
  lab: "",
  sentBy: "",
};

/** Param names (API + page URL). */
export const ORDER_EXTRA_FILTER_KEYS = {
  types: "types",
  urgent: "urgent",
  paid: "paid",
  delivery: "delivery",
  lab: "lab",
  sentBy: "sentBy",
} as const satisfies Record<keyof OrderExtraFilters, string>;

const TYPE_ORDER = new Map<string, number>(ORDER_TYPE_FILTER_VALUES.map((v, i) => [v, i]));

export function normalizeTypesParam(raw: string | readonly string[] | null | undefined): OrderTypeFilterValue[] {
  const list = typeof raw === "string" ? raw.split(",") : (raw ?? []);
  const out = new Set<OrderTypeFilterValue>();
  for (const v of list) {
    const s = v.trim();
    if (TYPE_ORDER.has(s)) out.add(s as OrderTypeFilterValue);
  }
  return [...out].sort((a, b) => TYPE_ORDER.get(a)! - TYPE_ORDER.get(b)!);
}

export function normalizePaidParam(raw: string | null | undefined): "" | OrderPaidFilter {
  const v = raw?.trim() ?? "";
  return (ORDER_PAID_FILTER_VALUES as readonly string[]).includes(v) ? (v as OrderPaidFilter) : "";
}

export function normalizeDeliveryParam(raw: string | null | undefined): "" | OrderDeliveryFilter {
  const v = raw?.trim() ?? "";
  return (ORDER_DELIVERY_FILTER_VALUES as readonly string[]).includes(v) ? (v as OrderDeliveryFilter) : "";
}

export function normalizeLabParam(raw: string | null | undefined): "" | OrderLabFilter {
  const v = raw?.trim() ?? "";
  return (ORDER_LAB_FILTER_VALUES as readonly string[]).includes(v) ? (v as OrderLabFilter) : "";
}

export function normalizeSentByParam(raw: string | null | undefined): string {
  const v = raw?.trim() ?? "";
  if (v === "mine") return v;
  return isUuid(v) ? v.toLowerCase() : "";
}

export function normalizeUrgentParam(raw: string | boolean | null | undefined): boolean {
  if (typeof raw === "boolean") return raw;
  const v = raw?.trim() ?? "";
  return v === "1" || v === "true";
}

/** Any shape (saved JSON, partial object) → valid filters. */
export function normalizeOrderExtraFilters(raw: unknown): OrderExtraFilters {
  if (!raw || typeof raw !== "object") return EMPTY_ORDER_EXTRA_FILTERS;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    types: normalizeTypesParam(
      Array.isArray(r.types) ? r.types.filter((x): x is string => typeof x === "string") : str(r.types),
    ),
    urgent: r.urgent === true || normalizeUrgentParam(str(r.urgent)),
    paid: normalizePaidParam(str(r.paid)),
    delivery: normalizeDeliveryParam(str(r.delivery)),
    lab: normalizeLabParam(str(r.lab)),
    sentBy: normalizeSentByParam(str(r.sentBy)),
  };
}

/** Filters named by query params (`URLSearchParams` of an API request or the page URL). */
export function orderExtraFiltersFromParams(params: { get(name: string): string | null }): OrderExtraFilters {
  return {
    types: normalizeTypesParam(params.get(ORDER_EXTRA_FILTER_KEYS.types)),
    urgent: normalizeUrgentParam(params.get(ORDER_EXTRA_FILTER_KEYS.urgent)),
    paid: normalizePaidParam(params.get(ORDER_EXTRA_FILTER_KEYS.paid)),
    delivery: normalizeDeliveryParam(params.get(ORDER_EXTRA_FILTER_KEYS.delivery)),
    lab: normalizeLabParam(params.get(ORDER_EXTRA_FILTER_KEYS.lab)),
    sentBy: normalizeSentByParam(params.get(ORDER_EXTRA_FILTER_KEYS.sentBy)),
  };
}

/** Writes the active filters into `params` (defaults omitted). */
export function setOrderExtraFilterParams(params: URLSearchParams, f: OrderExtraFilters): void {
  if (f.types.length > 0) params.set(ORDER_EXTRA_FILTER_KEYS.types, f.types.join(","));
  if (f.urgent) params.set(ORDER_EXTRA_FILTER_KEYS.urgent, "1");
  if (f.paid) params.set(ORDER_EXTRA_FILTER_KEYS.paid, f.paid);
  if (f.delivery) params.set(ORDER_EXTRA_FILTER_KEYS.delivery, f.delivery);
  if (f.lab) params.set(ORDER_EXTRA_FILTER_KEYS.lab, f.lab);
  if (f.sentBy) params.set(ORDER_EXTRA_FILTER_KEYS.sentBy, f.sentBy);
}

/** Number of active «Ещё фильтры» (the badge on the button); several types count once. */
export function countOrderExtraFilters(f: OrderExtraFilters): number {
  return (
    (f.types.length > 0 ? 1 : 0) + (f.urgent ? 1 : 0) + (f.paid ? 1 : 0) + (f.delivery ? 1 : 0) + (f.lab ? 1 : 0) + (f.sentBy ? 1 : 0)
  );
}

/** Stable string of the filters (request keys, change checks). */
export function orderExtraFiltersKey(f: OrderExtraFilters): string {
  return [f.types.join(","), f.urgent ? 1 : 0, f.paid, f.delivery, f.sentBy, f.lab].join("|");
}
