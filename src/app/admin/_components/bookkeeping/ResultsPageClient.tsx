"use client";

import { Fragment, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import useSWR from "swr";
import { AlertTriangle, ArrowDown, ArrowUp, ChevronRight, Info, Search, X as XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useDebounce } from "@/hooks/useDebounce";
import { useDialogFocus, useEscapeToClose } from "@/hooks/useDialogFocus";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { fetcher } from "@/lib/swr/fetcher";
import type { Locale } from "@/lib/i18n/types";
import { cn } from "@/lib/utils";
import { BK, BOOKKEEPING_ROUTES, firmCardHref } from "@/lib/bookkeeping/nav";
import { debtSplitLine, getBookkeepingLabels, type BookkeepingLabels } from "@/lib/bookkeeping/labels";
import { expenseCategoryLabels } from "@/lib/purchasing/expenseCategories";
import {
  BANK_IN_KINDS,
  BANK_OUT_KINDS,
  COST_KINDS,
  OWN_KINDS,
  type BankKind,
  type CostKind,
} from "@/lib/bookkeeping/bankKinds";
import {
  lastDayOfMonth,
  matchesClientQuery,
  sortClientRows,
  type ClientSortKey,
  type MoneyRow,
  type ProfitRow,
  type PurchaseCategoryKey,
  type ResultsResponse,
} from "@/lib/bookkeeping/results";
import type { ResultsDetailResponse } from "@/lib/bookkeeping/resultsLoad";
import { dayText, getResultsLabels, monthTitle, type ResultsLabels } from "@/lib/bookkeeping/resultsLabels";
import { DateRangeFilter } from "../DateRangeFilter";
import { ErrorLine, LoadingBlock, useMoney } from "./ui";

export const RESULTS_API = "/api/admin/bookkeeping/results";

const TH = "px-2.5 py-2 text-right font-semibold whitespace-nowrap";
const TD = "px-2.5 py-1.5 text-right tabular-nums whitespace-nowrap";

type Drill =
  | { type: "bank"; kind: BankKind; month: string | null }
  | { type: "purchases"; category: PurchaseCategoryKey; month: string | null }
  | { type: "purchaseMonth"; month: string | null };

const TAG: Record<Locale, string> = { ru: "ru-RU", ro: "ro-RO", en: "en-US" };

function useWhole(locale: Locale): (n: number) => string {
  const f = useMemo(() => new Intl.NumberFormat(TAG[locale] ?? "ru-RU", { maximumFractionDigits: 0 }), [locale]);
  return (n: number) => f.format(Math.round(n));
}

/** A month cut to the period (or the whole period). */
function rangeOf(month: string | null, period: { from: string; to: string }): { from: string; to: string } {
  if (!month) return period;
  const from = `${month}-01` < period.from ? period.from : `${month}-01`;
  const last = lastDayOfMonth(month);
  return { from, to: last > period.to ? period.to : last };
}

/** Clickable amount cell (a dash when zero). */
function Amount({
  value,
  fmt,
  onClick,
  className,
  title,
}: {
  value: number;
  fmt: (n: number) => string;
  onClick?: () => void;
  className?: string;
  title?: string;
}) {
  if (Math.abs(value) < 0.005) return <span className="text-gray-300">—</span>;
  const text = fmt(value);
  if (!onClick) return <span className={className}>{text}</span>;
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={cn("rounded px-0.5 tabular-nums underline decoration-gray-300 decoration-dotted underline-offset-2 hover:bg-amber-50 hover:decoration-amber-600", className)}
    >
      {text}
    </button>
  );
}

function Section({ id, title, hint, children, aside }: { id: string; title: string; hint: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-40 rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          <p className="mt-0.5 text-sm text-gray-500">{hint}</p>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export default function ResultsPageClient() {
  const { t } = useLanguageStore();
  const locale = useLanguageStore((s) => s.locale);
  const B = getBookkeepingLabels(locale);
  const T = getResultsLabels(locale);
  const money = useMoney(locale);
  const whole = useWhole(locale);
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const thisYear = new Date().getFullYear();
  const from = search?.get("from") || `${thisYear}-01-01`;
  const to = search?.get("to") || `${thisYear}-12-31`;
  const [drill, setDrill] = useState<Drill | null>(null);

  const { data, error } = useSWR<ResultsResponse>(
    `${RESULTS_API}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    fetcher,
    { revalidateOnFocus: false, keepPreviousData: true },
  );

  const setPeriod = (f: string, tt: string) => {
    const q = new URLSearchParams({ from: f, to: tt });
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  };
  const years = [thisYear - 2, thisYear - 1, thisYear];
  const activeYear = years.find((y) => from === `${y}-01-01` && to === `${y}-12-31`) ?? null;

  const header = (
    <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
      <p className="text-sm text-gray-600">{T.hint}</p>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={T.period.label}>
        {years.map((y) => (
          <button
            key={y}
            type="button"
            onClick={() => setPeriod(`${y}-01-01`, `${y}-12-31`)}
            aria-pressed={activeYear === y}
            className={cn(
              "min-h-10 rounded-full px-3 py-1 text-xs font-medium ring-1 transition md:min-h-0 md:py-1.5",
              activeYear === y ? "bg-gray-900 text-white ring-gray-900" : "bg-white text-gray-600 ring-gray-200 hover:text-gray-900",
            )}
          >
            {T.period.year(y)}
          </button>
        ))}
        <DateRangeFilter
          dateFrom={activeYear ? "" : from}
          dateTo={activeYear ? "" : to}
          onChange={(f, tt) => {
            if (!f && !tt) setPeriod(`${thisYear}-01-01`, `${thisYear}-12-31`);
            else if (f && tt) setPeriod(f, tt);
            else if (f) setPeriod(f, f > to ? f : to);
            else setPeriod(tt < from ? tt : from, tt);
          }}
          locale={locale}
          t={t}
          className="min-w-[12rem]"
        />
      </div>
    </div>
  );

  if (error && !data) {
    return (
      <div className="space-y-4">
        {header}
        <ErrorLine text={B.common.loadError} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="space-y-4">
        {header}
        <LoadingBlock />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {header}
      {data.beforeStart || data.foreignCurrency.count > 0 ? (
        <div className="space-y-1.5">
          {data.beforeStart ? (
            <p className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {T.beforeStart(dayText(data.settlementsStart))}
            </p>
          ) : null}
          {data.foreignCurrency.count > 0 ? (
            <p className="flex items-start gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {T.foreign(data.foreignCurrency.count)}
            </p>
          ) : null}
        </div>
      ) : null}

      <ProfitSection data={data} T={T} locale={locale} whole={whole} money={money} onDrill={setDrill} />
      <MoneySection data={data} T={T} whole={whole} money={money} onDrill={setDrill} split={B.debtSplit} />
      <ClientsSection data={data} T={T} money={money} />

      {drill ? (
        <DrillDialog drill={drill} data={data} T={T} locale={locale} money={money} onDrill={setDrill} onClose={() => setDrill(null)} />
      ) : null}
    </div>
  );
}

// ─── 1. Profit ─────────────────────────────────────────────────────────────

function ProfitSection({
  data,
  T,
  locale,
  whole,
  money,
  onDrill,
}: {
  data: ResultsResponse;
  T: ResultsLabels;
  locale: Locale;
  whole: (n: number) => string;
  money: (n: number) => string;
  onDrill: (d: Drill) => void;
}) {
  const P = T.profit;
  const cats = expenseCategoryLabels(locale);
  const total = data.profit.total;
  // Only cost kinds with money in the period get a column.
  const costCols = COST_KINDS.filter((k) => Math.abs(total.bankCosts[k]) >= 0.005);
  const none = data.profit.categories.find((c) => c.category === "none");
  const profitTone = (n: number) => (n < -0.005 ? "text-rose-700" : n > 0.005 ? "text-emerald-700" : "text-gray-400");

  const cells = (r: ProfitRow, strong = false) => {
    const exact = (n: number) => money(n);
    return (
      <>
        <td className={TD}>
          <Amount value={r.salesExVat} fmt={whole} title={exact(r.salesExVat)} />
        </td>
        <td className={TD}>
          <Amount value={r.retailCardExVat} fmt={whole} title={exact(r.retailCardExVat)} onClick={() => onDrill({ type: "bank", kind: "in_retail_card", month: r.month })} />
        </td>
        <td className={TD}>
          <Amount value={r.retailCodExVat} fmt={whole} title={exact(r.retailCodExVat)} onClick={() => onDrill({ type: "bank", kind: "in_cod", month: r.month })} />
        </td>
        <td className={cn(TD, "border-r border-gray-100 bg-sky-50/40 font-semibold")}>
          <Amount value={r.revenue} fmt={whole} title={exact(r.revenue)} />
        </td>
        <td className={TD}>
          <Amount value={r.purchasesExVat} fmt={whole} title={exact(r.purchasesExVat)} onClick={() => onDrill({ type: "purchaseMonth", month: r.month })} />
          {r.purchasesByCategory.none > 0.005 && !strong ? <span className="ml-1 text-amber-600" title={P.noCategory}>•</span> : null}
        </td>
        {costCols.map((k) => (
          <td key={k} className={TD}>
            <Amount value={r.bankCosts[k]} fmt={whole} title={exact(r.bankCosts[k])} onClick={() => onDrill({ type: "bank", kind: k, month: r.month })} />
          </td>
        ))}
        <td className={cn(TD, "border-r border-gray-100 bg-rose-50/40 font-semibold")}>
          <Amount value={r.costs} fmt={whole} title={exact(r.costs)} />
        </td>
        <td className={cn(TD, "font-semibold", profitTone(r.profit))}>
          {Math.abs(r.profit) < 0.005 ? <span className="text-gray-300">—</span> : <span title={exact(r.profit)}>{whole(r.profit)}</span>}
        </td>
      </>
    );
  };

  const lines = (r: ProfitRow): Array<{ label: string; value: number; onClick?: () => void; tone?: string; strong?: boolean; sub?: string }> => [
    { label: P.sales, value: r.salesExVat },
    { label: P.retailCard, sub: P.estimate, value: r.retailCardExVat, onClick: () => onDrill({ type: "bank", kind: "in_retail_card", month: r.month }) },
    { label: P.retailCod, sub: P.estimate, value: r.retailCodExVat, onClick: () => onDrill({ type: "bank", kind: "in_cod", month: r.month }) },
    { label: P.revenueTotal, value: r.revenue, strong: true },
    { label: P.purchases, value: r.purchasesExVat, onClick: () => onDrill({ type: "purchaseMonth", month: r.month }) },
    ...costCols.map((k) => ({ label: P.costKinds[k], value: r.bankCosts[k], onClick: () => onDrill({ type: "bank", kind: k, month: r.month }) })),
    { label: P.costsTotal, value: r.costs, strong: true },
    { label: P.profit, value: r.profit, strong: true, tone: profitTone(r.profit) },
  ];

  return (
    <Section id="profit" title={P.title} hint={P.hint}>
      {/* Phone: one card per month */}
      <ul className="space-y-2 md:hidden">
        {[...data.profit.months, total].map((r) => (
          <li key={r.month ?? "total"} className={cn("rounded-lg border", r.month ? "border-gray-200" : "border-gray-900")}>
            <details>
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2">
                <span className="font-medium text-gray-900">{r.month ? monthTitle(r.month, locale) : P.total}</span>
                <span className="text-right text-xs text-gray-500">
                  <span className={cn("block text-sm font-semibold tabular-nums", profitTone(r.profit))}>{money(r.profit)}</span>
                  {whole(r.revenue)} − {whole(r.costs)}
                </span>
              </summary>
              <dl className="divide-y divide-gray-100 border-t border-gray-100 px-3 text-sm">
                {lines(r).map((l) => (
                  <div key={l.label} className="flex items-center justify-between gap-2 py-1.5">
                    <dt className={cn("min-w-0 text-gray-600", l.strong && "font-semibold text-gray-900")}>
                      {l.label}
                      {l.sub ? <span className="block text-[11px] text-gray-400">{l.sub}</span> : null}
                    </dt>
                    <dd className={cn("shrink-0 tabular-nums", l.strong && "font-semibold", l.tone)}>
                      <Amount value={l.value} fmt={money} onClick={l.onClick} className="min-h-10 md:min-h-0" />
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          </li>
        ))}
      </ul>

      {/* Tablet / desktop: months × lines */}
      <div className="hidden overflow-x-auto rounded-lg border border-gray-200 md:block">
        <table className="w-full text-xs lg:text-sm">
          <thead className="bg-gray-50/80 text-[11px] uppercase tracking-wide text-gray-500">
            <tr className="border-b border-gray-100">
              <th className="px-2.5 py-2" />
              <th colSpan={4} className="border-r border-gray-100 px-2.5 py-2 text-center font-semibold text-sky-800">
                {P.groups.revenue}
              </th>
              <th colSpan={costCols.length + 2} className="border-r border-gray-100 px-2.5 py-2 text-center font-semibold text-rose-800">
                {P.groups.costs}
              </th>
              <th className="px-2.5 py-2 text-center font-semibold text-emerald-800">{P.groups.profit}</th>
            </tr>
            <tr className="border-b border-gray-100 normal-case tracking-normal">
              <th className="px-2.5 py-2 text-left font-semibold">{P.month}</th>
              <th className={TH}>{P.sales}</th>
              <th className={TH}>
                {P.retailCard}
                <span className="block text-[10px] font-normal text-gray-400">{P.estimate}</span>
              </th>
              <th className={TH}>
                {P.retailCod}
                <span className="block text-[10px] font-normal text-gray-400">{P.estimate}</span>
              </th>
              <th className={cn(TH, "border-r border-gray-100")}>{P.revenueTotal}</th>
              <th className={TH}>{P.purchases}</th>
              {costCols.map((k) => (
                <th key={k} className={TH}>
                  {P.costKinds[k]}
                </th>
              ))}
              <th className={cn(TH, "border-r border-gray-100")}>{P.costsTotal}</th>
              <th className={TH}>{P.profit}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {data.profit.months.map((r) => (
              <tr key={r.month} className="hover:bg-gray-50/60">
                <td className="whitespace-nowrap px-2.5 py-1.5 text-left font-medium text-gray-800">{monthTitle(r.month!, locale)}</td>
                {cells(r)}
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-gray-200 bg-gray-50 font-semibold">
            <tr>
              <td className="px-2.5 py-2 text-left">{P.total}</td>
              {cells(total, true)}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="mt-2 text-xs text-gray-500">
        {T.units} {P.clickHint}
      </p>

      {/* Purchases by category */}
      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-gray-200 p-3">
          <h3 className="text-sm font-semibold text-gray-900">{P.categoriesTitle}</h3>
          <p className="mt-0.5 text-xs text-gray-500">{P.categoriesHint}</p>
          {none && data.profit.uncategorizedCount > 0 ? (
            <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-amber-900">{P.noCategory}</span>
                <span className="text-base font-semibold tabular-nums text-amber-900">{money(none.amount)}</span>
              </div>
              <p className="mt-0.5 text-xs text-amber-900">{P.uncategorized(data.profit.uncategorizedCount, data.profit.purchasesCount)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" className="min-h-10 md:min-h-0" onClick={() => onDrill({ type: "purchases", category: "none", month: null })}>
                  {P.show}
                </Button>
                <Link
                  href={BOOKKEEPING_ROUTES.suppliersReview}
                  className="inline-flex min-h-10 items-center gap-0.5 text-sm font-medium text-sky-700 hover:underline md:min-h-0"
                >
                  {P.reviewLink}
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </Link>
              </div>
            </div>
          ) : null}
          <ul className="mt-2 divide-y divide-gray-100 text-sm">
            {data.profit.categories
              .filter((c) => c.category !== "none" && c.count > 0)
              .map((c) => (
                <li key={c.category} className="flex items-center justify-between gap-2 py-1.5">
                  <span className="min-w-0 text-gray-700">
                    {cats[c.category as Exclude<PurchaseCategoryKey, "none">]}
                    <span className="ml-1 text-xs text-gray-400">{P.invoices(c.count)}</span>
                  </span>
                  <Amount value={c.amount} fmt={money} onClick={() => onDrill({ type: "purchases", category: c.category, month: null })} />
                </li>
              ))}
          </ul>
        </div>

        <details className="rounded-lg border border-gray-200 p-3 text-sm text-gray-700 open:bg-gray-50/50">
          <summary className="flex min-h-10 cursor-pointer items-center gap-1.5 font-semibold text-gray-900 md:min-h-0">
            <Info className="h-4 w-4 text-gray-400" aria-hidden />
            {P.explainTitle}
          </summary>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            {P.explain.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      </div>
    </Section>
  );
}

// ─── 2. Money by bank ──────────────────────────────────────────────────────

function MoneySection({
  data,
  T,
  whole,
  money,
  onDrill,
  split,
}: {
  data: ResultsResponse;
  T: ResultsLabels;
  whole: (n: number) => string;
  money: (n: number) => string;
  onDrill: (d: Drill) => void;
  split: BookkeepingLabels["debtSplit"];
}) {
  const M = T.money;
  const splitLine =
    data.now.clientsOweUsCurrent != null
      ? debtSplitLine(split, money, {
          current: data.now.clientsOweUsCurrent,
          prior: data.now.clientsOweUsPrior ?? 0,
          unsigned: data.now.clientsOweUsUnsigned ?? 0,
          startDay: data.settlementsStart || null,
        })
      : "";
  const months = data.money.months;
  const total = data.money.total;
  const inKinds = BANK_IN_KINDS.filter((k) => Math.abs(total.in[k]) >= 0.005);
  const outKinds = BANK_OUT_KINDS.filter((k) => Math.abs(total.out[k]) >= 0.005);
  const valueOf = (r: MoneyRow, k: BankKind): number =>
    (BANK_IN_KINDS as readonly string[]).includes(k) ? r.in[k as keyof MoneyRow["in"]] : r.out[k as keyof MoneyRow["out"]];
  const sticky = "sticky left-0 z-[1] bg-white";
  const netTone = (n: number) => (n < -0.005 ? "text-rose-700" : n > 0.005 ? "text-emerald-700" : "text-gray-400");

  const kindRow = (k: BankKind) => {
    const own = OWN_KINDS.has(k);
    return (
      <tr key={k} className={cn("hover:bg-gray-50/60", own && "text-gray-400")}>
        <td className={cn(sticky, "whitespace-nowrap px-2.5 py-1.5 text-left", own ? "italic" : "text-gray-700")}>{M.kinds[k]}</td>
        {months.map((r) => (
          <td key={r.month} className={TD}>
            <Amount value={valueOf(r, k)} fmt={whole} title={money(valueOf(r, k))} onClick={() => onDrill({ type: "bank", kind: k, month: r.month })} className={own ? "text-gray-400" : undefined} />
          </td>
        ))}
        <td className={cn(TD, "bg-gray-50 font-semibold")}>
          <Amount value={valueOf(total, k)} fmt={whole} title={money(valueOf(total, k))} onClick={() => onDrill({ type: "bank", kind: k, month: null })} className={own ? "text-gray-400" : undefined} />
        </td>
      </tr>
    );
  };

  const totalRow = (label: string, pick: (r: MoneyRow) => number, tone?: (n: number) => string) => (
    <tr className="border-t border-gray-200 bg-gray-50/70 font-semibold">
      <td className={cn(sticky, "bg-gray-50 whitespace-nowrap px-2.5 py-1.5 text-left text-gray-900")}>{label}</td>
      {months.map((r) => (
        <td key={r.month} className={cn(TD, tone?.(pick(r)))} title={money(pick(r))}>
          {Math.abs(pick(r)) < 0.005 ? <span className="text-gray-300">—</span> : whole(pick(r))}
        </td>
      ))}
      <td className={cn(TD, "bg-gray-100", tone?.(pick(total)))} title={money(pick(total))}>
        {whole(pick(total))}
      </td>
    </tr>
  );

  return (
    <Section id="money" title={M.title} hint={M.hint}>
      <div className="overflow-x-auto rounded-lg border border-gray-200">
        <table className="w-full text-xs lg:text-sm">
          <thead className="border-b border-gray-100 bg-gray-50/80 text-[11px] text-gray-500">
            <tr>
              <th className={cn(sticky, "bg-gray-50 px-2.5 py-2 text-left font-semibold")}>{M.kind}</th>
              {months.map((r) => (
                <th key={r.month} className={TH}>
                  {r.month!.slice(5, 7)}.{r.month!.slice(2, 4)}
                </th>
              ))}
              <th className={cn(TH, "bg-gray-100")}>{T.profit.total}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            <tr>
              <td colSpan={months.length + 2} className="bg-emerald-50/60 px-2.5 py-1 text-left text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
                {M.in}
              </td>
            </tr>
            {inKinds.map(kindRow)}
            {totalRow(M.inTotal, (r) => r.inTotal)}
            <tr>
              <td colSpan={months.length + 2} className="bg-rose-50/60 px-2.5 py-1 text-left text-[11px] font-semibold uppercase tracking-wide text-rose-800">
                {M.out}
              </td>
            </tr>
            {outKinds.map(kindRow)}
            {totalRow(M.outTotal, (r) => r.outTotal)}
            {totalRow(M.net, (r) => r.net, netTone)}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-gray-500">
        {T.units} {M.ownNote}
      </p>
      <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
        <p>{M.paperVsMoney}</p>
        <p className="mt-1">
          {M.now(money(data.now.clientsOweUs), money(data.now.clientsOverdue), money(data.now.suppliersWeOwe))}{" "}
          <Link href={BOOKKEEPING_ROUTES.clients} className="font-medium underline">
            {M.clientsLink}
          </Link>
          {" · "}
          <Link href={BOOKKEEPING_ROUTES.suppliers} className="font-medium underline">
            {M.suppliersLink}
          </Link>
        </p>
        {splitLine ? <p className="mt-1 text-xs text-sky-800">{splitLine}</p> : null}
      </div>
    </Section>
  );
}

// ─── 3. Top clients ────────────────────────────────────────────────────────

const PAGE = 50;

function ClientsSection({ data, T, money }: { data: ResultsResponse; T: ResultsLabels; money: (n: number) => string }) {
  const C = T.clients;
  const term = data.paymentTermDays;
  const router = useRouter();
  const [query, setQuery] = useState("");
  const debounced = useDebounce(query, 200);
  const [sort, setSort] = useState<{ key: ClientSortKey; dir: "asc" | "desc" }>({ key: "invoiced", dir: "desc" });
  const [limit, setLimit] = useState(PAGE);
  const rows = useMemo(
    () => sortClientRows(data.clients.rows.filter((r) => matchesClientQuery(r, debounced)), sort.key, sort.dir),
    [data.clients.rows, debounced, sort],
  );
  const visible = rows.slice(0, limit);
  const toggle = (key: ClientSortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" ? "asc" : "desc" }));

  const daysCell = (r: (typeof rows)[number]) =>
    r.avgDays === null ? (
      <span className="text-gray-300">—</span>
    ) : (
      <span className={cn(r.slow ? (r.avgDays > term + 30 ? "font-semibold text-rose-700" : "font-semibold text-amber-700") : "text-gray-700")} title={r.slow ? C.slow(term) : undefined}>
        {C.days(r.avgDays)}
      </span>
    );
  const owedCell = (r: (typeof rows)[number]) =>
    r.owedNow === null || Math.abs(r.owedNow) < 0.005 ? (
      <span className="text-gray-300">—</span>
    ) : r.owedSide === "suppliers" ? (
      // The firm is in «Поставщики»: its balance is about our purchases, not a client debt.
      <Link href={BOOKKEEPING_ROUTES.suppliers} className="text-xs text-gray-500 underline decoration-dotted hover:text-gray-800">
        {r.owedNow < 0 ? C.weOweThem(money(-r.owedNow)) : C.paidAhead(money(r.owedNow))}
      </Link>
    ) : r.owedNow > 0 ? (
      <span className="font-medium text-amber-700">{money(r.owedNow)}</span>
    ) : (
      <span className="text-sky-700">{C.advance(money(-r.owedNow))}</span>
    );

  const sortTh = (k: ClientSortKey, label: string, left = false) => (
    <th key={k} className={cn("px-3 py-2.5 font-semibold", left ? "text-left" : "text-right")} aria-sort={sort.key === k ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => toggle(k)} className={cn("inline-flex items-center gap-0.5 uppercase tracking-wider hover:text-gray-900", sort.key === k && "text-gray-900")}>
        {label}
        {sort.key === k ? sort.dir === "asc" ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden /> : null}
      </button>
    </th>
  );

  return (
    <Section
      id="clients"
      title={C.title}
      hint={C.hint}
      aside={
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(PAGE);
            }}
            placeholder={C.search}
            className="h-10 pl-8 md:h-9"
            aria-label={C.search}
          />
        </div>
      }
    >
      <p className="mb-2 text-xs text-gray-500">
        {C.termNote(term)} {C.owedNowHint}
        {data.clients.withoutIdno.count > 0 ? ` ${C.withoutIdno(data.clients.withoutIdno.count, money(data.clients.withoutIdno.amount))}` : ""}
      </p>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-gray-200 py-8 text-center text-sm text-gray-500">{C.empty}</p>
      ) : (
        <>
          {/* Phone: cards */}
          <div className="mb-2 flex gap-1 overflow-x-auto pb-1 md:hidden">
            {(["invoiced", "paid", "owedNow", "avgDays", "name"] as ClientSortKey[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => toggle(k)}
                aria-pressed={sort.key === k}
                className={cn(
                  "inline-flex min-h-10 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-3 text-xs font-medium ring-1",
                  sort.key === k ? "bg-gray-900 text-white ring-gray-900" : "bg-white text-gray-600 ring-gray-200",
                )}
              >
                {k === "name" ? C.name : C[k]}
                {sort.key === k ? sort.dir === "asc" ? <ArrowUp className="h-3 w-3" aria-hidden /> : <ArrowDown className="h-3 w-3" aria-hidden /> : null}
              </button>
            ))}
          </div>
          <ul className="space-y-2 md:hidden">
            {visible.map((r) => (
              <li key={r.idno} className={cn("rounded-lg border bg-white", r.slow ? "border-amber-300" : "border-gray-200")}>
                <Link href={firmCardHref(r.idno)} className="block p-3">
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block break-words font-medium text-gray-900">{r.name}</span>
                      <span className="block text-xs text-gray-500">
                        {r.idno} · {C.invoices}: {r.invoices} · {C.pct(r.share)}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-sm font-semibold tabular-nums text-gray-900">{money(r.invoiced)}</span>
                  </div>
                  <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <dt className="text-gray-500">{C.paid}</dt>
                      <dd className="tabular-nums text-gray-800">{money(r.paid)}</dd>
                    </div>
                    <div>
                      <dt className="text-gray-500">{C.owedNow}</dt>
                      <dd className="tabular-nums">{owedCell(r)}</dd>
                    </div>
                    <div>
                      <dt className="text-gray-500">{C.avgDays}</dt>
                      <dd className="tabular-nums">
                        {daysCell(r)}{" "}
                        {r.slow ? <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800">{C.slowChip}</span> : null}
                      </dd>
                    </div>
                  </dl>
                </Link>
              </li>
            ))}
          </ul>

          {/* Tablet / desktop: table */}
          <div className="hidden overflow-x-auto rounded-lg border border-gray-200 md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-gray-100 bg-gray-50/80 text-xs text-gray-500">
                <tr>
                  {sortTh("name", C.name, true)}
                  {sortTh("invoiced", C.invoiced)}
                  {sortTh("paid", C.paid)}
                  {sortTh("owedNow", C.owedNow)}
                  {sortTh("avgDays", C.avgDays)}
                  {sortTh("invoices", C.invoices)}
                  {sortTh("share", C.share)}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {visible.map((r) => (
                  <tr
                    key={r.idno}
                    className={cn("cursor-pointer hover:bg-gray-50/60", r.slow && "bg-amber-50/40")}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("a,button")) return;
                      router.push(firmCardHref(r.idno));
                    }}
                  >
                    <td className="px-3 py-2">
                      <Link href={firmCardHref(r.idno)} className="block font-medium text-gray-900 hover:underline">
                        {r.name}
                      </Link>
                      <span className="block text-xs text-gray-500">{r.idno}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">{money(r.invoiced)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-gray-700">{money(r.paid)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{owedCell(r)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                      {daysCell(r)}{" "}
                      {r.slow ? <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800">{C.slowChip}</span> : null}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-gray-700">{r.invoices}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-gray-700">{C.pct(r.share)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > limit ? (
            <Button variant="outline" className="mt-2 min-h-10 w-full" onClick={() => setLimit(limit + PAGE)}>
              {C.showMore(Math.min(PAGE, rows.length - limit))}
            </Button>
          ) : null}
        </>
      )}
    </Section>
  );
}

// ─── Drill-down ────────────────────────────────────────────────────────────

function DrillDialog({
  drill,
  data,
  T,
  locale,
  money,
  onDrill,
  onClose,
}: {
  drill: Drill;
  data: ResultsResponse;
  T: ResultsLabels;
  locale: Locale;
  money: (n: number) => string;
  onDrill: (d: Drill) => void;
  onClose: () => void;
}) {
  const D = T.detail;
  const cats = expenseCategoryLabels(locale);
  const cardRef = useRef<HTMLDivElement>(null);
  useDialogFocus(cardRef, { open: true });
  useEscapeToClose(onClose, { topMost: true });
  useBodyScrollLock(true);

  const range = rangeOf(drill.month, data.period);
  const url =
    drill.type === "bank"
      ? `${RESULTS_API}?from=${range.from}&to=${range.to}&detail=bank&kind=${drill.kind}`
      : drill.type === "purchases"
        ? `${RESULTS_API}?from=${range.from}&to=${range.to}&detail=purchases&category=${drill.category}`
        : null;
  const { data: detail, error } = useSWR<ResultsDetailResponse>(url, fetcher, { revalidateOnFocus: false });

  const catLabel = (c: PurchaseCategoryKey) => (c === "none" ? T.profit.noCategory : cats[c]);
  const kindLabel = (k: BankKind) =>
    (COST_KINDS as readonly string[]).includes(k) ? T.profit.costKinds[k as CostKind] : T.money.kinds[k];
  const title =
    drill.type === "bank" ? kindLabel(drill.kind) : drill.type === "purchases" ? `${T.profit.purchases}: ${catLabel(drill.category)}` : D.categoriesOfMonth;
  const when = drill.month ? monthTitle(drill.month, locale) : `${dayText(data.period.from)} – ${dayText(data.period.to)}`;

  let body: ReactNode;
  if (drill.type === "purchaseMonth") {
    const row = drill.month ? data.profit.months.find((r) => r.month === drill.month) : data.profit.total;
    const list = (["none", ...Object.keys(cats)] as PurchaseCategoryKey[]).filter((k) => (row?.purchasesByCategory[k] ?? 0) > 0.005);
    body =
      list.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-500">{D.empty}</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {list.map((k) => (
            <li key={k}>
              <button
                type="button"
                onClick={() => onDrill({ type: "purchases", category: k, month: drill.month })}
                className={cn("flex min-h-11 w-full items-center justify-between gap-3 px-1 py-2 text-left text-sm hover:bg-gray-50", k === "none" && "text-amber-900")}
              >
                <span className={cn(k === "none" && "font-semibold")}>{catLabel(k)}</span>
                <span className="inline-flex items-center gap-1 tabular-nums font-medium">
                  {money(row!.purchasesByCategory[k])}
                  <ChevronRight className="h-4 w-4 text-gray-400" aria-hidden />
                </span>
              </button>
            </li>
          ))}
        </ul>
      );
  } else if (error && !detail) {
    body = <ErrorLine text={D.error} />;
  } else if (!detail) {
    body = <LoadingBlock />;
  } else if (detail.type === "bank") {
    body =
      detail.rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-500">{D.empty}</p>
      ) : (
        <>
          <p className="mb-2 text-xs text-gray-500">
            {D.count(detail.count, detail.rows.length)} · <span className="font-semibold text-gray-800">{money(detail.total)}</span>
          </p>
          <ul className="divide-y divide-gray-100 text-sm">
            {detail.rows.map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block text-xs text-gray-500">
                    {dayText(r.date)}
                    {r.idno ? ` · ${r.idno}` : ""}
                  </span>
                  <span className="block break-words font-medium text-gray-900">{r.name ?? "—"}</span>
                  {r.purpose ? <span className="block break-words text-xs text-gray-500">{r.purpose}</span> : null}
                </span>
                <span className="shrink-0 whitespace-nowrap text-right font-semibold tabular-nums">
                  {money(r.amount)}
                  {r.fullAmount !== undefined ? (
                    <span className="block text-[11px] font-normal text-gray-400">{D.partOf(money(r.fullAmount))}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </>
      );
  } else {
    body =
      detail.rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-500">{D.empty}</p>
      ) : (
        <>
          <p className="mb-2 text-xs text-gray-500">
            {D.count(detail.count, detail.rows.length)} · <span className="font-semibold text-gray-800">{money(detail.total)}</span>
          </p>
          {detail.category === "none" ? (
            <p className="mb-2 text-sm">
              <Link href={BOOKKEEPING_ROUTES.suppliersReview} className="inline-flex items-center gap-0.5 font-medium text-sky-700 hover:underline">
                {T.profit.reviewLink}
                <ChevronRight className="h-4 w-4" aria-hidden />
              </Link>
            </p>
          ) : null}
          <h3 className="mt-1 text-xs font-semibold uppercase tracking-wide text-gray-500">{D.bySupplier}</h3>
          <ul className="mb-3 divide-y divide-gray-100 text-sm">
            {detail.bySupplier.map((g) => (
              <li key={`${g.idno ?? ""}|${g.name ?? ""}`} className="flex items-start justify-between gap-3 py-1.5">
                <span className="min-w-0">
                  {g.idno ? (
                    <Link href={firmCardHref(g.idno, "suppliers")} className="block break-words font-medium text-gray-900 hover:underline">
                      {g.name ?? g.idno}
                    </Link>
                  ) : (
                    <span className="block break-words font-medium text-gray-900">{g.name ?? "—"}</span>
                  )}
                  <span className="block text-xs text-gray-500">{T.profit.invoices(g.count)}</span>
                </span>
                <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums">{money(g.exVat)}</span>
              </li>
            ))}
          </ul>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{D.invoicesList}</h3>
          <ul className="divide-y divide-gray-100 text-sm">
            {detail.rows.map((r) => (
              <li key={r.id}>
                <Link href={`${BK}/purchases/${encodeURIComponent(r.id)}`} className="flex items-start justify-between gap-3 py-1.5 hover:bg-gray-50">
                  <span className="min-w-0">
                    <span className="block text-xs text-gray-500">
                      {dayText(r.date)} · {r.document}
                    </span>
                    <span className="block break-words text-gray-900">{r.supplierName ?? r.supplierIdno ?? "—"}</span>
                  </span>
                  <span className="shrink-0 whitespace-nowrap tabular-nums">{money(r.exVat)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      );
  }

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal aria-labelledby="results-drill-title">
      <div
        ref={cardRef}
        className="relative flex max-h-[100dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-gray-200 bg-white shadow-xl sm:max-h-[85vh] sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-4 py-3">
          <div className="min-w-0">
            <h2 id="results-drill-title" className="text-base font-semibold text-gray-900">
              {title}
            </h2>
            <p className="text-xs text-gray-500">{when}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {drill.type !== "purchaseMonth" && drill.month ? (
              <Button size="sm" variant="ghost" className="min-h-10 md:min-h-0" onClick={() => onDrill({ ...drill, month: null } as Drill)}>
                {D.wholePeriod}
              </Button>
            ) : null}
            <Button size="sm" variant="outline" className="min-h-10 md:min-h-0" onClick={onClose} aria-label={D.close}>
              <XIcon className="h-4 w-4" aria-hidden />
              <span className="ml-1 hidden sm:inline">{D.close}</span>
            </Button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <Fragment key={`${drill.type}|${drill.month ?? ""}`}>{body}</Fragment>
        </div>
      </div>
    </div>,
    document.body,
  );
}
