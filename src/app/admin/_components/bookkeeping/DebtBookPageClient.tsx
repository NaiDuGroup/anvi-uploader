"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import useSWR from "swr";
import { Banknote, ChevronRight, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useDebounce } from "@/hooks/useDebounce";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { fetcher } from "@/lib/swr/fetcher";
import { formatShortDate, getReconLabels } from "@/lib/reconciliation/labels";
import { getSettlementLabels } from "@/lib/settlements/labels";
import { getSimpleLabels } from "@/lib/settlements/simpleLabels";
import { getBookkeepingLabels } from "@/lib/bookkeeping/labels";
import { BOOKKEEPING_ROUTES, firmCardHref } from "@/lib/bookkeeping/nav";
import {
  CLIENT_FILTERS,
  SUPPLIER_FILTERS,
  debtExtras,
  invoiceCountOf,
  mainAmount,
  lastPaymentOf,
  matchesClientFilter,
  matchesQuery,
  matchesSupplierFilter,
  sortDebtRows,
  type ClientFilter,
  type DebtSide,
  type SupplierFilter,
} from "@/lib/bookkeeping/debtBook";
import type { DebtBookResponse, DebtBookRow } from "@/lib/bookkeeping/debtBookLoad";
import { canSendDebtReminders, isAccountant, isSuperAdmin } from "@/lib/roles";
import { getReminderLabels } from "@/lib/bookkeeping/reminderLabels";
import type { LastReminder } from "@/lib/bookkeeping/reminders";
import { cn } from "@/lib/utils";
import { DebtSortToggle, useDebtSort } from "../SettlementsWho";
import SettlementsCutoverHeader from "../SettlementsCutover";
import PosSettleModal, { type PosSettleTarget } from "../PosSettleModal";
import MoneyWithoutInvoiceList from "./MoneyWithoutInvoiceList";
import { ErrorLine, LoadingBlock, StatTile, useMoney } from "./ui";
import { ReminderDialog, ReminderState, RemindButton } from "./reminders";

export const DEBT_BOOK_API = "/api/admin/bookkeeping/debts";

const PAGE = 100;
const PHONE_PAGE = 40;
const TH = "px-3 py-3 text-left";
const TD = "px-3 py-2.5";

function daysTone(days: number | null, term: number): string {
  if (days === null) return "text-gray-400";
  if (days > term + 30) return "text-rose-700";
  if (days > term) return "text-amber-700";
  return "text-gray-700";
}

/**
 * The debt book: one row per company (IDNO) by the settlements balance.
 * `clients`: who owes us, overdue part, money we hold; `suppliers`: who we owe.
 */
export default function DebtBookPageClient({ side, role }: { side: DebtSide; role: string }) {
  const locale = useLanguageStore((s) => s.locale);
  const B = getBookkeepingLabels(locale);
  const K = B.book;
  const L = getSettlementLabels(locale);
  const S = getSimpleLabels(locale);
  const R = getReconLabels(locale);
  const money = useMoney(locale);
  const router = useRouter();
  const readOnly = isAccountant(role);
  const clients = side === "clients";
  const RL = getReminderLabels(locale);
  const [remindFor, setRemindFor] = useState<{ idno: string; name: string } | null>(null);

  const { data, error, mutate } = useSWR<DebtBookResponse>(DEBT_BOOK_API, fetcher, {
    revalidateOnFocus: false,
    keepPreviousData: true,
  });

  // `?filter=overdue` etc. (links from «Сегодня»).
  const urlFilter = useSearchParams()?.get("filter") ?? "";
  const [clientFilter, setClientFilter] = useState<ClientFilter>(() =>
    (CLIENT_FILTERS as readonly string[]).includes(urlFilter) ? (urlFilter as ClientFilter) : "owe_us",
  );
  const [supplierFilter, setSupplierFilter] = useState<SupplierFilter>(() =>
    (SUPPLIER_FILTERS as readonly string[]).includes(urlFilter) ? (urlFilter as SupplierFilter) : "we_owe",
  );
  const [sort, setSort] = useDebtSort(`book.${side}`);
  const [query, setQuery] = useState("");
  const debounced = useDebounce(query, 200);
  const [limit, setLimit] = useState(PAGE);
  const [phoneLimit, setPhoneLimit] = useState(PHONE_PAGE);
  const [settle, setSettle] = useState<PosSettleTarget | null>(null);
  const resetPaging = () => {
    setLimit(PAGE);
    setPhoneLimit(PHONE_PAGE);
  };

  const term = data?.paymentTermDays ?? 14;
  const interval = data?.reminderIntervalDays ?? 7;
  const reminderCtx = useMemo(
    () => ({
      last: new Map<string, LastReminder>(Object.entries(data?.reminders ?? {})),
      paused: new Set(data?.paused ?? []),
      now: new Date(),
      intervalDays: data?.reminderIntervalDays ?? 7,
    }),
    [data],
  );
  const sideRows = useMemo(() => (data?.rows ?? []).filter((r) => r.side === side), [data, side]);
  const searched = useMemo(() => sideRows.filter((r) => matchesQuery(r, debounced)), [sideRows, debounced]);
  const counts = useMemo(() => {
    if (clients) {
      return Object.fromEntries(CLIENT_FILTERS.map((f) => [f, searched.filter((r) => matchesClientFilter(r, f, reminderCtx)).length]));
    }
    return Object.fromEntries(SUPPLIER_FILTERS.map((f) => [f, searched.filter((r) => matchesSupplierFilter(r, f)).length]));
  }, [searched, clients, reminderCtx]);
  const filtered = useMemo(() => {
    const rows = searched.filter((r) =>
      clients ? matchesClientFilter(r, clientFilter, reminderCtx) : matchesSupplierFilter(r, supplierFilter),
    );
    return sortDebtRows(rows, sort) as DebtBookRow[];
  }, [searched, clients, clientFilter, supplierFilter, sort, reminderCtx]);

  // «#money» (from «Сегодня»): scroll to «Деньги без фактуры» once loaded.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!data || scrolled.current) return;
    scrolled.current = true;
    if (window.location.hash === "#money") {
      window.setTimeout(() => document.getElementById("money")?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
    }
  }, [data]);

  if (error && !data) return <ErrorLine text={B.common.loadError} />;
  if (!data) return <LoadingBlock />;

  const cs = data.clients;
  const ss = data.suppliers;
  const visible = filtered.slice(0, limit);
  const phoneVisible = filtered.slice(0, phoneLimit);
  const href = (r: DebtBookRow) => firmCardHref(r.idno, side);

  const D = B.debtSplit;
  const startDay = data.cutover?.startDate ?? null;
  /** Client owing us: the current debt is the main number, prior years / unsigned apart. */
  const owing = (r: DebtBookRow) => clients && r.balance > 0.005;
  /** Table cell: the bare amount on the usual side, words only for the other side. */
  const cellText = (r: DebtBookRow) => {
    if (Math.abs(r.balance) < 0.005) return K.settled;
    if (owing(r)) return money(mainAmount(r));
    const usual = clients ? r.balance > 0 : r.balance < 0;
    return usual ? money(Math.abs(r.balance)) : amountText(r);
  };
  const amountText = (r: DebtBookRow) =>
    Math.abs(r.balance) < 0.005
      ? K.settled
      : owing(r)
        ? K.oweUs(money(mainAmount(r)))
        : r.balance > 0
          ? K.oweUs(money(r.balance))
          : K.weOweThem(money(-r.balance));
  /** «+ прошлые годы» / «+ не подписаны» lines and the duplicate chip under a client's amount. */
  const extrasOf = (r: DebtBookRow, align: "left" | "right") => {
    if (!owing(r)) return null;
    const x = debtExtras(r);
    if (x.prior < 0.005 && x.unsigned < 0.005) return null;
    return (
      <span className={cn("block text-[11px] font-normal leading-4 text-gray-500", align === "right" ? "text-right" : "")}>
        {x.prior >= 0.005 ? <span className="block whitespace-nowrap">{D.prior(money(x.prior))}</span> : null}
        {x.unsigned >= 0.005 ? <span className="block whitespace-nowrap">{D.unsigned(money(x.unsigned))}</span> : null}
        {x.duplicate >= 0.005 ? (
          <span
            className="mt-0.5 inline-block rounded-full bg-orange-50 px-1.5 py-0.5 text-[10px] font-medium text-orange-800 ring-1 ring-orange-200"
            title={D.duplicateChip}
          >
            {D.duplicates(money(x.duplicate))}
          </span>
        ) : null}
      </span>
    );
  };
  // Clients: + they owe us (amber), − we hold their money (sky). Suppliers: what we owe (rose), paid ahead (violet).
  const amountTone = (r: DebtBookRow) =>
    Math.abs(r.balance) < 0.005 || (owing(r) && mainAmount(r) < 0.005)
      ? "text-gray-400"
      : clients
        ? r.balance > 0
          ? "text-amber-700"
          : "text-sky-700"
        : r.balance < 0
          ? "text-rose-700"
          : "text-violet-700";
  const canSettle = (r: DebtBookRow) => clients && !readOnly && isSuperAdmin(role) && r.balance > 0.005;
  const openSettle = (r: DebtBookRow) => setSettle({ buyerIdno: r.idno, clientName: r.name, amount: r.balance.toFixed(2) });
  // A debt made only of invoices that look like duplicates is not asked for.
  const canRemind = (r: DebtBookRow) =>
    clients && canSendDebtReminders(role) && r.balance - debtExtras(r).duplicate > 0.005;
  const lastOf = (r: DebtBookRow) => (clients ? data.reminders[r.idno] ?? null : null);
  const isPaused = (r: DebtBookRow) => reminderCtx.paused.has(r.idno);

  const chips = clients
    ? CLIENT_FILTERS.map((f) => ({
        key: f,
        label: f === "remind" ? RL.chip(interval) : K.clientFilters[f],
        active: clientFilter === f,
        onClick: () => setClientFilter(f),
      }))
    : SUPPLIER_FILTERS.map((f) => ({
        key: f,
        label: K.supplierFilters[f],
        active: supplierFilter === f,
        onClick: () => setSupplierFilter(f),
      }));

  return (
    <div className="space-y-4">
      {/* Top numbers */}
      {clients ? (
        <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
          <StatTile
            label={K.clientTiles.oweUs}
            value={money(cs.oweUsCurrent)}
            sub={[startDay ? D.since(startDay) : null, B.common.companies(cs.oweUsCurrentCount)].filter(Boolean).join(" · ")}
            extra={[
              cs.oweUsPrior > 0.005 && D.prior(money(cs.oweUsPrior)),
              cs.oweUsUnsigned > 0.005 && D.unsigned(money(cs.oweUsUnsigned)),
              cs.oweUsDuplicate > 0.005 && D.duplicates(money(cs.oweUsDuplicate)),
              // The chip «Нам должны N» counts every firm owing; say why the tile's count is smaller.
              cs.oweUsCount !== cs.oweUsCurrentCount && D.allFirms(B.common.companies(cs.oweUsCount)),
            ]}
            tone="text-amber-700"
            active={clientFilter === "owe_us"}
            onClick={() => {
              setClientFilter("owe_us");
              resetPaging();
            }}
          />
          <StatTile
            label={K.clientTiles.overdue(term)}
            value={money(cs.overdue)}
            sub={B.common.companies(cs.overdueCount)}
            tone="text-rose-700"
            active={clientFilter === "overdue"}
            onClick={() => {
              setClientFilter("overdue");
              setSort("age");
              resetPaging();
            }}
          />
          <StatTile
            label={K.clientTiles.weOwe}
            value={money(cs.weOwe)}
            sub={B.common.companies(cs.weOweCount)}
            tone="text-sky-700"
            active={clientFilter === "we_owe"}
            onClick={() => {
              setClientFilter("we_owe");
              resetPaging();
            }}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 lg:grid-cols-3">
          <StatTile
            label={K.supplierTiles.weOwe}
            value={money(ss.weOwe)}
            sub={B.common.companies(ss.weOweCount)}
            tone="text-rose-700"
            active={supplierFilter === "we_owe"}
            onClick={() => {
              setSupplierFilter("we_owe");
              resetPaging();
            }}
          />
          <StatTile
            label={K.supplierTiles.overpaid}
            value={money(ss.overpaid)}
            sub={B.common.companies(ss.overpaidCount)}
            tone="text-violet-700"
            active={supplierFilter === "overpaid"}
            onClick={() => {
              setSupplierFilter("overpaid");
              resetPaging();
            }}
          />
        </div>
      )}

      <SettlementsCutoverHeader
        cutover={data.cutover}
        paymentTermDays={data.paymentTermDays}
        T={L.cutover}
        locale={locale}
        canEdit={isSuperAdmin(role)}
        onSaved={() => mutate()}
      />

      {/* Chips + search + sort */}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="-mx-1 flex gap-1 overflow-x-auto pb-1 md:flex-wrap md:overflow-visible md:pb-0">
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => {
                c.onClick();
                resetPaging();
              }}
              aria-pressed={c.active}
              className={cn(
                "mx-0.5 shrink-0 whitespace-nowrap rounded-full px-3 py-2 text-xs font-medium ring-1 transition md:py-1",
                c.active ? "bg-gray-900 text-white ring-gray-900" : "bg-white text-gray-600 ring-gray-200 hover:text-gray-900",
              )}
            >
              {c.label} <span className="opacity-60">{counts[c.key] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <DebtSortToggle
            value={sort}
            onChange={(s) => {
              setSort(s);
              resetPaging();
            }}
            S={S}
          />
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                resetPaging();
              }}
              placeholder={K.search}
              className="h-10 pl-8 md:h-9"
              aria-label={K.search}
            />
          </div>
        </div>
      </div>

      <p className="text-xs text-gray-500">
        {K.rowsCount(filtered.length)} · {clients ? K.termNote(term) : K.supplierNote}
        {clients ? <span className="mt-0.5 block">{D.hint}</span> : null}
      </p>

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-gray-200 bg-white py-10 text-center text-sm text-gray-500">{K.empty}</p>
      ) : (
        <>
          {/* Phone: cards */}
          <ul className="space-y-2 md:hidden">
            {phoneVisible.map((r) => {
              const last = lastPaymentOf(r, side);
              return (
                <li key={r.idno} className="rounded-xl border border-gray-200 bg-white shadow-sm">
                  <Link href={href(r)} className="flex items-start justify-between gap-3 p-3">
                    <span className="min-w-0">
                      <span className="block break-words font-medium text-gray-900">{r.name}</span>
                      <span className="block text-xs text-gray-500">{r.idno}</span>
                      <span className="mt-1 block text-xs text-gray-500">
                        {[
                          r.debtDays !== null ? K.ageDays(r.debtDays) : null,
                          last ? K.lastPayment(formatShortDate(last)) : K.noPayments,
                          B.common.invoices(invoiceCountOf(r, side)),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className={cn("block whitespace-nowrap text-sm font-semibold tabular-nums", amountTone(r))}>
                        {amountText(r)}
                      </span>
                      {extrasOf(r, "right")}
                      {r.overdue > 0.005 ? (
                        <span className="block whitespace-nowrap text-xs font-medium text-rose-700">
                          {K.overdueOf(money(r.overdue))}
                        </span>
                      ) : null}
                      {r.overdue > 0.005 || lastOf(r) ? (
                        <ReminderState last={lastOf(r)} showNever={!isPaused(r)} className="mt-0.5 justify-end" />
                      ) : null}
                      {isPaused(r) ? <span className="block text-xs text-amber-700">{RL.contacts.pausedBadge}</span> : null}
                    </span>
                  </Link>
                  {canSettle(r) || canRemind(r) ? (
                    <div className="flex gap-2 border-t border-gray-100 px-3 py-2">
                      {canRemind(r) ? (
                        <RemindButton label={RL.remind} onClick={() => setRemindFor({ idno: r.idno, name: r.name })} className="min-h-10 flex-1" />
                      ) : null}
                      {canSettle(r) ? (
                        <Button size="sm" variant="outline" className="min-h-10 flex-1" onClick={() => openSettle(r)}>
                          <Banknote className="mr-1 h-4 w-4" />
                          {K.settlePos}
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {filtered.length > phoneLimit ? (
            <Button variant="outline" className="min-h-10 w-full md:hidden" onClick={() => setPhoneLimit(phoneLimit + PHONE_PAGE)}>
              {K.showMore(Math.min(PHONE_PAGE, filtered.length - phoneLimit))}
            </Button>
          ) : null}

          {/* Tablet / desktop: table */}
          <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-gray-100 bg-gray-50/80 text-xs font-semibold uppercase tracking-wider text-gray-500">
                <tr>
                  <th className={TH}>{K.colCompany}</th>
                  <th className={cn(TH, "text-right")}>{clients ? K.clientTiles.oweUs : K.supplierTiles.weOwe}</th>
                  {clients ? <th className={cn(TH, "text-right")}>{K.colOverdue}</th> : null}
                  <th className={cn(TH, "text-right")}>{K.colAge}</th>
                  <th className={cn(TH, "hidden lg:table-cell")}>{K.colLastPayment}</th>
                  <th className={cn(TH, "text-right")}>{K.colInvoices}</th>
                  <th className={cn(TH, "w-10")}>
                    <span className="sr-only">{B.common.open}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {visible.map((r) => {
                  const last = lastPaymentOf(r, side);
                  return (
                    <tr
                      key={r.idno}
                      className="cursor-pointer hover:bg-gray-50/60"
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("a,button")) return;
                        router.push(href(r));
                      }}
                    >
                      <td className={TD}>
                        <Link href={href(r)} className="block font-medium text-gray-900 hover:underline">
                          {r.name}
                        </Link>
                        <span className="block text-xs text-gray-500">{r.idno}</span>
                      </td>
                      <td className={cn(TD, "whitespace-nowrap text-right font-semibold tabular-nums", amountTone(r))}>
                        {cellText(r)}
                        {extrasOf(r, "right")}
                      </td>
                      {clients ? (
                        <td className={cn(TD, "whitespace-nowrap text-right tabular-nums")}>
                          {r.overdue > 0.005 ? (
                            <span className="font-medium text-rose-700">{money(r.overdue)}</span>
                          ) : (
                            <span className="text-gray-300">—</span>
                          )}
                          {r.overdue > 0.005 || lastOf(r) ? (
                            <span className="block">
                              {isPaused(r) ? (
                                <span className="text-[11px] text-amber-700">{RL.contacts.pausedBadge}</span>
                              ) : (
                                <ReminderState last={lastOf(r)} showNever className="text-[11px]" />
                              )}
                            </span>
                          ) : null}
                        </td>
                      ) : null}
                      <td className={cn(TD, "whitespace-nowrap text-right")}>
                        {r.debtDays !== null ? (
                          <span title={L.age.since(formatShortDate(r.debtSince))}>
                            <span className={cn("font-semibold tabular-nums", clients ? daysTone(r.debtDays, term) : "text-gray-700")}>
                              {K.ageDays(r.debtDays)}
                            </span>
                            <span className="block text-[11px] text-gray-400">{formatShortDate(r.debtSince)}</span>
                          </span>
                        ) : (
                          <span className="text-gray-300">—</span>
                        )}
                      </td>
                      <td className={cn(TD, "hidden whitespace-nowrap text-gray-600 lg:table-cell")}>
                        {last ? formatShortDate(last) : <span className="text-gray-400">{K.noPayments}</span>}
                      </td>
                      <td className={cn(TD, "text-right tabular-nums text-gray-600")}>{invoiceCountOf(r, side)}</td>
                      <td className={cn(TD, "whitespace-nowrap text-right")}>
                        {canSettle(r) || canRemind(r) ? (
                          <span className="inline-flex items-center gap-0.5">
                            {canRemind(r) ? (
                              <RemindButton compact label={RL.remindTitle(r.name)} onClick={() => setRemindFor({ idno: r.idno, name: r.name })} />
                            ) : null}
                            {canSettle(r) ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-8 w-8 p-0 text-gray-400 hover:text-gray-800"
                                title={K.settlePos}
                                aria-label={`${K.settlePos}: ${r.name}`}
                                onClick={() => openSettle(r)}
                              >
                                <Banknote className="h-4 w-4" />
                              </Button>
                            ) : null}
                          </span>
                        ) : (
                          <ChevronRight className="ml-auto h-4 w-4 text-gray-300" aria-hidden />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filtered.length > limit ? (
            <div className="hidden justify-center md:flex">
              <Button variant="outline" size="sm" onClick={() => setLimit(limit + PAGE)}>
                {K.showMore(Math.min(PAGE, filtered.length - limit))}
              </Button>
            </div>
          ) : null}
        </>
      )}

      {clients ? <MoneySection data={data} readOnly={readOnly} onChanged={() => mutate()} /> : null}

      <p className="text-xs text-gray-500">
        <Link href={BOOKKEEPING_ROUTES.docsBalances} className="text-sky-700 hover:underline">
          {K.balancesLink}
        </Link>
      </p>

      {remindFor ? (
        <ReminderDialog
          idno={remindFor.idno}
          name={remindFor.name}
          canSend={canSendDebtReminders(role)}
          onClose={() => setRemindFor(null)}
          onChanged={() => void mutate()}
        />
      ) : null}

      {settle ? (
        <PosSettleModal
          L={R}
          locale={locale}
          row={settle}
          onClose={() => setSettle(null)}
          onSettled={async () => {
            setSettle(null);
            await mutate();
          }}
          onChanged={async () => {
            await mutate();
          }}
        />
      ) : null}
    </div>
  );
}

function MoneySection({
  data,
  readOnly,
  onChanged,
}: {
  data: DebtBookResponse;
  readOnly: boolean;
  onChanged: () => Promise<unknown>;
}) {
  const locale = useLanguageStore((s) => s.locale);
  const M = getBookkeepingLabels(locale).money;
  const money = useMoney(locale);
  const open = data.money.filter((m) => !m.decision);
  const decided = data.money.filter((m) => m.decision);
  const total = open.reduce((t, m) => t + m.withoutInvoice, 0);
  return (
    <section id="money" className="scroll-mt-40 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900">
          {M.title}
          {open.length > 0 ? (
            <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-sky-800">{open.length}</span>
          ) : null}
        </h2>
        {open.length > 0 ? <span className="text-sm font-semibold tabular-nums text-sky-700">{money(total)}</span> : null}
      </div>
      <p className="mt-0.5 text-sm text-gray-500">{M.hint}</p>
      <div className="mt-3">
        {open.length === 0 ? (
          <p className="text-sm text-gray-500">{M.empty}</p>
        ) : (
          <MoneyWithoutInvoiceList items={open} readOnly={readOnly} onChanged={onChanged} />
        )}
      </div>
      {decided.length > 0 ? (
        <details className="mt-4 border-t border-gray-100 pt-3">
          <summary className="min-h-10 cursor-pointer text-sm font-medium text-gray-600 md:min-h-0">
            {M.decidedTitle(decided.length)}
          </summary>
          <div className="mt-3">
            <MoneyWithoutInvoiceList items={decided} readOnly={readOnly} onChanged={onChanged} />
          </div>
        </details>
      ) : null}
    </section>
  );
}
