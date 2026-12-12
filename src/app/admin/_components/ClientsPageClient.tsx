"use client";

import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import type { MouseEvent as ReactMouseEvent, ReactNode, RefObject } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NavLinkButton } from "@/components/ui/NavLinkButton";
import { clientPickerLabel, normalizedPhoneForDb } from "@/lib/studioClient";
import { formatAmountMdl } from "@/lib/money";
import {
  Plus,
  Pencil,
  Trash2,
  X,
  Search,
  KeyRound,
  BadgeCheck,
  Copy,
  Check,
  FileText,
  Building2,
  User,
  MoreHorizontal,
  ExternalLink,
  ListOrdered,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Moon,
  SearchX,
  Store,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ClientFormModal } from "./ClientFormModal";
import { AdminConfirmDialog } from "./AdminConfirmDialog";
import { isSuperAdmin } from "@/lib/roles";
import { friendlyErrorText } from "@/lib/http/apiErrorMessage";
import { useClients, type ClientRow, type ClientsSummary } from "@/lib/swr";
import { useDebounce } from "@/hooks/useDebounce";
import { OrdersPaginationBar } from "@/components/orders/OrdersListControls";
import type { OrderPageSize } from "@/lib/orderPagination";
import { pageCount } from "@/lib/listPagination";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { portalCreateErrorText } from "@/lib/clientPortalErrors";
import {
  CLIENTS_LIST_QUERY_STORAGE_KEY,
  clientsFiltersActive,
  clientsListQuery,
  isLegalKind,
  lastOrderRelative,
  nextClientsSort,
  parseClientsListParams,
  type ClientsKindFilter,
  type ClientsListState,
  type ClientsSort,
  type ClientsSortDir,
} from "@/lib/clientsListParams";

type Row = ClientRow;
type T = ReturnType<typeof useLanguageStore.getState>["t"];

/** Everything of the list state except the search box and the page. */
type ClientsFilters = Omit<ClientsListState, "search" | "page">;

const NO_FILTERS = { debtors: false, dealers: false, kind: "" as ClientsKindFilter, portal: false };

function ordersHref(clientId: string): string {
  return `/admin/orders?client=${encodeURIComponent(clientId)}`;
}

/** Card link from the list: `from=list` lets the card's «back» return to this exact list. */
function cardHref(clientId: string): string {
  return `/admin/clients/${clientId}?from=list`;
}

/** Main name of the row: the company for a legal entity, the person for an individual. */
function mainName(r: Row): string {
  const main = isLegalKind(r.kind) ? r.companyName?.trim() : r.personName?.trim();
  return main || r.companyName?.trim() || r.personName?.trim() || r.phone?.trim() || "?";
}

/** A click on the row's empty space opens the card — not on controls, not while selecting text. */
function isRowBackgroundClick(e: ReactMouseEvent): boolean {
  const target = e.target as HTMLElement | null;
  if (!target) return false;
  if (target.closest("a,button,input,select,textarea,label,[role=switch],[role=menu],[role=menuitem]")) return false;
  const sel = typeof window !== "undefined" ? window.getSelection() : null;
  if (sel && sel.toString().length > 0) return false;
  return true;
}

/** Sort presets of the phone / tablet select (the table sorts by its headers). */
const SORT_PRESETS: { sort: ClientsSort; dir: ClientsSortDir; label: (t: T) => string }[] = [
  { sort: "updated", dir: "desc", label: (t) => t.admin.clientsSortUpdated },
  { sort: "name", dir: "asc", label: (t) => t.admin.clientsSortNameAsc },
  { sort: "name", dir: "desc", label: (t) => t.admin.clientsSortNameDesc },
  { sort: "orders", dir: "desc", label: (t) => t.admin.clientsSortOrders },
  { sort: "debt", dir: "desc", label: (t) => t.admin.clientsSortDebt },
  { sort: "lastOrder", dir: "desc", label: (t) => t.admin.clientsSortLastOrder },
  { sort: "lastOrder", dir: "asc", label: (t) => t.admin.clientsSortLastOrderOld },
];

/**
 * The query this page last wrote into the address bar itself (replaceState). Module-level, not a
 * ref: the wrapper below reads it while rendering to tell our own URL updates from outside ones.
 */
let lastOwnListQuery: string | null = null;

/**
 * The list keeps its state locally and mirrors it into the URL. When the URL changes from outside
 * (nav «Клиенты», back / forward, a link with other filters), the list is remounted from the new
 * URL; changes that came from our own replaceState are ignored.
 */
export default function ClientsPageClient({ currentUserRole }: { currentUserRole: string }) {
  const searchParams = useSearchParams();
  const query = searchParams?.toString() ?? "";
  const [mounted, setMounted] = useState({ query, epoch: 0 });
  if (query !== mounted.query) {
    // Render-phase update: settles in the same render pass, no effect needed.
    setMounted({ query, epoch: query === lastOwnListQuery ? mounted.epoch : mounted.epoch + 1 });
  }
  return <ClientsList key={mounted.epoch} initialQuery={query} currentUserRole={currentUserRole} />;
}

function ClientsList({
  currentUserRole,
  initialQuery,
}: {
  currentUserRole: string;
  /** Address bar query the list starts from (coming back from a client card restores the list). */
  initialQuery: string;
}) {
  const { t } = useLanguageStore();
  const locale = useLanguageStore((s) => s.locale);
  const router = useRouter();
  const canMutate = isSuperAdmin(currentUserRole);

  const [initial] = useState(() => parseClientsListParams(new URLSearchParams(initialQuery)));
  const [search, setSearchRaw] = useState(initial.search);
  const [filters, setFiltersRaw] = useState<ClientsFilters>(() => ({
    debtors: initial.debtors,
    dealers: initial.dealers,
    kind: initial.kind,
    portal: initial.portal,
    sort: initial.sort,
    dir: initial.dir,
    limit: initial.limit,
  }));
  const [page, setPageRaw] = useState(initial.page);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);
  const [inviteTarget, setInviteTarget] = useState<Row | null>(null);
  const [pendingDealerToggle, setPendingDealerToggle] = useState<string | null>(null);
  const [dealerToggleError, setDealerToggleError] = useState<{ id: string; text: string } | null>(null);
  /** Dealer switch asks first: nothing changes until confirmed. */
  const [dealerConfirm, setDealerConfirm] = useState<{ row: Row; next: boolean } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // Two clicks on «Сделать дилером» in one tick must not send two PATCHes.
  const dealerInFlight = useRef(false);
  /** The «⋯» trigger a dialog was opened from (its menu item is gone by the time the dialog closes). */
  const dialogReturnRef = useRef<HTMLElement | null>(null);
  const listTopRef = useRef<HTMLDivElement>(null);

  // Any change of search / filters / sort / page size starts again from page 1.
  const setSearch = (v: string) => {
    setSearchRaw(v);
    setPageRaw(1);
  };
  const setFilters = (fn: (f: ClientsFilters) => ClientsFilters) => {
    setFiltersRaw(fn);
    setPageRaw(1);
  };
  // Page buttons: also bring the top of the list into view.
  const goToPage = (p: number) => {
    setPageRaw(p);
    listTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const debouncedSearch = useDebounce(search.trim(), 300);
  const listState: ClientsListState = useMemo(
    () => ({ ...filters, search: debouncedSearch, page }),
    [filters, debouncedSearch, page],
  );
  const listQuery = clientsListQuery(listState);

  const {
    clients: rows,
    total,
    summary,
    error: listErrorObj,
    loaded,
    isValidating,
    mutate,
  } = useClients(listState);
  const listError = listErrorObj ? (listErrorObj instanceof Error ? listErrorObj.message : "Failed to load") : null;

  // A page past the end (old link, rows deleted meanwhile): jump to the last page.
  // Render-phase update (no effect): the condition is false again once the page changed.
  const lastPage = pageCount(total, filters.limit);
  if (loaded && !isValidating && total > 0 && rows.length === 0 && page > lastPage) {
    setPageRaw(lastPage);
  }

  // Mirror the list state into the address bar (replaceState: no navigation) and remember it for the card's «back».
  useEffect(() => {
    const current = window.location.search.replace(/^\?/, "");
    lastOwnListQuery = listQuery;
    if (current !== listQuery) {
      const url = `${window.location.pathname}${listQuery ? `?${listQuery}` : ""}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", url);
    }
    try {
      window.sessionStorage.setItem(CLIENTS_LIST_QUERY_STORAGE_KEY, listQuery);
    } catch {
      /* private mode */
    }
  }, [listQuery]);

  // «/» focuses the search (not while typing somewhere, not under a modal or an open menu).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
      if (document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]')) return;
      e.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const load = useCallback(() => { mutate(); }, [mutate]);

  const filtersOn = clientsFiltersActive({ ...listState, search: search.trim() });
  const resetFilters = () => {
    setSearch("");
    setFilters((f) => ({ ...f, ...NO_FILTERS }));
  };
  const onSort = (col: ClientsSort) => setFilters((f) => ({ ...f, ...nextClientsSort(f, col) }));
  const returnTo = `/admin/clients${listQuery ? `?${listQuery}` : ""}`;
  const newOrderHref = (id: string) =>
    `/admin/orders/new?clientId=${id}&returnTo=${encodeURIComponent(returnTo)}`;

  const openCard = (e: ReactMouseEvent, id: string) => {
    if (!isRowBackgroundClick(e)) return;
    if (e.metaKey || e.ctrlKey) window.open(cardHref(id), "_blank", "noopener");
    else router.push(cardHref(id));
  };

  const toggleDealer = useCallback(
    async (row: Row, next: boolean): Promise<boolean> => {
      if (!canMutate) return false;
      setPendingDealerToggle(row.id);
      setDealerToggleError(null);
      try {
        const res = await fetch(`/api/admin/clients/${row.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ isDealer: next }),
        });
        if (res.ok) {
          mutate();
          return true;
        }
        // The switch shows the server value, so it stays as it was; say why (in the open dialog).
        setDealerToggleError({ id: row.id, text: await friendlyErrorText(res, locale) });
        return false;
      } catch {
        setDealerToggleError({ id: row.id, text: await friendlyErrorText(null, locale) });
        return false;
      } finally {
        setPendingDealerToggle(null);
      }
    },
    [canMutate, mutate, locale],
  );

  const askDealer = (r: Row, fromMenu = false) => {
    if (!fromMenu) dialogReturnRef.current = null;
    setDealerToggleError(null);
    setDealerConfirm({ row: r, next: !r.isDealer });
  };

  const menuFor = (r: Row, variant: "table" | "card") => (
    <RowActionsMenu
      t={t}
      row={r}
      canMutate={canMutate}
      variant={variant}
      onDialogFromTrigger={(trigger) => {
        dialogReturnRef.current = trigger;
      }}
      onInvite={() => setInviteTarget(r)}
      onEdit={() => {
        setEditing(r);
        setFormOpen(true);
      }}
      onDelete={() => setDeleteTarget(r)}
      onDealer={() => askDealer(r, true)}
    />
  );

  const showSkeleton = !loaded && !listError;
  const showEmpty = loaded && rows.length === 0 && !listError && !(total > 0 && page > lastPage);
  // `now` for the relative dates: fixed per render batch, not per row.
  const now = useMemo(() => new Date(), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const sortPresetValue = `${filters.sort}:${filters.dir}`;

  return (
    <main className="mx-auto max-w-[1600px] px-4 py-6">
      <div className="mb-4 flex items-center justify-between gap-3 sm:mb-5 sm:items-end">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-gray-900">{t.admin.clientsTitle}</h1>
          <p className="mt-1 hidden text-sm text-gray-500 sm:block">{t.admin.clientsSubtitle}</p>
        </div>
        <Button
          size="sm"
          className="shrink-0"
          onClick={() => {
            dialogReturnRef.current = null;
            setEditing(null);
            setFormOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          {t.admin.clientsAdd}
        </Button>
      </div>

      <SummaryTiles
        t={t}
        summary={summary}
        dealersOn={filters.dealers}
        debtorsOn={filters.debtors}
        onDealers={() => setFilters((f) => ({ ...f, dealers: !f.dealers }))}
        onDebtors={() => setFilters((f) => ({ ...f, debtors: !f.debtors }))}
        onAll={() => setFilters((f) => ({ ...f, dealers: false, debtors: false }))}
      />

      {listError ? (
        <div
          className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          role="alert"
        >
          <p className="font-medium">{t.admin.clientsLoadFailed}</p>
          <p className="mt-1 font-mono text-xs break-words text-red-900/90">{listError}</p>
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            ref={searchRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && search) {
                e.preventDefault();
                setSearch("");
              }
            }}
            placeholder={t.admin.clientsSearchPlaceholder}
            title={t.admin.clientsSearchShortcut}
            className="pl-10 pr-9"
          />
          <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border border-gray-200 bg-gray-50 px-1.5 text-[11px] font-medium text-gray-400 sm:block">
            /
          </kbd>
        </div>
        {/* Phones: one horizontally scrolling row; from sm the items join the wrapping row. */}
        <div className="-mx-4 flex w-[calc(100%+2rem)] flex-nowrap items-center gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:contents">
        <KindSegmented
          t={t}
          value={filters.kind}
          onChange={(kind) => setFilters((f) => ({ ...f, kind }))}
        />
        <FilterChip
          on={filters.debtors}
          tone="red"
          onClick={() => setFilters((f) => ({ ...f, debtors: !f.debtors }))}
        >
          {t.admin.clientsDebtorsOnly}
        </FilterChip>
        <FilterChip
          on={filters.dealers}
          tone="emerald"
          onClick={() => setFilters((f) => ({ ...f, dealers: !f.dealers }))}
        >
          {t.admin.clientsDealersOnly}
        </FilterChip>
        <FilterChip
          on={filters.portal}
          tone="amber"
          onClick={() => setFilters((f) => ({ ...f, portal: !f.portal }))}
        >
          <BadgeCheck className="h-3.5 w-3.5" aria-hidden />
          {t.admin.clientsWithPortal}
        </FilterChip>
        {filtersOn ? (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-1.5 py-1 text-xs font-medium text-amber-700 hover:text-amber-800 hover:underline"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
            {t.admin.clientsResetFilters}
          </button>
        ) : null}
        </div>
      </div>

      {/* Anchor for «scroll to the top of the list» on page change (below the sticky admin header). */}
      <div ref={listTopRef} className="scroll-mt-[calc(var(--admin-header-h,0px)+12px)]" />

      {/* Phones and tablets (< lg): cards */}
      <div className="lg:hidden">
        <label className="mb-3 flex items-center gap-2 text-sm text-gray-600">
          <ArrowUpDown className="h-4 w-4 text-gray-400" aria-hidden />
          <span className="sr-only whitespace-nowrap sm:not-sr-only">{t.admin.clientsSortLabel}</span>
          <select
            value={SORT_PRESETS.some((p) => `${p.sort}:${p.dir}` === sortPresetValue) ? sortPresetValue : ""}
            onChange={(e) => {
              const [sort, dir] = e.target.value.split(":") as [ClientsSort, ClientsSortDir];
              if (sort) setFilters((f) => ({ ...f, sort, dir }));
            }}
            className="h-9 min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-2 text-sm text-gray-900 shadow-sm sm:max-w-xs"
          >
            {SORT_PRESETS.some((p) => `${p.sort}:${p.dir}` === sortPresetValue) ? null : <option value="">—</option>}
            {SORT_PRESETS.map((p) => (
              <option key={`${p.sort}:${p.dir}`} value={`${p.sort}:${p.dir}`}>
                {p.label(t)}
              </option>
            ))}
          </select>
        </label>
        {showSkeleton ? (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2" aria-busy="true">
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="h-40 animate-pulse rounded-xl border border-gray-200 bg-white" />
            ))}
          </ul>
        ) : showEmpty ? (
          <EmptyState t={t} filtersOn={filtersOn} onReset={resetFilters} />
        ) : (
          <ul className={cn("grid grid-cols-1 gap-3 md:grid-cols-2", isValidating && "opacity-70 transition-opacity")}>
            {rows.map((r) => (
              <li
                key={r.id}
                className="flex flex-col rounded-xl border border-gray-200 bg-white p-3.5 shadow-sm"
                onClick={(e) => openCard(e, r.id)}
              >
                <div className="flex items-start justify-between gap-2">
                  <ClientNameCell t={t} row={r} />
                  {menuFor(r, "card")}
                </div>
                <div className="mb-3 mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                  <div className="min-w-0">
                    <PhoneCell t={t} phone={r.phone} />
                  </div>
                  <div className="text-right">
                    <DebtCell t={t} row={r} />
                  </div>
                  <div className="min-w-0 text-xs text-gray-500">
                    <span className="mr-1">{t.admin.clientsOrdersColumn}:</span>
                    <OrdersCountCell t={t} row={r} inline />
                  </div>
                  <div className="min-w-0 text-right text-xs text-gray-500">
                    <LastOrderCell t={t} iso={r.lastOrderAt} locale={locale} now={now} inline />
                  </div>
                </div>
                <div className="mt-auto flex justify-end gap-1.5 border-t border-gray-100 pt-2.5">
                  <NavLinkButton
                    href={newOrderHref(r.id)}
                    prefetch={false}
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0 gap-1 px-2.5 text-xs"
                    title={t.admin.clientsNewOrderHint}
                    leadingIcon={<Plus className="h-3.5 w-3.5" />}
                  >
                    {t.admin.clientsNewOrderShort}
                  </NavLinkButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Desktop (lg+): table with fixed column widths; the phone moves into the name cell below xl. */}
      <div className="hidden overflow-clip rounded-xl border border-gray-200 bg-white shadow-sm lg:block">
        <table className="w-full table-fixed text-left text-sm">
          <colgroup>
            <col />
            <col className="hidden w-[170px] xl:table-column" />
            <col className="w-[120px]" />
            <col className="w-[140px]" />
            <col className="w-[150px]" />
            <col className="w-[76px]" />
            <col className="w-[160px] xl:w-[262px]" />
          </colgroup>
          <thead className="text-xs font-semibold uppercase tracking-wide text-gray-500">
            <tr>
              <SortTh col="name" filters={filters} onSort={onSort}>
                {t.admin.clientsTitle}
              </SortTh>
              <Th className="hidden xl:table-cell">{t.admin.clientsPhone}</Th>
              <SortTh col="orders" filters={filters} onSort={onSort}>
                {t.admin.clientsOrdersColumn}
              </SortTh>
              <SortTh col="debt" filters={filters} onSort={onSort}>
                {t.admin.clientsDebtColumn}
              </SortTh>
              <SortTh col="lastOrder" filters={filters} onSort={onSort} title={t.admin.clientsLastOrderColumn}>
                {t.admin.clientsLastOrderShort}
              </SortTh>
              <Th className="text-center">{t.admin.clientsDealerColumn}</Th>
              <Th />
            </tr>
          </thead>
          <tbody className={cn("divide-y divide-gray-100", isValidating && loaded && "opacity-70 transition-opacity")}>
            {showSkeleton ? (
              Array.from({ length: 8 }, (_, i) => <SkeletonRow key={i} />)
            ) : showEmpty || (listError && rows.length === 0) ? (
              <tr>
                <td colSpan={7} className="px-4 py-2">
                  {listError ? " " : <EmptyState t={t} filtersOn={filtersOn} onReset={resetFilters} bare />}
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr
                  key={r.id}
                  className="group/row cursor-pointer align-top transition-colors hover:bg-amber-50/40"
                  onClick={(e) => openCard(e, r.id)}
                >
                  <td className="px-3 py-3">
                    <ClientNameCell t={t} row={r} phoneBelowXl />
                  </td>
                  <td className="hidden px-3 py-3 whitespace-nowrap xl:table-cell">
                    <PhoneCell t={t} phone={r.phone} />
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <OrdersCountCell t={t} row={r} />
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <DebtCell t={t} row={r} />
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    <LastOrderCell t={t} iso={r.lastOrderAt} locale={locale} now={now} />
                  </td>
                  <td className="px-3 py-3 text-center">
                    {canMutate ? (
                      <DealerSwitch
                        t={t}
                        on={r.isDealer}
                        pending={pendingDealerToggle === r.id}
                        onToggle={() => askDealer(r)}
                      />
                    ) : r.isDealer ? (
                      <Check className="mx-auto h-4 w-4 text-emerald-600" aria-label={t.admin.clientsDealerYes} />
                    ) : (
                      <span className="text-xs text-gray-300" aria-label={t.admin.clientsDealerNo}>—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center justify-end gap-1">
                      <NavLinkButton
                        href={newOrderHref(r.id)}
                        prefetch={false}
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1 px-2 text-xs"
                        title={t.admin.clientsNewOrderHint}
                        leadingIcon={<Plus className="h-3.5 w-3.5" />}
                      >
                        {t.admin.clientsNewOrderShort}
                      </NavLinkButton>
                      {/* «Новый счёт»: icon only below xl, the label in the tooltip. */}
                      <NavLinkButton
                        href={`/admin/invoices/new?clientId=${r.id}`}
                        prefetch={false}
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1 px-2 text-xs"
                        title={t.invoices.clientHistoryNew}
                        aria-label={t.invoices.clientHistoryNew}
                        leadingIcon={<FileText className="h-3.5 w-3.5" />}
                      >
                        <span className="hidden xl:inline">{t.invoices.clientHistoryNew}</span>
                      </NavLinkButton>
                      {menuFor(r, "table")}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <OrdersPaginationBar
        page={page}
        pageSize={filters.limit as OrderPageSize}
        totalPages={lastPage}
        totalCount={total}
        loading={!loaded || isValidating}
        t={t}
        setPage={goToPage}
        setPageSize={(limit) => setFilters((f) => ({ ...f, limit }))}
      />

      <AdminConfirmDialog
        open={dealerConfirm !== null}
        title={
          dealerConfirm
            ? dealerConfirm.next
              ? t.admin.clientsDealerConfirmOnTitle(mainName(dealerConfirm.row))
              : t.admin.clientsDealerConfirmOffTitle(mainName(dealerConfirm.row))
            : ""
        }
        description={
          dealerConfirm?.next ? t.admin.clientsDealerConfirmOnBody : t.admin.clientsDealerConfirmOffBody
        }
        confirmLabel={dealerConfirm?.next ? t.admin.clientsDealerConfirmOn : t.admin.clientsDealerConfirmOff}
        cancelLabel={t.admin.cancel}
        confirmVariant={dealerConfirm?.next ? "default" : "destructive"}
        busy={dealerConfirm !== null && pendingDealerToggle === dealerConfirm.row.id}
        error={dealerConfirm && dealerToggleError?.id === dealerConfirm.row.id ? dealerToggleError.text : null}
        onClose={() => {
          setDealerConfirm(null);
          setDealerToggleError(null);
        }}
        tone={dealerConfirm?.next ? "positive" : "warning"}
        returnFocusRef={dialogReturnRef}
        icon={dealerConfirm?.next ? <Store className="h-5 w-5" aria-hidden /> : undefined}
        onConfirm={async () => {
          if (!dealerConfirm || dealerInFlight.current) return;
          dealerInFlight.current = true;
          try {
            const ok = await toggleDealer(dealerConfirm.row, dealerConfirm.next);
            if (ok) setDealerConfirm(null);
          } finally {
            dealerInFlight.current = false;
          }
        }}
      />

      {formOpen && (
        <ClientFormModal
          t={t}
          initial={editing}
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          onSaved={() => {
            setFormOpen(false);
            setEditing(null);
            load();
          }}
          renderHeaderExtras={(client) => (
            <ClientInvoicesSection clientId={client.id} t={t} />
          )}
          returnFocusRef={dialogReturnRef}
        />
      )}

      {deleteTarget && (
        <DeleteClientModal
          t={t}
          row={deleteTarget}
          returnFocusRef={dialogReturnRef}
          onClose={() => setDeleteTarget(null)}
          onDeleted={() => {
            setDeleteTarget(null);
            load();
          }}
        />
      )}

      {inviteTarget && (
        <InvitePortalModal
          t={t}
          row={inviteTarget}
          returnFocusRef={dialogReturnRef}
          onClose={() => setInviteTarget(null)}
          onCreated={() => {
            setInviteTarget(null);
            load();
          }}
        />
      )}
    </main>
  );
}

/* ───────────────────────── list pieces ───────────────────────── */

const TH_CLASS =
  "sticky top-[var(--admin-header-h,0px)] z-10 whitespace-nowrap border-b border-gray-200 bg-gray-50 px-3 py-3 first:rounded-tl-xl last:rounded-tr-xl";

function Th({ className, children }: { className?: string; children?: ReactNode }) {
  return <th className={cn(TH_CLASS, className)}>{children}</th>;
}

function SortTh({
  col,
  filters,
  onSort,
  title,
  children,
}: {
  col: ClientsSort;
  filters: { sort: ClientsSort; dir: "asc" | "desc" };
  onSort: (col: ClientsSort) => void;
  /** Tooltip (full label when the header text is shortened). */
  title?: string;
  children: ReactNode;
}) {
  const active = filters.sort === col;
  return (
    <th
      className={TH_CLASS}
      aria-sort={active ? (filters.dir === "asc" ? "ascending" : "descending") : undefined}
    >
      <button
        type="button"
        onClick={() => onSort(col)}
        title={title}
        className={cn(
          "inline-flex items-center gap-1 whitespace-nowrap uppercase tracking-wide transition-colors hover:text-gray-800",
          active && "text-gray-800",
        )}
      >
        {children}
        {active ? (
          filters.dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
        ) : (
          <ArrowUpDown className="h-3 w-3 opacity-30" />
        )}
      </button>
    </th>
  );
}

function SkeletonRow() {
  return (
    <tr aria-hidden>
      <td className="px-3 py-3.5">
        <div className="h-4 w-48 max-w-full animate-pulse rounded bg-gray-100" />
        <div className="mt-1.5 h-3 w-32 max-w-full animate-pulse rounded bg-gray-100" />
      </td>
      <td className="hidden px-3 py-3.5 xl:table-cell">
        <div className="h-4 w-24 animate-pulse rounded bg-gray-100" />
      </td>
      {[10, 16, 20, 9].map((w, i) => (
        <td key={i} className="px-3 py-3.5">
          <div className="h-4 max-w-full animate-pulse rounded bg-gray-100" style={{ width: `${w * 4}px` }} />
        </td>
      ))}
      <td className="px-3 py-3.5">
        <div className="ml-auto h-7 w-28 max-w-full animate-pulse rounded bg-gray-100" />
      </td>
    </tr>
  );
}

function EmptyState({
  t,
  filtersOn,
  onReset,
  bare = false,
}: {
  t: T;
  filtersOn: boolean;
  onReset: () => void;
  bare?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-2 px-4 py-10 text-center",
        !bare && "rounded-xl border border-gray-200 bg-white shadow-sm",
      )}
    >
      <SearchX className="h-8 w-8 text-gray-300" aria-hidden />
      <p className="text-sm text-gray-600">{filtersOn ? t.admin.clientsNoMatch : t.admin.clientsNoRows}</p>
      {filtersOn ? (
        <Button variant="outline" size="sm" onClick={onReset}>
          {t.admin.clientsResetAllFilters}
        </Button>
      ) : null}
    </div>
  );
}

function SummaryTiles({
  t,
  summary,
  dealersOn,
  debtorsOn,
  onDealers,
  onDebtors,
  onAll,
}: {
  t: T;
  summary: ClientsSummary | null;
  dealersOn: boolean;
  debtorsOn: boolean;
  onDealers: () => void;
  onDebtors: () => void;
  onAll: () => void;
}) {
  const v = (n: number | undefined) => (summary ? String(n ?? 0) : "…");
  const tiles: {
    key: string;
    label: string;
    /** Phones: short label in the one-row strip. */
    short: string;
    value: string;
    active: boolean;
    onClick: () => void;
    tone: "gray" | "emerald" | "red";
  }[] = [
    { key: "total", short: t.admin.clientsSummaryTotalShort, label: t.admin.clientsSummaryTotal, value: v(summary?.total), active: !dealersOn && !debtorsOn, onClick: onAll, tone: "gray" },
    { key: "dealers", short: t.admin.clientsSummaryDealers, label: t.admin.clientsSummaryDealers, value: v(summary?.dealers), active: dealersOn, onClick: onDealers, tone: "emerald" },
    { key: "debtors", short: t.admin.clientsSummaryDebtors, label: t.admin.clientsSummaryDebtors, value: v(summary?.debtors), active: debtorsOn, onClick: onDebtors, tone: "red" },
    {
      key: "debt",
      short: t.admin.clientsSummaryDebtShort,
      label: t.admin.clientsSummaryDebtTotal,
      value: summary ? formatAmountMdl(summary.debtTotalMdl, t.admin.currency) : "…",
      active: debtorsOn,
      onClick: onDebtors,
      tone: "red",
    },
  ];
  return (
    <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:mb-4 sm:grid sm:grid-cols-2 sm:gap-2.5 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-4">
      {tiles.map((tile) => (
        <button
          key={tile.key}
          type="button"
          onClick={tile.onClick}
          aria-pressed={tile.active}
          className={cn(
            "flex shrink-0 items-baseline gap-1.5 whitespace-nowrap rounded-lg border bg-white px-2.5 py-1.5 text-left shadow-sm transition-colors sm:block sm:rounded-xl sm:px-3.5 sm:py-2.5",
            tile.active
              ? tile.tone === "emerald"
                ? "border-emerald-300 ring-1 ring-emerald-200"
                : tile.tone === "red"
                  ? "border-red-300 ring-1 ring-red-200"
                  : "border-amber-300 ring-1 ring-amber-200"
              : "border-gray-200 hover:border-gray-300 hover:bg-gray-50/60",
          )}
        >
          <div className="text-[11px] font-medium text-gray-500 sm:uppercase sm:tracking-wide">
            <span className="sm:hidden">{tile.short}</span>
            <span className="hidden sm:inline">{tile.label}</span>
          </div>
          <div
            className={cn(
              "text-sm font-bold tabular-nums sm:mt-0.5 sm:text-lg",
              tile.key === "debt" && summary && summary.debtTotalMdl > 0
                ? "text-red-600"
                : tile.key === "dealers"
                  ? "text-emerald-700"
                  : "text-gray-900",
            )}
          >
            {tile.value}
          </div>
        </button>
      ))}
    </div>
  );
}

function FilterChip({
  on,
  tone,
  onClick,
  children,
}: {
  on: boolean;
  tone: "red" | "emerald" | "amber";
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        on
          ? tone === "red"
            ? "border-red-300 bg-red-50 text-red-700"
            : tone === "emerald"
              ? "border-emerald-300 bg-emerald-50 text-emerald-700"
              : "border-amber-300 bg-amber-50 text-amber-800"
          : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50",
      )}
    >
      {children}
    </button>
  );
}

function KindSegmented({
  t,
  value,
  onChange,
}: {
  t: T;
  value: ClientsKindFilter;
  onChange: (v: ClientsKindFilter) => void;
}) {
  const opts: { v: ClientsKindFilter; label: string }[] = [
    { v: "", label: t.admin.clientsKindAll },
    { v: "LEGAL", label: t.admin.clientsKindLegalPlural },
    { v: "INDIVIDUAL", label: t.admin.clientsKindIndividualPlural },
  ];
  const groupRef = useRef<HTMLDivElement>(null);
  // Radio group: one Tab stop (the checked option), arrows / Home / End move the selection.
  const move = (to: number) => {
    const i = (to + opts.length) % opts.length;
    onChange(opts[i]!.v);
    groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[i]?.focus();
  };
  const current = Math.max(0, opts.findIndex((o) => o.v === value));
  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={t.admin.clientsKindFilterLabel}
      className="inline-flex shrink-0 rounded-full border border-gray-200 bg-white p-0.5"
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") move(current + 1);
        else if (e.key === "ArrowLeft" || e.key === "ArrowUp") move(current - 1);
        else if (e.key === "Home") move(0);
        else if (e.key === "End") move(opts.length - 1);
        else return;
        e.preventDefault();
      }}
    >
      {opts.map((o) => (
        <button
          key={o.v || "all"}
          type="button"
          role="radio"
          aria-checked={value === o.v}
          tabIndex={value === o.v ? 0 : -1}
          onClick={() => onChange(o.v)}
          className={cn(
            "whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400",
            value === o.v ? "bg-amber-100 text-amber-900" : "text-gray-600 hover:bg-gray-50",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Copy icon (shows on row / cell hover). The «Скопировано» / «Не удалось скопировать»
 * feedback floats above the button, so it never pushes the column wider.
 */
function CopyButton({ t, text, label }: { t: T; text: string; label: string }) {
  const [state, setState] = useState<"idle" | "ok" | "fail">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const id = window.setTimeout(() => setState("idle"), state === "ok" ? 1500 : 2500);
    return () => window.clearTimeout(id);
  }, [state]);
  return (
    <span className="relative inline-flex shrink-0">
      <button
        type="button"
        onClick={async (e) => {
          e.stopPropagation();
          try {
            if (!navigator.clipboard?.writeText) throw new Error("no clipboard");
            await navigator.clipboard.writeText(text);
            setState("ok");
          } catch {
            setState("fail");
          }
        }}
        title={label}
        aria-label={label}
        className={cn(
          "inline-flex items-center rounded p-0.5 transition-opacity focus-visible:opacity-100",
          state === "ok"
            ? "text-emerald-600 opacity-100"
            : state === "fail"
              ? "text-red-500 opacity-100"
              : "text-gray-400 opacity-0 hover:text-gray-700 group-hover:opacity-100 group-hover/row:opacity-100 max-lg:opacity-100",
        )}
      >
        {state === "ok" ? <Check className="h-3 w-3" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
      </button>
      {state !== "idle" ? (
        <span
          role="status"
          className={cn(
            "pointer-events-none absolute bottom-full left-1/2 z-20 mb-1 -translate-x-1/2 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium text-white shadow",
            state === "ok" ? "bg-gray-900" : "bg-red-600",
          )}
        >
          {state === "ok" ? t.admin.clientsPortalCopied : t.admin.clientsCopyFailed}
        </span>
      ) : null}
    </span>
  );
}

function ClientNameCell({ t, row: r, phoneBelowXl = false }: { t: T; row: Row; phoneBelowXl?: boolean }) {
  const legal = isLegalKind(r.kind);
  const KindIcon = legal ? Building2 : User;
  const contact = legal ? r.personName?.trim() : null;
  const kindLabel = legal ? t.admin.clientsKindLegal : t.admin.clientsKindIndividual;
  return (
    <div className="flex min-w-0 items-start gap-1.5">
      <span title={kindLabel} className="mt-0.5 shrink-0">
        <KindIcon className={cn("h-4 w-4", legal ? "text-violet-500" : "text-amber-500")} aria-label={kindLabel} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="break-words leading-5">
          <Link
            href={cardHref(r.id)}
            prefetch={false}
            className="mr-1.5 font-semibold text-gray-900 hover:text-amber-700 hover:underline"
          >
            {mainName(r)}
          </Link>
          {r.isDealer ? (
            <span className="mr-1 inline-flex translate-y-[-1px] items-center rounded-full bg-emerald-50 px-1.5 py-px align-middle text-[10px] font-semibold leading-4 text-emerald-700 ring-1 ring-emerald-200/80">
              {t.admin.clientsDealerYes}
            </span>
          ) : null}
          {r.userAccount ? (
            <span
              title={t.admin.clientsPortalCreated}
              className="inline-flex translate-y-[-1px] items-center gap-0.5 rounded-full bg-sky-50 px-1.5 py-px align-middle text-[10px] font-semibold leading-4 text-sky-700 ring-1 ring-sky-200/80"
            >
              <BadgeCheck className="h-3 w-3" aria-hidden />
              {t.admin.clientsPortalColumn}
            </span>
          ) : null}
        </div>
        {contact || r.companyIdno ? (
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-gray-500">
            {contact ? <span className="min-w-0 break-words">{contact}</span> : null}
            {contact && r.companyIdno ? <span aria-hidden>·</span> : null}
            {r.companyIdno ? (
              <span className="group inline-flex items-center gap-0.5 whitespace-nowrap">
                <span className="tabular-nums">IDNO {r.companyIdno}</span>
                <CopyButton t={t} text={r.companyIdno} label={t.admin.clientsCopyIdno} />
              </span>
            ) : null}
          </div>
        ) : null}
        {!contact && !r.phone?.trim() && r.email?.trim() ? (
          <div className="mt-0.5 truncate text-xs text-gray-500" title={r.email.trim()}>
            <a href={`mailto:${r.email.trim()}`} className="hover:text-amber-700 hover:underline">
              {r.email.trim()}
            </a>
          </div>
        ) : null}
        {phoneBelowXl && r.phone?.trim() ? (
          <div className="mt-0.5 text-xs xl:hidden">
            <PhoneCell t={t} phone={r.phone} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function PhoneCell({ t, phone }: { t: T; phone: string | null }) {
  const p = phone?.trim();
  if (!p) return <span className="text-gray-400">—</span>;
  return (
    <span className="group inline-flex items-center gap-1">
      <a href={`tel:${p.replace(/[^\d+]/g, "")}`} className="text-gray-700 tabular-nums hover:text-amber-700 hover:underline">
        {p}
      </a>
      <CopyButton t={t} text={p} label={t.admin.clientsCopyPhone} />
    </span>
  );
}

function OrdersCountCell({ t, row: r, inline = false }: { t: T; row: Row; inline?: boolean }) {
  return (
    <span className={inline ? "inline" : "block"}>
      <Link
        href={ordersHref(r.id)}
        prefetch={false}
        title={t.admin.clientsOpenOrders}
        aria-label={t.admin.clientsOrdersCountAria(r.ordersCount)}
        className="font-medium tabular-nums text-gray-900 hover:text-amber-700 hover:underline"
      >
        {r.ordersCount}
      </Link>
      {r.turnoverMdl > 0 ? (
        <span
          className={cn("text-[11px] tabular-nums text-gray-400", inline ? "ml-1.5" : "block")}
          title={t.admin.clientsTurnoverHint}
        >
          {formatAmountMdl(r.turnoverMdl, t.admin.currency)}
        </span>
      ) : null}
    </span>
  );
}

function DebtCell({ t, row: r }: { t: T; row: Row }) {
  if (r.unpaidTotalMdl > 0 || r.unpaidCount > 0) {
    // Unpaid orders without a price: no money owed yet, but the orders need a price — amber, not red 0,00.
    const noAmount = r.unpaidTotalMdl <= 0;
    return (
      <Link
        href={ordersHref(r.id)}
        prefetch={false}
        title={t.admin.clientsOpenOrders}
        className={cn("inline-flex flex-col rounded hover:underline", noAmount ? "decoration-amber-300" : "decoration-red-300")}
      >
        {noAmount ? (
          <span className="font-medium text-amber-700">{t.admin.clientsDebtNoAmount}</span>
        ) : (
          <span className="font-semibold tabular-nums text-red-600">
            {formatAmountMdl(r.unpaidTotalMdl, t.admin.currency)}
          </span>
        )}
        <span className={cn("text-[11px]", noAmount ? "text-amber-600/80" : "text-red-500/80")}>
          {t.admin.clientsUnpaidOrdersBadge(r.unpaidCount)}
        </span>
      </Link>
    );
  }
  return <span className="text-xs text-gray-400">{t.admin.clientsNoDebt}</span>;
}

function LastOrderCell({
  t,
  iso,
  locale,
  now,
  inline = false,
}: {
  t: T;
  iso: string | null;
  locale: string;
  now: Date;
  inline?: boolean;
}) {
  if (!iso) return <span className="text-gray-400">—</span>;
  const rel = lastOrderRelative(iso, now, locale);
  const full = new Date(iso).toLocaleDateString(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Chisinau",
  });
  return (
    <span className={cn("inline-flex items-center gap-1.5", !inline && "text-sm")} title={full}>
      <span className={rel.sleeping ? "text-gray-400" : "text-gray-700"}>{rel.label}</span>
      {rel.sleeping ? (
        <span
          title={t.admin.clientsSleepingHint}
          className="inline-flex items-center gap-0.5 rounded-full bg-gray-100 px-1.5 py-px text-[10px] font-medium text-gray-500"
        >
          <Moon className="h-2.5 w-2.5" aria-hidden />
          {t.admin.clientsSleeping}
        </span>
      ) : null}
    </span>
  );
}

function DealerSwitch({
  t,
  on,
  pending,
  onToggle,
}: {
  t: T;
  on: boolean;
  pending: boolean;
  onToggle: () => void;
}) {
  const state = on ? t.admin.clientsDealerYes : t.admin.clientsDealerNo;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={t.admin.clientsDealerColumn}
      title={state}
      disabled={pending}
      onClick={onToggle}
      className={cn(
        "relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400",
        on ? "bg-emerald-500" : "bg-gray-300",
        pending && "opacity-50",
      )}
    >
      <span
        className={cn(
          "inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform",
          on ? "translate-x-[18px]" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

const MENU_ITEM =
  "flex min-h-10 cursor-pointer items-center gap-2.5 px-3 text-sm text-gray-700 outline-none data-[highlighted]:bg-gray-50";

function RowActionsMenu({
  t,
  row,
  canMutate,
  variant,
  onInvite,
  onEdit,
  onDelete,
  onDealer,
  onDialogFromTrigger,
}: {
  t: T;
  row: Row;
  canMutate: boolean;
  /** An item opens a dialog: gives the page the «⋯» trigger so focus can return to it. */
  onDialogFromTrigger: (trigger: HTMLElement | null) => void;
  /** `card` (phones / tablets) also offers «Новый счёт» and the dealer switch, which have no room on the card. */
  variant: "table" | "card";
  onInvite: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onDealer: () => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Set when an item opens a dialog: the menu must not pull focus back to «⋯» over the dialog.
  const dialogOpening = useRef(false);
  const viaDialog = (fn: () => void) => () => {
    dialogOpening.current = true;
    onDialogFromTrigger(triggerRef.current);
    fn();
  };
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        ref={triggerRef}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 data-[state=open]:bg-gray-100"
        aria-label={t.admin.orderMoreActions}
        title={t.admin.orderMoreActions}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          onCloseAutoFocus={(e) => {
            if (dialogOpening.current) {
              e.preventDefault();
              dialogOpening.current = false;
            }
          }}
          className="z-50 min-w-[210px] rounded-xl border border-gray-200 bg-white py-1 shadow-lg"
        >
          <DropdownMenu.Item asChild className={MENU_ITEM}>
            <Link href={cardHref(row.id)} prefetch={false}>
              <ExternalLink className="h-4 w-4 text-gray-400" aria-hidden />
              {t.admin.clientsOpenCard}
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item asChild className={MENU_ITEM}>
            <Link href={ordersHref(row.id)} prefetch={false}>
              <ListOrdered className="h-4 w-4 text-gray-400" aria-hidden />
              {t.admin.clientsOpenOrders}
            </Link>
          </DropdownMenu.Item>
          {variant === "card" ? (
            <DropdownMenu.Item asChild className={MENU_ITEM}>
              <Link href={`/admin/invoices/new?clientId=${row.id}`} prefetch={false}>
                <FileText className="h-4 w-4 text-gray-400" aria-hidden />
                {t.invoices.clientHistoryNew}
              </Link>
            </DropdownMenu.Item>
          ) : null}
          {variant === "card" && canMutate ? (
            <DropdownMenu.Item className={MENU_ITEM} onSelect={viaDialog(onDealer)}>
              <Store className={cn("h-4 w-4", row.isDealer ? "text-emerald-600" : "text-gray-400")} aria-hidden />
              {row.isDealer ? t.admin.clientsMenuRemoveDealer : t.admin.clientsDealerConfirmOn}
            </DropdownMenu.Item>
          ) : null}
          {canMutate && !row.userAccount ? (
            // The cabinet logs in by phone: without a valid one the server refuses, so say it up front.
            normalizedPhoneForDb(row.phone) ? (
              <DropdownMenu.Item className={MENU_ITEM} onSelect={viaDialog(onInvite)}>
                <KeyRound className="h-4 w-4 text-gray-400" aria-hidden />
                {t.admin.clientsCreatePortalAccount}
              </DropdownMenu.Item>
            ) : (
              <DropdownMenu.Item
                disabled
                title={t.admin.clientsPortalNeedsPhone}
                className={cn(MENU_ITEM, "cursor-not-allowed text-gray-400 data-[disabled]:opacity-100")}
              >
                <KeyRound className="h-4 w-4 text-gray-300" aria-hidden />
                <span className="flex flex-col py-1.5 leading-tight">
                  {t.admin.clientsCreatePortalAccount}
                  <span className="text-[11px] text-gray-400">{t.admin.clientsPortalNeedsPhone}</span>
                </span>
              </DropdownMenu.Item>
            )
          ) : null}
          {canMutate ? (
            <>
              <DropdownMenu.Item className={MENU_ITEM} onSelect={viaDialog(onEdit)}>
                <Pencil className="h-4 w-4 text-gray-400" aria-hidden />
                {t.admin.clientsEdit}
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="my-1 h-px bg-gray-100" />
              <DropdownMenu.Item
                className={cn(MENU_ITEM, "text-red-600 data-[highlighted]:bg-red-50")}
                onSelect={viaDialog(onDelete)}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
                {t.admin.clientsDelete}
              </DropdownMenu.Item>
            </>
          ) : null}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** Esc closes the modal (`null` = not now, e.g. while a request runs). */
function useEscapeToClose(onClose: (() => void) | null) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
}

function generatePortalPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

function InvitePortalModal({
  t,
  row,
  onClose,
  onCreated,
  returnFocusRef,
}: {
  t: ReturnType<typeof useLanguageStore.getState>["t"];
  row: Row;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  onCreated: () => void;
}) {
  useBodyScrollLock();
  const [password, setPassword] = useState(() => generatePortalPassword());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [createdPassword, setCreatedPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Two clicks in one tick must not send two POSTs.
  const inFlight = useRef(false);
  const cardRef = useRef<HTMLDivElement>(null);
  useDialogFocus(cardRef, { initialFocus: "input" }, returnFocusRef);

  const submit = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/clients/${row.id}/portal-account`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ password }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        password?: string;
      };
      if (!res.ok) {
        setError(portalCreateErrorText(t, res.status, body.error));
        return;
      }
      setCreatedPassword(body.password ?? password);
    } catch {
      setError(t.admin.clientsPortalCreateFailed);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!createdPassword) return;
    try {
      await navigator.clipboard.writeText(createdPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };

  useEscapeToClose(onClose);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="invite-portal-title">
      <div className="absolute inset-0 touch-none bg-black/50" onClick={onClose} />
      <div ref={cardRef} className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <button
          type="button"
          onClick={onClose}
          aria-label={t.admin.cancel}
          className="absolute right-4 top-4 text-gray-400 hover:text-gray-600"
        >
          <X className="h-5 w-5" />
        </button>
        <h2 id="invite-portal-title" className="mb-1 text-lg font-bold">{t.admin.clientsPortalModalTitle}</h2>
        <p className="mb-4 text-sm text-gray-600">{clientPickerLabel(row)}</p>

        {createdPassword ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
              {t.admin.clientsPortalCreatedSuccess}
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium">
                {t.admin.clientsPortalPasswordLabel}
              </label>
              <div className="flex gap-2">
                <Input
                  value={createdPassword}
                  readOnly
                  className="font-mono text-sm"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button variant="outline" onClick={handleCopy} className="gap-1">
                  <Copy className="h-3.5 w-3.5" />
                  {copied ? t.admin.clientsPortalCopied : t.admin.clientsPortalCopy}
                </Button>
              </div>
              <p className="mt-2 text-xs text-gray-500">
                {t.admin.clientsPortalHandoverHint}
              </p>
            </div>
            <Button className="w-full" onClick={onCreated}>
              {t.admin.clientsPortalDone}
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-gray-600">{t.admin.clientsPortalIntro}</p>
            <div>
              <label className="mb-1.5 block text-sm font-medium">
                {t.admin.clientsPortalPasswordLabel}
              </label>
              <div className="flex gap-2">
                <Input
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="font-mono text-sm"
                />
                <Button
                  variant="outline"
                  type="button"
                  onClick={() => setPassword(generatePortalPassword())}
                >
                  {t.admin.clientsPortalRegenerate}
                </Button>
              </div>
              <p className="mt-1 text-xs text-gray-500">
                {t.admin.clientsPortalPasswordHint}
              </p>
            </div>
            {error ? <p className="text-sm text-red-600">{error}</p> : null}
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={onClose}>
                {t.admin.cancel}
              </Button>
              <Button className="flex-1" disabled={busy || password.length < 8} onClick={submit}>
                {busy ? t.admin.clientsPortalCreating : t.admin.clientsPortalCreate}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function DeleteClientModal({
  t,
  row,
  onClose,
  onDeleted,
  returnFocusRef,
}: {
  t: ReturnType<typeof useLanguageStore.getState>["t"];
  row: Row;
  returnFocusRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  onDeleted: () => void;
}) {
  useBodyScrollLock();
  const [busy, setBusy] = useState(false);
  // Shown in the dialog (it stays open) — e.g. 403 «only the main administrator».
  const [error, setError] = useState<string | null>(null);
  const locale = useLanguageStore((s) => s.locale);
  useEscapeToClose(busy ? null : onClose);
  // Two clicks in one tick must not send two DELETEs.
  const inFlight = useRef(false);
  const cardRef = useRef<HTMLDivElement>(null);
  // Destructive: focus starts on «Отмена».
  useDialogFocus(cardRef, { initialFocus: "[data-delete-cancel]" }, returnFocusRef);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="delete-client-title">
      <div className="absolute inset-0 touch-none bg-black/50" onClick={onClose} />
      <div ref={cardRef} className="relative w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="delete-client-title" className="text-lg font-bold">{t.admin.clientsConfirmDeleteTitle}</h2>
        <p className="mt-2 text-sm text-gray-600">{t.admin.clientsConfirmDeleteBody}</p>
        <p className="mt-2 text-sm font-medium text-gray-900">{clientPickerLabel(row)}</p>
        {error ? (
          <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-100">
            {error}
          </p>
        ) : null}
        <div className="mt-6 flex gap-2">
          <Button variant="outline" className="flex-1" onClick={onClose} data-delete-cancel="">
            {t.admin.cancel}
          </Button>
          <Button
            className="flex-1 bg-red-600 hover:bg-red-700"
            disabled={busy}
            onClick={async () => {
              if (inFlight.current) return;
              inFlight.current = true;
              setBusy(true);
              setError(null);
              try {
                const res = await fetch(`/api/admin/clients/${row.id}`, { method: "DELETE" });
                if (res.ok) onDeleted();
                else if (res.status === 409) {
                  const body = (await res.json().catch(() => null)) as {
                    error?: string;
                    invoiceCount?: number;
                  } | null;
                  setError(
                    body?.error === "client_has_invoices"
                      ? t.admin.clientsDeleteHasInvoices.replace("{n}", String(body.invoiceCount ?? ""))
                      : t.admin.clientsDeleteHasLinks,
                  );
                } else setError(await friendlyErrorText(res, locale));
              } catch {
                setError(await friendlyErrorText(null, locale));
              } finally {
                inFlight.current = false;
                setBusy(false);
              }
            }}
          >
            {t.admin.clientsDelete}
          </Button>
        </div>
      </div>
    </div>
  );
}

interface ClientInvoiceRow {
  id: string;
  number: string | null;
  status: string;
  totalAmount: string;
  currency: string;
  issueDate: string;
  validUntil: string;
  isExpired: boolean;
}

export function ClientInvoicesSection({
  clientId,
  t,
}: {
  clientId: string;
  t: ReturnType<typeof useLanguageStore.getState>["t"];
}) {
  const [rows, setRows] = useState<ClientInvoiceRow[] | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`/api/admin/invoices?clientId=${encodeURIComponent(clientId)}&limit=10`, {
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { invoices: ClientInvoiceRow[] };
        setRows(data.invoices);
      })
      .catch(() => setRows([]));
    return () => ctrl.abort();
  }, [clientId]);

  return (
    <section className="mb-5 rounded-lg border border-gray-200 bg-gray-50 p-3">
      <header className="mb-2 flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-600">
          {t.invoices.clientHistoryTitle}
        </h3>
        <Link
          href={`/admin/invoices/new?clientId=${clientId}`}
          prefetch={false}
          className="text-xs font-medium text-amber-700 hover:underline"
        >
          {t.invoices.clientHistoryNew}
        </Link>
      </header>
      {rows === null ? (
        <p className="text-xs text-gray-500">{t.invoices.listLoading}</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-gray-500">{t.invoices.clientHistoryEmpty}</p>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((r) => {
            const status =
              r.status === "ISSUED" && r.isExpired ? "EXPIRED" : r.status;
            return (
              <li key={r.id} className="flex items-center justify-between text-xs">
                <Link
                  href={`/admin/invoices/${r.id}`}
                  prefetch={false}
                  className="flex min-w-0 flex-1 items-center gap-2 text-gray-700 hover:text-gray-900"
                >
                  <span className="font-medium text-gray-900">
                    {r.number ?? "—"}
                  </span>
                  <span className="text-gray-500">
                    {new Date(r.issueDate).toLocaleDateString()}
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                      status === "DRAFT" && "bg-gray-100 text-gray-700",
                      status === "ISSUED" && "bg-amber-50 text-amber-800",
                      status === "PAID" && "bg-emerald-50 text-emerald-800",
                      status === "CANCELLED" && "bg-red-50 text-red-700",
                      status === "EXPIRED" && "bg-orange-50 text-orange-800",
                    )}
                  >
                    {status === "DRAFT"
                      ? t.invoices.statusDraft
                      : status === "ISSUED"
                        ? t.invoices.statusIssued
                        : status === "PAID"
                          ? t.invoices.statusPaid
                          : status === "CANCELLED"
                            ? t.invoices.statusCancelled
                            : t.invoices.statusExpired}
                  </span>
                </Link>
                <span className="font-semibold text-gray-900">
                  {r.totalAmount} {r.currency}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
