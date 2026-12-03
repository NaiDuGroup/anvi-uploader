"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, MessageCircleQuestion, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useDebounce } from "@/hooks/useDebounce";
import { formatShortDate } from "@/lib/reconciliation/labels";
import type { SettlementLabels } from "@/lib/settlements/labels";
import {
  buildWhoBlocks,
  DEBT_SORT_STORAGE_PREFIX,
  parseDebtSort,
  sortWhoRows,
  whoParts,
  type DebtSort,
  type WhoBlock,
  type WhoBlockKey,
} from "@/lib/settlements/simple";
import { whoSentence, type SimpleLabels } from "@/lib/settlements/simpleLabels";
import type { AgingBucket, SettlementRow, SettlementSummary } from "@/lib/settlements/types";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { getCashPaidLabels } from "@/lib/settlements/cashPaidLabels";
import { CashPaidSummaryLine } from "./SettlementsCashPaid";

const STEP = 20;

const TONE: Record<WhoBlockKey, { text: string; ring: string; head: string }> = {
  they_owe: { text: "text-amber-700", ring: "border-amber-200", head: "bg-amber-50/70" },
  we_owe: { text: "text-rose-700", ring: "border-rose-200", head: "bg-rose-50/70" },
  we_overpaid: { text: "text-violet-700", ring: "border-violet-200", head: "bg-violet-50/70" },
  they_overpaid: { text: "text-sky-700", ring: "border-sky-200", head: "bg-sky-50/70" },
};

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

export default function SettlementsWho({
  rows,
  summary,
  questionIdnos,
  S,
  L,
  money,
  amt,
}: {
  rows: SettlementRow[];
  summary: SettlementSummary;
  questionIdnos: ReadonlySet<string>;
  S: SimpleLabels;
  L: SettlementLabels;
  money: (n: number) => string;
  /** Short amount for sentences (no currency). */
  amt: (n: number) => string;
}) {
  const [query, setQuery] = useState("");
  const debounced = useDebounce(query, 200);
  const totals = useMemo(() => buildWhoBlocks(rows), [rows]);
  const blocks = useMemo(() => buildWhoBlocks(rows, debounced), [rows, debounced]);
  const locale = useLanguageStore((s) => s.locale);
  const C = getCashPaidLabels(locale);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-base font-semibold text-gray-900 sm:text-lg">
            {S.who.totalLine(money(totals.they_owe.total), money(totals.we_owe.total))}
          </p>
          <p className="max-w-3xl text-sm text-gray-500">{S.who.hint}</p>
        </div>
        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={S.who.search}
            aria-label={S.who.search}
            className="h-10 pl-8"
          />
        </div>
      </div>

      <CashPaidSummaryLine summary={summary.cashPaid} C={C} money={money} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <WhoBlockCard block={blocks.they_owe} aging={summary.theyOweAging} questionIdnos={questionIdnos} S={S} L={L} money={money} amt={amt} />
        <WhoBlockCard block={blocks.we_owe} aging={summary.weOweAging} questionIdnos={questionIdnos} S={S} L={L} money={money} amt={amt} />
        <WhoBlockCard block={blocks.we_overpaid} questionIdnos={questionIdnos} S={S} L={L} money={money} amt={amt} />
        <WhoBlockCard block={blocks.they_overpaid} questionIdnos={questionIdnos} S={S} L={L} money={money} amt={amt} />
      </div>
    </div>
  );
}

function WhoBlockCard({
  block,
  aging,
  questionIdnos,
  S,
  L,
  money,
  amt,
}: {
  block: WhoBlock;
  /** Debt blocks only: the age strip + the sort toggle. */
  aging?: AgingBucket[];
  questionIdnos: ReadonlySet<string>;
  S: SimpleLabels;
  L: SettlementLabels;
  money: (n: number) => string;
  amt: (n: number) => string;
}) {
  const debt = Boolean(aging);
  const [sort, setSort] = useDebtSort(debt ? block.key : null);
  const [limit, setLimit] = useState(STEP);
  const sorted = useMemo(() => (debt ? sortWhoRows(block.rows, sort) : block.rows), [block.rows, sort, debt]);
  const tone = TONE[block.key];
  const visible = sorted.slice(0, limit);

  return (
    <section className={cn("min-w-0 overflow-hidden rounded-xl border bg-white shadow-sm", tone.ring)}>
      <header className={cn("space-y-2 border-b border-gray-100 px-3 py-3 sm:px-4", tone.head)}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-gray-900">{S.who.blocks[block.key]}</h3>
            <p className="text-xs text-gray-500">{S.who.blockHints[block.key]}</p>
          </div>
          <div className="text-right">
            <div className={cn("text-lg font-semibold tabular-nums", tone.text)}>{money(block.total)}</div>
            <div className="text-xs text-gray-500">{S.who.firms(block.count)}</div>
          </div>
        </div>
        {aging ? <AgeStrip buckets={aging} L={L} money={money} /> : null}
        {debt && block.count > 1 ? (
          <DebtSortToggle
            value={sort}
            onChange={(s) => {
              setSort(s);
              setLimit(STEP);
            }}
            S={S}
          />
        ) : null}
      </header>

      {block.count === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-gray-500">{S.who.empty}</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {visible.map((row) => (
            <WhoRow key={row.idno} row={row} block={block.key} asked={questionIdnos.has(row.idno)} S={S} L={L} money={money} amt={amt} />
          ))}
        </ul>
      )}

      {sorted.length > limit ? (
        <div className="border-t border-gray-100 p-2">
          <Button variant="ghost" className="h-10 w-full text-sm" onClick={() => setLimit(limit + STEP)}>
            {S.who.showMore(Math.min(STEP, sorted.length - limit))}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function WhoRow({
  row,
  block,
  asked,
  S,
  L,
  money,
  amt,
}: {
  row: SettlementRow;
  block: WhoBlockKey;
  asked: boolean;
  S: SimpleLabels;
  L: SettlementLabels;
  money: (n: number) => string;
  amt: (n: number) => string;
}) {
  const router = useRouter();
  const href = `/admin/bookkeeping/settlements/${encodeURIComponent(row.idno)}`;
  const duplicate = row.flags.some((f) => f.kind === "duplicate_sale");
  const sentence = whoSentence(whoParts(row), S, amt);
  const pill = "inline-flex min-h-6 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1";
  return (
    <li
      role="link"
      tabIndex={0}
      onClick={() => router.push(href)}
      onKeyDown={(e) => {
        if (e.key === "Enter") router.push(href);
      }}
      className="flex cursor-pointer items-start gap-2 px-3 py-2.5 hover:bg-gray-50 focus:bg-gray-50 focus:outline-none sm:px-4"
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="min-w-0 break-words text-sm font-medium text-gray-900">{row.name}</span>
          {asked ? (
            <Link
              href={`${href}#questions`}
              onClick={(e) => e.stopPropagation()}
              title={S.who.badgeAccountantHint}
              className={cn(pill, "bg-amber-50 text-amber-800 ring-amber-200 hover:bg-amber-100")}
            >
              <MessageCircleQuestion className="h-3 w-3" />
              {S.who.badgeAccountant}
            </Link>
          ) : null}
          {duplicate ? (
            <span className={cn(pill, "bg-orange-50 text-orange-800 ring-orange-200")} title={L.age.badgeDuplicateHint}>
              {L.age.badgeDuplicate}
            </span>
          ) : null}
          {row.mutual ? (
            <span className={cn(pill, "bg-slate-50 text-slate-700 ring-slate-200")} title={L.age.badgeMutualHint}>
              {L.age.badgeMutual}
            </span>
          ) : null}
        </div>
        <p className="break-words text-xs leading-5 text-gray-600">
          {sentence ? <>{sentence} → </> : null}
          <span className={cn("font-semibold", TONE[block].text)}>{S.who.result[block](`${amt(Math.abs(row.balance))} MDL`)}</span>
          {row.debtSince && row.debtDays !== null ? (
            <span className="text-gray-500"> · {S.who.since(formatShortDate(row.debtSince), row.debtDays)}</span>
          ) : null}
        </p>
      </div>
      <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-gray-300" aria-hidden />
    </li>
  );
}

function AgeStrip({ buckets, L, money }: { buckets: AgingBucket[]; L: SettlementLabels; money: (n: number) => string }) {
  return (
    <div className="flex flex-wrap gap-1.5" aria-label={L.age.stripTitle}>
      {buckets.map((b, i) => (
        <span
          key={b.key}
          className={cn(
            "inline-flex min-w-0 items-baseline gap-1 rounded-md px-2 py-1 text-[11px]",
            i === 0 ? "bg-white text-gray-700" : i === 1 ? "bg-amber-100/70 text-amber-900" : "bg-rose-100/70 text-rose-900",
          )}
        >
          <span className="text-gray-500">{L.age.buckets[b.key]}</span>
          <span className="font-semibold tabular-nums">{money(b.sum)}</span>
          <span className="text-gray-400">· {b.count}</span>
        </span>
      ))}
    </div>
  );
}
