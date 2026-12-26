"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import Link from "next/link";
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight, Loader2, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { MenuSelect } from "@/components/ui/MenuSelect";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { useDebounce } from "@/hooks/useDebounce";
import { fetcher } from "@/lib/swr/fetcher";
import { formatMoney, formatShortDate } from "@/lib/reconciliation/labels";
import {
  getSettlementLabels,
  SETTLEMENT_FILTERS,
  type SettlementFilter,
  type SettlementLabels,
} from "@/lib/settlements/labels";
import {
  COUNTERPARTY_CATEGORIES,
  type AgingBucket,
  type CounterpartyCategoryCode,
  type LedgerEntry,
  type SettlementLedgerResponse,
  type SettlementRow,
  type SettlementsResponse,
  type SettlementState,
} from "@/lib/settlements/types";
import { cn } from "@/lib/utils";
import SettlementsCardPayments from "./SettlementsCardPayments";
import SettlementsChecks from "./SettlementsChecks";
import SettlementsJournal from "./SettlementsJournal";
import { DebtSortToggle, useDebtSort } from "./SettlementsWho";
import { useRouter } from "next/navigation";
import { BOOKKEEPING_ROUTES } from "@/lib/bookkeeping/nav";
import { useAccountantQuestions } from "./accountantQuestions/questionsApi";
import { compareByAmount, ledgerKindText } from "@/lib/settlements/simple";
import { getSimpleLabels } from "@/lib/settlements/simpleLabels";
import { canManageAccountantQuestions, isAccountant, isSuperAdmin } from "@/lib/roles";
import SettlementsCutoverHeader from "./SettlementsCutover";
import { getSettlementExtraLabels, type SettlementExtraLabels, type SettlementsView } from "@/lib/settlements/checkLabels";
import type { CheckSignal } from "@/lib/settlements/types";
import { readOnlyTitle, useBookkeepingReadOnly } from "./bookkeeping/readOnly";
import { debtSplitLine, getBookkeepingLabels } from "@/lib/bookkeeping/labels";

const PAGE = 100;
/** Phone card list grows 50 at a time (each card is tall). */
const PHONE_PAGE = 50;
const TH = "px-3 py-3 text-left";
const TD = "px-3 py-2.5";

const STATE_PILL: Record<SettlementState, string> = {
  they_owe: "bg-amber-50 text-amber-800 ring-amber-200",
  we_owe: "bg-rose-50 text-rose-800 ring-rose-200",
  we_overpaid: "bg-violet-50 text-violet-800 ring-violet-200",
  they_overpaid: "bg-sky-50 text-sky-800 ring-sky-200",
  settled: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  unclassified: "bg-gray-100 text-gray-700 ring-gray-200",
  service: "bg-gray-50 text-gray-500 ring-gray-200",
};

/** Pages built from this screen (stage 1): «Документы → Сальдо всех фирм / Журнал действий», «Клиенты → Проверить ошибки». */
export type SettlementsPageView = Exclude<SettlementsView, "who">;

/** `searching`: a search query is set — «Все» then includes service rows (bank, taxes…). */
export function matchesFilter(
  row: SettlementRow,
  filter: SettlementFilter,
  checkIdnos: ReadonlySet<string> | null,
  searching = false,
): boolean {
  switch (filter) {
    case "all":
      return searching || row.state !== "service";
    case "check":
      return checkIdnos ? checkIdnos.has(row.idno) : row.flags.length > 0;
    case "they_overpaid":
      // «Мы должны клиентам»: like «Клиенты», also money from a firm without a category.
      return row.state === "they_overpaid" || (row.state === "unclassified" && row.balance < -0.005);
    default:
      return row.state === filter;
  }
}

export type AgeFilter = "all" | "gt30" | "gt60" | "gt180";
const AGE_FILTERS: AgeFilter[] = ["all", "gt30", "gt60", "gt180"];
const AGE_MIN: Record<AgeFilter, number> = { all: -1, gt30: 30, gt60: 60, gt180: 180 };
/** Buckets (by index in AGING_BUCKETS) a «> N дней» chip covers. */
const AGE_FROM_BUCKET: Record<Exclude<AgeFilter, "all">, number> = { gt30: 1, gt60: 2, gt180: 4 };

export function matchesAge(row: SettlementRow, f: AgeFilter): boolean {
  if (f === "all") return true;
  return row.debtDays !== null && row.debtDays > AGE_MIN[f];
}

/** Days desc (or asc), undated rows last, then the bigger balance. */
export function compareDebtDays(a: SettlementRow, b: SettlementRow, dir: "asc" | "desc"): number {
  if (a.debtDays === null || b.debtDays === null) {
    if (a.debtDays !== b.debtDays) return a.debtDays === null ? 1 : -1;
  } else if (a.debtDays !== b.debtDays) {
    return dir === "desc" ? b.debtDays - a.debtDays : a.debtDays - b.debtDays;
  }
  return Math.abs(b.balance) - Math.abs(a.balance);
}

export function debtDaysClass(days: number): string {
  if (days > 60) return "text-rose-700";
  if (days > 30) return "text-amber-700";
  return "text-gray-700";
}

export function balanceClass(n: number): string {
  if (n > 0) return "text-amber-700";
  if (n < 0) return "text-rose-700";
  return "text-gray-400";
}

export default function SettlementsPageClient({ role, view }: { role: string; view: SettlementsPageView }) {
  const locale = useLanguageStore((s) => s.locale);
  const L = getSettlementLabels(locale);
  const X = getSettlementExtraLabels(locale);
  const S = getSimpleLabels(locale);
  const money = (n: number) => formatMoney(n.toFixed(2), "MDL", locale);
  /** The accountant only reads: no «Проверено», matching runs or new questions. */
  const readOnly = isAccountant(role);
  const canAsk = canManageAccountantQuestions(role);

  const router = useRouter();
  const [journalIdno, setJournalIdno] = useState<string>("");
  useEffect(() => {
    const idno = new URLSearchParams(window.location.search).get("idno");
    if (idno) setJournalIdno(idno);
  }, []);

  const [filter, setFilterState] = useState<SettlementFilter>("all");
  const [ageFilter, setAgeFilter] = useState<AgeFilter>("all");
  /** «Дней долга» column sort; null = default (the «По сумме | По сроку» toggle on a debt tile, else server order). */
  const [daysSort, setDaysSort] = useState<"asc" | "desc" | null>(null);
  function setFilter(f: SettlementFilter) {
    setFilterState(f);
    setAgeFilter("all");
    setDaysSort(null);
  }
  const debtTile = filter === "they_owe" || filter === "we_owe";
  const [debtSort, setDebtSort] = useDebtSort(debtTile ? filter : null);
  const effectiveSort: "asc" | "desc" | null = daysSort ?? (debtTile && debtSort === "age" ? "desc" : null);
  const [query, setQuery] = useState("");
  const debounced = useDebounce(query, 200);
  const [limit, setLimitState] = useState(PAGE);
  const [phoneLimit, setPhoneLimit] = useState(PHONE_PAGE);
  /** Any limit change from a filter/search resets the phone list too. */
  function setLimit(n: number) {
    setLimitState(n);
    setPhoneLimit(PHONE_PAGE);
  }
  const [expanded, setExpanded] = useState<string | null>(null);
  const [savingIdno, setSavingIdno] = useState<string | null>(null);

  const { data, error, isLoading, mutate } = useSWR<SettlementsResponse>(
    "/api/admin/settlements",
    fetcher,
    { revalidateOnFocus: false, keepPreviousData: true },
  );

  const signalsByIdno = useMemo(() => {
    if (!data?.checks) return null;
    const map = new Map<string, CheckSignal[]>();
    for (const sig of data.checks.signals) {
      if (sig.dismissal || !sig.idno) continue;
      const list = map.get(sig.idno) ?? [];
      list.push(sig);
      map.set(sig.idno, list);
    }
    return map;
  }, [data]);
  const checkIdnos = useMemo(() => (signalsByIdno ? new Set(signalsByIdno.keys()) : null), [signalsByIdno]);
  const names = useMemo(() => new Map((data?.rows ?? []).map((r) => [r.idno, r.name])), [data]);

  // With a query the chips count (and «Все» shows) matches across all rows, service ones included.
  const searched = useMemo(() => {
    const q = debounced.trim().toLowerCase();
    const rows = data?.rows ?? [];
    return q ? rows.filter((r) => r.name.toLowerCase().includes(q) || r.idno.includes(q)) : rows;
  }, [data, debounced]);
  const searching = debounced.trim() !== "";

  const filtered = useMemo(() => {
    const rows = searched.filter(
      (r) => matchesFilter(r, filter, checkIdnos, searching) && (!debtTile || matchesAge(r, ageFilter)),
    );
    if (effectiveSort) return [...rows].sort((a, b) => compareDebtDays(a, b, effectiveSort));
    return debtTile ? [...rows].sort(compareByAmount) : rows;
  }, [searched, filter, checkIdnos, searching, debtTile, ageFilter, effectiveSort]);

  const { data: questionsData } = useAccountantQuestions("active");
  // «#card-payments» (from «Проверить ошибки»): scroll once the list is there.
  const hasData = Boolean(data);
  useEffect(() => {
    if (!hasData || view !== "balances" || window.location.hash !== "#card-payments") return;
    window.setTimeout(() => document.getElementById("card-payments")?.scrollIntoView({ behavior: "smooth" }), 100);
  }, [hasData, view]);

  const counts = useMemo(() => {
    const out = {} as Record<SettlementFilter, number>;
    for (const f of SETTLEMENT_FILTERS) {
      out[f] = searched.filter((r) => matchesFilter(r, f, checkIdnos, searching)).length;
    }
    return out;
  }, [searched, checkIdnos, searching]);

  const visible = filtered.slice(0, limit);
  const phoneVisible = filtered.slice(0, phoneLimit);

  async function saveCategory(row: CategoryTarget, value: string) {
    const category: CounterpartyCategoryCode | null = value === "" ? null : (value as CounterpartyCategoryCode);
    setSavingIdno(row.idno);
    try {
      const res = await fetch("/api/admin/settlements/category", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idno: row.idno, category }),
      });
      if (!res.ok) throw new Error(String(res.status));
      await mutate();
    } catch {
      toast.error(L.saveError);
    } finally {
      setSavingIdno(null);
    }
  }

  const summary = data?.summary;
  // The same split as on «Сегодня» / «Клиенты» under the one big «Нам должны».
  const theyOweSplit = summary
    ? debtSplitLine(getBookkeepingLabels(locale).debtSplit, money, {
        current: summary.theyOweCurrent,
        prior: summary.theyOwePrior,
        unsigned: summary.theyOweUnsigned,
        startDay: data?.cutover?.startDate ?? null,
      })
    : "";
  const cards: Array<{ label: string; value: string; tone: string; sub?: string; onClick: () => void }> = summary
    ? [
        {
          label: L.sumTheyOwe,
          value: money(summary.theyOwe),
          tone: "text-amber-700",
          sub: theyOweSplit || undefined,
          onClick: () => setFilter("they_owe"),
        },
        { label: L.sumWeOwe, value: money(summary.weOwe), tone: "text-rose-700", onClick: () => setFilter("we_owe") },
        { label: L.sumWeOverpaid, value: money(summary.weOverpaid), tone: "text-violet-700", onClick: () => setFilter("we_overpaid") },
        { label: L.sumTheyOverpaid, value: money(summary.theyOverpaid), tone: "text-sky-700", onClick: () => setFilter("they_overpaid") },
        { label: L.sumCheck, value: String(summary.checkCount), tone: "text-orange-700", onClick: () => router.push(BOOKKEEPING_ROUTES.clientsChecks) },
        { label: L.sumUnclassified, value: String(summary.unclassifiedCount), tone: "text-gray-700", onClick: () => setFilter("unclassified") },
      ]
    : [];

  return (
    <div>
      {view === "balances" ? (
        <SettlementsCutoverHeader
          cutover={data?.cutover}
          paymentTermDays={data?.paymentTermDays}
          T={L.cutover}
          locale={locale}
          canEdit={isSuperAdmin(role)}
          onSaved={() => mutate()}
        />
      ) : null}

      {view === "journal" ? (
        <SettlementsJournal X={X} money={money} initialIdno={journalIdno} names={names} />
      ) : null}

      {view === "checks" && !data ? (
        error ? (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{L.loadError}</p>
        ) : (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
          </div>
        )
      ) : null}

      {view === "checks" && data ? (
        <SettlementsChecks
          checks={data.checks}
          X={X}
          S={S}
          money={money}
          questions={questionsData?.questions ?? null}
          readOnly={readOnly}
          canAsk={canAsk}
          onChanged={() => mutate()}
          onOpenCardPayments={() => router.push(`${BOOKKEEPING_ROUTES.docsBalances}#card-payments`)}
        />
      ) : null}

      {view === "balances" ? (
      <>
      <p className="mb-4 max-w-3xl text-sm text-gray-500">{L.hint}</p>

      {error ? (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{L.loadError}</p>
      ) : null}

      {isLoading && !data ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
        </div>
      ) : null}

      {summary ? (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {cards.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => {
                  c.onClick();
                  setLimit(PAGE);
                }}
                className="rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-left shadow-sm transition hover:border-gray-300"
              >
                <div className="text-xs text-gray-500">{c.label}</div>
                <div className={cn("mt-0.5 text-base font-semibold tabular-nums sm:text-lg", c.tone)}>{c.value}</div>
                {c.sub ? <div className="mt-0.5 text-[11px] leading-4 text-gray-500">{c.sub}</div> : null}
              </button>
            ))}
          </div>

          {debtTile ? (
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="text-xs text-gray-500">{S.who.sortTitle}:</span>
              <DebtSortToggle
                value={debtSort}
                onChange={(s) => {
                  setDebtSort(s);
                  setDaysSort(null);
                  setLimit(PAGE);
                }}
                S={S}
              />
            </div>
          ) : null}

          {debtTile ? (
            <DebtAgePanel
              buckets={filter === "they_owe" ? summary.theyOweAging : summary.weOweAging}
              total={filter === "they_owe" ? summary.theyOwe : summary.weOwe}
              totalCount={filter === "they_owe" ? summary.theyOweCount : summary.weOweCount}
              tone={filter === "they_owe" ? "text-amber-700" : "text-rose-700"}
              value={ageFilter}
              onChange={(f) => {
                setAgeFilter(f);
                setLimit(PAGE);
              }}
              L={L}
              money={money}
            />
          ) : null}

          {summary.purchasesWithoutTotals > 0 ? (
            <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{L.purchasesWithoutTotals(summary.purchasesWithoutTotals)}</span>
            </div>
          ) : null}

          {data?.cardPayments ? (
            <div id="card-payments" className="scroll-mt-4">
              <SettlementsCardPayments
                data={data.cardPayments}
                parties={data.rows}
                L={L}
                money={money}
                onSaved={() => mutate()}
              />
            </div>
          ) : null}

          <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
            <div className="-mx-1 flex gap-1 overflow-x-auto pb-1 md:flex-wrap md:overflow-visible md:pb-0">
              {SETTLEMENT_FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => {
                    setFilter(f);
                    setLimit(PAGE);
                  }}
                  className={cn(
                    "mx-0.5 shrink-0 whitespace-nowrap rounded-full px-3 py-2 text-xs font-medium ring-1 transition md:py-1",
                    filter === f
                      ? "bg-gray-900 text-white ring-gray-900"
                      : "bg-white text-gray-600 ring-gray-200 hover:text-gray-900",
                  )}
                >
                  {L.filters[f]} <span className="opacity-60">{counts[f]}</span>
                </button>
              ))}
            </div>
            <div className="relative w-full lg:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setLimit(PAGE);
                }}
                placeholder={L.search}
                className="pl-8"
              />
            </div>
          </div>

          <p className="mb-2 text-xs text-gray-500">{L.rowsCount(filtered.length)}</p>

          {filtered.length === 0 ? (
            <p className="py-12 text-center text-sm text-gray-500">{L.empty}</p>
          ) : (
            <>
              {/* Phone: cards */}
              <div className="space-y-2 md:hidden">
                {phoneVisible.map((row) => (
                  <div key={row.idno} className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
                    <button
                      type="button"
                      className="flex w-full items-start justify-between gap-2 text-left"
                      onClick={() => setExpanded(expanded === row.idno ? null : row.idno)}
                    >
                      <div className="min-w-0">
                        <div className="break-words font-medium text-gray-900">{row.name}</div>
                        <div className="text-xs text-gray-500">{row.idno}</div>
                      </div>
                      <div className="shrink-0 whitespace-nowrap text-right">
                        <div className={cn("font-semibold tabular-nums", balanceClass(row.balance))}>{money(row.balance)}</div>
                        {row.debtDays !== null ? (
                          <div className={cn("text-xs font-medium tabular-nums", debtDaysClass(row.debtDays))}>
                            {L.age.daysShort(row.debtDays)}
                          </div>
                        ) : null}
                      </div>
                    </button>
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      <StatePill row={row} L={L} flagged={checkIdnos ? checkIdnos.has(row.idno) : row.flags.length > 0} />
                      <AmountBadges row={row} L={L} />
                    </div>
                    <PhoneAmounts row={row} L={L} money={money} />
                    <div className="mt-2">
                      <CategorySelect row={row} L={L} saving={savingIdno === row.idno} onChange={saveCategory} />
                    </div>
                    {expanded === row.idno ? (
                      <div className="mt-3 border-t border-gray-100 pt-3">
                        <RowDetails row={row} L={L} X={X} money={money} signals={signalsByIdno ? signalsByIdno.get(row.idno) ?? [] : null} />
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>

              {/* Tablet / desktop: table */}
              <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm md:block">
                <table className="w-full text-sm">
                  <thead className="border-b border-gray-100 bg-gray-50/80 text-xs font-semibold uppercase tracking-wider text-gray-500">
                    <tr>
                      <th className={TH}>{L.colParty}</th>
                      <th className={cn(TH, "text-right")}>{L.colSalesInvoiced}</th>
                      <th className={cn(TH, "text-right")}>{L.colReceived}</th>
                      <th className={cn(TH, "text-right")}>{L.colPurchasesInvoiced}</th>
                      <th className={cn(TH, "text-right")}>{L.colPaid}</th>
                      <th className={cn(TH, "text-right")}>{L.colBalance}</th>
                      <th className={cn(TH, "text-right")} aria-sort={effectiveSort === "asc" ? "ascending" : effectiveSort === "desc" ? "descending" : "none"}>
                        <button
                          type="button"
                          title={L.age.colHint}
                          onClick={() => setDaysSort(effectiveSort === "desc" ? "asc" : "desc")}
                          className="inline-flex items-center gap-1 whitespace-nowrap uppercase tracking-wider hover:text-gray-900"
                        >
                          {L.age.col}
                          {effectiveSort === "desc" ? (
                            <ArrowDown className="h-3.5 w-3.5" />
                          ) : effectiveSort === "asc" ? (
                            <ArrowUp className="h-3.5 w-3.5" />
                          ) : (
                            <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
                          )}
                        </button>
                      </th>
                      <th className={TH}>{L.colState}</th>
                      <th className={TH}>{L.colCategory}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {visible.map((row) => {
                      const open = expanded === row.idno;
                      return (
                        <Fragment key={row.idno}>
                          <tr className={cn("hover:bg-gray-50/60", open && "bg-gray-50/60")}>
                            <td className={TD}>
                              <button
                                type="button"
                                className="flex items-start gap-1.5 text-left"
                                onClick={() => setExpanded(open ? null : row.idno)}
                              >
                                {open ? (
                                  <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                                ) : (
                                  <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                                )}
                                <span>
                                  <span className="block font-medium text-gray-900">{row.name}</span>
                                  <span className="block text-xs text-gray-500">{row.idno}</span>
                                </span>
                              </button>
                            </td>
                            <td className={cn(TD, "text-right tabular-nums")}>{money(row.salesInvoiced)}</td>
                            <td className={cn(TD, "text-right tabular-nums")}>{money(row.receivedFromThem)}</td>
                            <td className={cn(TD, "text-right tabular-nums")}>{money(row.purchasesInvoiced)}</td>
                            <td className={cn(TD, "text-right tabular-nums")}>
                              {money(row.paidToThem)}
                              <PaidParts row={row} L={L} money={money} />
                            </td>
                            <td className={cn(TD, "text-right font-semibold tabular-nums", balanceClass(row.balance))}>
                              <span className="whitespace-nowrap">{money(row.balance)}</span>
                              <span className="mt-0.5 flex flex-wrap justify-end gap-1 font-normal">
                                <AmountBadges row={row} L={L} />
                              </span>
                            </td>
                            <td className={cn(TD, "text-right")}>
                              <DebtDaysCell row={row} L={L} />
                            </td>
                            <td className={TD}>
                              <StatePill row={row} L={L} flagged={checkIdnos ? checkIdnos.has(row.idno) : row.flags.length > 0} />
                            </td>
                            <td className={TD}>
                              <CategorySelect row={row} L={L} saving={savingIdno === row.idno} onChange={saveCategory} />
                            </td>
                          </tr>
                          {open ? (
                            <tr>
                              <td colSpan={9} className="bg-gray-50/60 px-4 pb-4 pt-1">
                                <RowDetails row={row} L={L} X={X} money={money} signals={signalsByIdno ? signalsByIdno.get(row.idno) ?? [] : null} />
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {filtered.length > phoneLimit ? (
                <div className="mt-3 md:hidden">
                  <Button variant="outline" className="min-h-10 w-full" onClick={() => setPhoneLimit(phoneLimit + PHONE_PAGE)}>
                    {L.showMore(Math.min(PHONE_PAGE, filtered.length - phoneLimit))}
                  </Button>
                </div>
              ) : null}
              {filtered.length > limit ? (
                <div className="mt-3 hidden justify-center md:flex">
                  <Button variant="outline" size="sm" onClick={() => setLimit(limit + PAGE)}>
                    {L.showMore(Math.min(PAGE, filtered.length - limit))}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </>
      ) : null}
      </>
      ) : null}
    </div>
  );
}

function DebtDaysCell({ row, L }: { row: SettlementRow; L: SettlementLabels }) {
  if (row.debtDays === null) return <span className="text-gray-300">—</span>;
  return (
    <span className="block whitespace-nowrap" title={L.age.openInvoices(row.openInvoiceCount)}>
      <span className={cn("block font-semibold tabular-nums", debtDaysClass(row.debtDays))}>{row.debtDays}</span>
      <span className="block text-[11px] text-gray-400">{L.age.since(formatShortDate(row.debtSince))}</span>
    </span>
  );
}

/** «возможен дубль» / «взаимозачёт»: the amount may be overstated / is netted. */
function AmountBadges({ row, L }: { row: SettlementRow; L: SettlementLabels }) {
  const duplicate = row.flags.some((f) => f.kind === "duplicate_sale");
  const mutual = row.mutual && row.state !== "service" && row.state !== "settled";
  if (!duplicate && !mutual) return null;
  const pill = "inline-flex whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] font-medium ring-1";
  return (
    <>
      {duplicate ? (
        <span className={cn(pill, "bg-orange-50 text-orange-800 ring-orange-200")} title={L.age.badgeDuplicateHint}>
          {L.age.badgeDuplicate}
        </span>
      ) : null}
      {mutual ? (
        <span className={cn(pill, "bg-slate-50 text-slate-700 ring-slate-200")} title={L.age.badgeMutualHint}>
          {L.age.badgeMutual}
        </span>
      ) : null}
    </>
  );
}

/** Under an active debt tile: aging strip + «> N дней» quick filters. */
function DebtAgePanel({
  buckets,
  total,
  totalCount,
  tone,
  value,
  onChange,
  L,
  money,
}: {
  buckets: AgingBucket[];
  total: number;
  totalCount: number;
  tone: string;
  value: AgeFilter;
  onChange: (f: AgeFilter) => void;
  L: SettlementLabels;
  money: (n: number) => string;
}) {
  const chip = (f: AgeFilter): { count: number; sum: number } => {
    if (f === "all") return { count: totalCount, sum: total };
    const tail = buckets.slice(AGE_FROM_BUCKET[f]);
    return {
      count: tail.reduce((s, b) => s + b.count, 0),
      sum: Math.round(tail.reduce((s, b) => s + b.sum, 0) * 100) / 100,
    };
  };
  const dated = buckets.reduce((s, b) => s + b.count, 0);
  return (
    <div className="mb-4 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="text-xs font-semibold uppercase tracking-wider text-gray-500">{L.age.stripTitle}</div>
        {totalCount > dated ? <div className="text-[11px] text-gray-400">{L.age.undated(totalCount - dated)}</div> : null}
      </div>
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
        {buckets.map((b, i) => (
          <div
            key={b.key}
            className={cn(
              "min-w-0 rounded-lg px-2.5 py-1.5",
              i === 0 ? "bg-gray-50" : i === 1 ? "bg-amber-50" : "bg-rose-50",
            )}
          >
            <div className="text-[11px] text-gray-500">
              {L.age.buckets[b.key]} · {b.count}
            </div>
            <div className={cn("truncate text-sm font-semibold tabular-nums", i === 0 ? "text-gray-800" : i === 1 ? "text-amber-800" : "text-rose-800")}>
              {money(b.sum)}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {AGE_FILTERS.map((f) => {
          const { count, sum } = chip(f);
          return (
            <button
              key={f}
              type="button"
              onClick={() => onChange(f)}
              className={cn(
                "inline-flex min-h-10 items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ring-1 transition md:min-h-0",
                value === f ? "bg-gray-900 text-white ring-gray-900" : "bg-white text-gray-700 ring-gray-200 hover:text-gray-900",
              )}
            >
              {L.age.chips[f]}
              <span className="opacity-60">{count}</span>
              <span className={cn("tabular-nums", value === f ? "text-white/80" : tone)}>{money(sum)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Phone card amounts: only non-zero rows (all four zero → nothing). */
function PhoneAmounts({
  row,
  L,
  money,
}: {
  row: SettlementRow;
  L: SettlementLabels;
  money: (n: number) => string;
}) {
  const items: Array<{ key: string; label: string; value: number; extra?: boolean }> = [
    { key: "si", label: L.colSalesInvoiced, value: row.salesInvoiced },
    { key: "rc", label: L.colReceived, value: row.receivedFromThem },
    { key: "pi", label: L.colPurchasesInvoiced, value: row.purchasesInvoiced },
    { key: "pd", label: L.colPaid, value: row.paidToThem, extra: true },
  ].filter((it) => Math.abs(it.value) >= 0.005);
  if (items.length === 0) return null;
  return (
    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
      {items.map((it) => (
        <Fragment key={it.key}>
          <dt className="text-gray-500">{it.label}</dt>
          <dd className="text-right tabular-nums">
            {money(it.value)}
            {it.extra ? <PaidParts row={row} L={L} money={money} /> : null}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}

function PaidParts({
  row,
  L,
  money,
}: {
  row: SettlementRow;
  L: SettlementLabels;
  money: (n: number) => string;
}) {
  if (!row.paidByCard && !row.paidByReceipt && !row.paidByCash) return null;
  return (
    <span className="block text-[11px] font-normal text-gray-400">
      {row.paidByCard ? <span className="block">{L.paidByCard(money(row.paidByCard))}</span> : null}
      {row.paidByReceipt ? <span className="block">{L.paidByReceipt(money(row.paidByReceipt))}</span> : null}
      {row.paidByCash ? <span className="block">{L.paidByCash(money(row.paidByCash))}</span> : null}
    </span>
  );
}

/**
 * Opening line of a ledger: «Входящее сальдо на 01.01.2026» (+ note of a manual one),
 * or the old «Начальное сальдо (1С)» without a cutover. Day: the party's start.
 */
export function ledgerOpening(
  data: Pick<SettlementLedgerResponse, "cutover" | "openingBalance">,
  L: SettlementLabels,
): { label: string; day: string | null } {
  const c = data.cutover;
  if (!c) {
    const note = data.openingBalance?.note ? ` · ${data.openingBalance.note}` : "";
    return { label: `${L.ledgerKinds.opening_balance}${note}`, day: data.openingBalance?.asOfDate ?? null };
  }
  const note = c.openingSource === "manual" && data.openingBalance?.note ? ` · ${data.openingBalance.note}` : "";
  return { label: `${L.cutover.openingLine(formatShortDate(`${c.partyStart}T12:00:00Z`))}${note}`, day: c.partyStart };
}

export function ledgerNote(e: LedgerEntry, L: SettlementLabels): string | null {
  if (e.payerName) return `${L.payerVia}: ${e.payerName}`;
  if (e.kind === "receipt_out") return L.receiptOutText(e.description, e.receiptMethod ?? null);
  if (e.kind === "cash_out") return L.cashOutText(e.cashSource ?? null, e.description);
  if (e.kind === "card_payment_out" && e.cardSource) {
    return `${L.cardSourceShort[e.cardSource]} · ${e.description ?? ""}`;
  }
  return e.description;
}

function StatePill({ row, L, flagged }: { row: SettlementRow; L: SettlementLabels; flagged: boolean }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      <span
        className={cn(
          "inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1",
          STATE_PILL[row.state],
        )}
      >
        {L.states[row.state]}
      </span>
      {flagged ? (
        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-800 ring-1 ring-orange-200">
          <AlertTriangle className="h-3 w-3" />
          {L.checkPill}
        </span>
      ) : null}
    </span>
  );
}

export type CategoryTarget = Pick<SettlementRow, "idno" | "category" | "categorySource" | "autoCategory">;

export function CategorySelect({
  row,
  L,
  saving,
  onChange,
}: {
  row: CategoryTarget;
  L: SettlementLabels;
  saving: boolean;
  onChange: (row: CategoryTarget, value: string) => void;
}) {
  // Accountant: the category is shown, not changed.
  const readOnly = useBookkeepingReadOnly();
  const locale = useLanguageStore((st) => st.locale);
  return (
    <div className="flex items-center gap-1.5">
      <MenuSelect<string>
        className="md:w-auto md:min-w-[9rem]"
        buttonClassName="rounded-md px-2 text-xs text-gray-800 shadow-none md:h-8 md:min-h-8"
        ariaLabel={L.colCategory}
        title={readOnly ? readOnlyTitle(locale) : row.category ? L.categoryHints[row.category] : undefined}
        value={row.category ?? ""}
        disabled={saving || readOnly}
        ignoreReselect
        fitOptions
        onChange={(next) => onChange(row, next)}
        options={[
          // Empty = drop the manual row: the party goes back to its automatic category.
          { value: "", label: row.autoCategory ? L.autoCategory(L.categories[row.autoCategory]) : L.noCategory },
          ...COUNTERPARTY_CATEGORIES.map((c) => ({ value: c, label: L.categories[c], title: L.categoryHints[c] })),
        ]}
      />
      {saving ? (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-gray-400" />
      ) : row.categorySource && row.categorySource !== "manual" ? (
        <span className="shrink-0 whitespace-nowrap text-[11px] text-gray-400">{L.categorySource[row.categorySource]}</span>
      ) : null}
    </div>
  );
}

function RowDetails({
  row,
  L,
  X,
  money,
  signals,
}: {
  row: SettlementRow;
  L: SettlementLabels;
  X: SettlementExtraLabels;
  money: (n: number) => string;
  /** Active «Проверить» signals; null = not available (fall back to balance flags). */
  signals: CheckSignal[] | null;
}) {
  const { data, error, isLoading } = useSWR<SettlementLedgerResponse>(
    `/api/admin/settlements/${encodeURIComponent(row.idno)}`,
    fetcher,
    { revalidateOnFocus: false },
  );

  return (
    <div className="space-y-3">
      {signals && signals.length > 0 ? (
        <ul className="space-y-1">
          {signals.map((sig) => (
            <li
              key={sig.key}
              className="flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-800"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                <span className="font-medium">{X.checks.types[sig.type]}:</span> {X.checks.text(sig, money, formatShortDate)}
              </span>
            </li>
          ))}
        </ul>
      ) : !signals && row.flags.length > 0 ? (
        <ul className="space-y-1">
          {row.flags.map((f, i) => (
            <li
              key={`${f.kind}-${i}`}
              className="flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-800"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{L.flagText(f, money, formatShortDate)}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-gray-500">{L.ledgerTitle}</div>
        <Link
          href={`/admin/bookkeeping/settlements/${encodeURIComponent(row.idno)}`}
          className="inline-flex min-h-10 items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium md:min-h-0 text-gray-800 hover:border-gray-300"
        >
          {L.cardPage.open}
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      {isLoading ? (
        <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
      ) : error || !data || (data.entries.length === 0 && data.opening === 0) ? (
        <p className="text-sm text-gray-500">{L.ledgerEmpty}</p>
      ) : (
        <>
          {/* Phone: compact list */}
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white md:hidden">
            {data.opening !== 0 ? (
              <li className="flex justify-between gap-2 px-3 py-2 text-xs">
                <span className="text-gray-500">{ledgerOpening(data, L).label}</span>
                <span className="tabular-nums font-medium text-gray-700">{money(data.opening)}</span>
              </li>
            ) : null}
            {data.entries.map((e, i) => (
              <li key={i} className="px-3 py-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-gray-500">
                    {formatShortDate(e.date)} · {ledgerKindText(e, L)}
                  </span>
                  <span className={cn("tabular-nums", balanceClass(e.amount))}>{money(e.amount)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="truncate text-gray-800">{e.document}</span>
                  <span className="shrink-0 tabular-nums text-gray-500">{money(e.balance)}</span>
                </div>
              </li>
            ))}
          </ul>

          <div className="hidden overflow-x-auto rounded-lg border border-gray-200 bg-white md:block">
            <table className="w-full text-xs">
              <thead className="border-b border-gray-100 bg-gray-50 text-gray-500">
                <tr>
                  <th className="px-3 py-2 text-left">{L.colDate}</th>
                  <th className="px-3 py-2 text-left">{L.colDocument}</th>
                  <th className="px-3 py-2 text-left" />
                  <th className="px-3 py-2 text-right">{L.colAmount}</th>
                  <th className="px-3 py-2 text-right">{L.colRunning}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.opening !== 0 ? (
                  <tr>
                    <td className="whitespace-nowrap px-3 py-1.5 text-gray-500">
                      {formatShortDate(ledgerOpening(data, L).day ? `${ledgerOpening(data, L).day}T12:00:00Z` : null)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-gray-500" colSpan={2}>
                      {ledgerOpening(data, L).label}
                    </td>
                    <td className={cn("whitespace-nowrap px-3 py-1.5 text-right tabular-nums", balanceClass(data.opening))}>
                      {money(data.opening)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-gray-700">
                      {money(data.opening)}
                    </td>
                  </tr>
                ) : null}
                {data.entries.map((e, i) => (
                  <tr key={i}>
                    <td className="whitespace-nowrap px-3 py-1.5 text-gray-500">{formatShortDate(e.date)}</td>
                    <td className="whitespace-nowrap px-3 py-1.5">
                      <span className="text-gray-500">{ledgerKindText(e, L)}</span>{" "}
                      <span className="font-medium text-gray-900">{e.document}</span>
                    </td>
                    <td className="max-w-[28rem] truncate px-3 py-1.5 text-gray-500" title={e.description ?? undefined}>
                      {ledgerNote(e, L)}
                    </td>
                    <td className={cn("whitespace-nowrap px-3 py-1.5 text-right tabular-nums", balanceClass(e.amount))}>
                      {money(e.amount)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-gray-700">
                      {money(e.balance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
