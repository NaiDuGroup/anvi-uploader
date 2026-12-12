/**
 * Admin «Клиенты» list: query params shared by the page (address bar) and the
 * API (`GET /api/admin/clients`). Pure — no Prisma, safe in the browser.
 *
 * Params: `search`, `debtors=1`, `dealers=1`, `kind=LEGAL|INDIVIDUAL`,
 * `portal=1`, `sort=name|orders|debt|lastOrder|updated`, `dir=asc|desc`,
 * `page`, `limit`. Defaults are left out of the query string.
 */

export const CLIENTS_SORTS = ["updated", "name", "orders", "debt", "lastOrder"] as const;
export type ClientsSort = (typeof CLIENTS_SORTS)[number];
export type ClientsSortDir = "asc" | "desc";
export type ClientsKindFilter = "" | "LEGAL" | "INDIVIDUAL";

export const CLIENTS_PAGE_SIZES = [15, 30, 50, 100] as const;
export type ClientsPageSize = (typeof CLIENTS_PAGE_SIZES)[number];
export const DEFAULT_CLIENTS_PAGE_SIZE: ClientsPageSize = 50;

export interface ClientsListState {
  search: string;
  debtors: boolean;
  dealers: boolean;
  kind: ClientsKindFilter;
  portal: boolean;
  sort: ClientsSort;
  dir: ClientsSortDir;
  page: number;
  limit: ClientsPageSize;
}

export const DEFAULT_CLIENTS_LIST_STATE: ClientsListState = {
  search: "",
  debtors: false,
  dealers: false,
  kind: "",
  portal: false,
  sort: "updated",
  dir: "desc",
  page: 1,
  limit: DEFAULT_CLIENTS_PAGE_SIZE,
};

/** Direction a column starts with when its header is clicked: names A→Z, figures and dates biggest / newest first. */
export function defaultClientsSortDir(sort: ClientsSort): ClientsSortDir {
  return sort === "name" ? "asc" : "desc";
}

/** Header click: the same column flips its direction, another column starts at its default. */
export function nextClientsSort(
  current: { sort: ClientsSort; dir: ClientsSortDir },
  clicked: ClientsSort,
): { sort: ClientsSort; dir: ClientsSortDir } {
  if (current.sort === clicked) return { sort: clicked, dir: current.dir === "asc" ? "desc" : "asc" };
  return { sort: clicked, dir: defaultClientsSortDir(clicked) };
}

export function parseClientsSort(raw: string | null | undefined): ClientsSort {
  return (CLIENTS_SORTS as readonly string[]).includes(raw ?? "") ? (raw as ClientsSort) : "updated";
}

/** `kind=` param in any case (`legal`, `Individual`…) → LEGAL / INDIVIDUAL; anything else = no filter. */
export function parseClientsKind(raw: string | null | undefined): ClientsKindFilter {
  const v = raw?.trim().toUpperCase();
  return v === "LEGAL" || v === "INDIVIDUAL" ? v : "";
}

/**
 * Prisma `contains` / `startsWith` put the value into a LIKE pattern as is on Postgres, so «%» and
 * «_» typed by the user act as wildcards («%» alone matched every client). Escape them and the
 * escape character itself (Postgres LIKE escapes with a backslash by default).
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Address bar / API query → state. Unknown or broken values fall back to the defaults. */
export function parseClientsListParams(params: URLSearchParams): ClientsListState {
  const sort = parseClientsSort(params.get("sort"));
  const rawDir = params.get("dir");
  const dir: ClientsSortDir = rawDir === "asc" || rawDir === "desc" ? rawDir : defaultClientsSortDir(sort);
  const rawPage = parseInt(params.get("page") ?? "", 10);
  const rawLimit = parseInt(params.get("limit") ?? "", 10);
  return {
    search: params.get("search")?.trim() ?? "",
    debtors: params.get("debtors") === "1",
    dealers: params.get("dealers") === "1",
    kind: parseClientsKind(params.get("kind")),
    portal: params.get("portal") === "1",
    sort,
    dir,
    page: Number.isFinite(rawPage) && rawPage > 0 ? Math.min(rawPage, 100_000) : 1,
    limit: (CLIENTS_PAGE_SIZES as readonly number[]).includes(rawLimit)
      ? (rawLimit as ClientsPageSize)
      : DEFAULT_CLIENTS_PAGE_SIZE,
  };
}

/**
 * State → query string (no leading «?»). Only non-default values are written,
 * so the plain list keeps a clean `/admin/clients`. `alwaysLimit` writes the
 * page size even when it is the default (the API call wants it explicit).
 */
export function clientsListQuery(state: ClientsListState, opts: { alwaysLimit?: boolean } = {}): string {
  const p = new URLSearchParams();
  const search = state.search.trim();
  if (search) p.set("search", search);
  if (state.debtors) p.set("debtors", "1");
  if (state.dealers) p.set("dealers", "1");
  if (state.kind) p.set("kind", state.kind);
  if (state.portal) p.set("portal", "1");
  if (state.sort !== "updated") p.set("sort", state.sort);
  if (state.dir !== defaultClientsSortDir(state.sort)) p.set("dir", state.dir);
  if (state.page > 1) p.set("page", String(state.page));
  if (opts.alwaysLimit || state.limit !== DEFAULT_CLIENTS_PAGE_SIZE) p.set("limit", String(state.limit));
  return p.toString();
}

/** Any narrowing filter on (search included) — shows «Сбросить». */
export function clientsFiltersActive(state: ClientsListState): boolean {
  return Boolean(state.search.trim() || state.debtors || state.dealers || state.kind || state.portal);
}

/** `StudioCustomer.kind` is LEGAL / INDIVIDUAL, but a few old rows are lower case. */
export function isLegalKind(kind: string | null | undefined): boolean {
  return kind?.toUpperCase() === "LEGAL";
}

/** Days without an order after which a client is shown as «спит». */
export const CLIENT_SLEEPING_DAYS = 90;

const CHISINAU_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Chisinau",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Calendar days between two instants, counted by Chisinau dates (today = 0). */
export function chisinauDaysBetween(from: Date, to: Date): number {
  const a = Date.parse(`${CHISINAU_DAY.format(from)}T00:00:00Z`);
  const b = Date.parse(`${CHISINAU_DAY.format(to)}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/**
 * «Последний заказ» cell: short relative label in the UI language («сегодня»,
 * «3 дня назад», «2 мес. назад»), plus whether the client is asleep (no order
 * for more than {@link CLIENT_SLEEPING_DAYS} days).
 */
export function lastOrderRelative(
  iso: string,
  now: Date,
  locale: string,
): { label: string; days: number; sleeping: boolean } {
  const days = Math.max(0, chisinauDaysBetween(new Date(iso), now));
  // Days up to two weeks, then weeks up to 44 days («6 нед. назад»), then months rounded to the
  // nearest (51 days → «2 мес. назад»), from a year on years. Days spelled out, the rest short.
  const long = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "long" });
  const short = new Intl.RelativeTimeFormat(locale, { numeric: "always", style: "short" });
  let label: string;
  if (days < 14) label = long.format(-days, "day");
  else if (days <= 44) label = short.format(-Math.round(days / 7), "week");
  else if (days < 365) label = short.format(-Math.min(12, Math.max(2, Math.round(days / 30.44))), "month");
  else label = short.format(-Math.max(1, Math.round(days / 365.25)), "year");
  return { label, days, sleeping: days > CLIENT_SLEEPING_DAYS };
}

/** sessionStorage key: the clients list query, so the card's «К списку клиентов» comes back to the same list. */
export const CLIENTS_LIST_QUERY_STORAGE_KEY = "admin.clients.listQuery";
