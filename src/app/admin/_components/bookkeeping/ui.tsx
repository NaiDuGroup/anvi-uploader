"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronRight } from "lucide-react";
import { formatMoney } from "@/lib/reconciliation/labels";
import type { Locale } from "@/lib/i18n/types";
import { cn } from "@/lib/utils";

export function useMoney(locale: Locale): (n: number) => string {
  return (n: number) => formatMoney(n.toFixed(2), "MDL", locale);
}

/** One big number at the top of a page. */
export function StatTile({
  label,
  value,
  sub,
  extra,
  tone = "text-gray-900",
  active,
  onClick,
}: {
  label: string;
  value: string;
  sub?: string | null;
  /** Small lines under the number (e.g. «+ прошлые годы: …»). */
  extra?: ReadonlyArray<string | null | false> | null;
  tone?: string;
  active?: boolean;
  onClick?: () => void;
}) {
  const lines = (extra ?? []).filter((l): l is string => typeof l === "string" && l.length > 0);
  const inner = (
    <>
      {/* Phone: one compact line (label left, number right); from sm: stacked. */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 min-[420px]:block">
        <div className="text-xs text-gray-500">{label}</div>
        <div className={cn("text-base font-semibold tabular-nums min-[420px]:mt-0.5 min-[420px]:text-lg sm:text-xl", tone)}>
          {value}
        </div>
      </div>
      {sub ? <div className="text-xs text-gray-500 min-[420px]:mt-0.5">{sub}</div> : null}
      {lines.map((l) => (
        <div key={l} className="text-xs tabular-nums text-gray-500">
          {l}
        </div>
      ))}
    </>
  );
  const cls = cn(
    "h-full w-full rounded-xl border bg-white px-3 py-2 text-left shadow-sm min-[420px]:py-2.5",
    active ? "border-gray-900 ring-1 ring-gray-900" : "border-gray-200",
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(cls, "transition hover:border-gray-300")} aria-pressed={active}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

/**
 * A «Сегодня» block: title + count, one plain line, content, «Все →».
 * Empty: a calm one-liner with a tick.
 */
export function TodayBlock({
  id,
  title,
  count,
  countTone = "bg-amber-100 text-amber-800",
  hint,
  emptyText,
  empty,
  href,
  hrefLabel,
  aside,
  children,
}: {
  id?: string;
  title: string;
  count?: number | null;
  countTone?: string;
  hint: string;
  emptyText: string;
  empty: boolean;
  href?: string | null;
  hrefLabel?: string;
  aside?: ReactNode;
  children?: ReactNode;
}) {
  if (empty) {
    return (
      <section
        id={id}
        className="flex scroll-mt-40 items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-600 shadow-sm"
      >
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
        <span className="min-w-0">{emptyText}</span>
        {href ? (
          <Link href={href} className="ml-auto shrink-0 text-xs text-gray-400 hover:text-gray-700">
            {hrefLabel}
          </Link>
        ) : null}
      </section>
    );
  }
  return (
    <section id={id} className="scroll-mt-40 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900">
            {title}
            {count != null ? (
              <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums", countTone)}>{count}</span>
            ) : null}
          </h2>
          <p className="mt-0.5 text-sm text-gray-500">{hint}</p>
        </div>
        <div className="flex items-center gap-3">
          {aside}
          {href ? (
            <Link
              href={href}
              className="inline-flex min-h-10 items-center gap-0.5 text-sm font-medium text-sky-700 hover:underline md:min-h-0"
            >
              {hrefLabel}
              <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          ) : null}
        </div>
      </div>
      {children ? <div className="mt-3">{children}</div> : null}
    </section>
  );
}

/** Row of a short list inside a block: name left, amount right, link to a card. */
export function BlockRow({
  href,
  title,
  sub,
  amount,
  amountTone = "text-gray-900",
  amountSub,
}: {
  href: string;
  title: string;
  sub?: string | null;
  amount: string;
  amountTone?: string;
  amountSub?: string | null;
}) {
  return (
    <li>
      <Link
        href={href}
        className="flex items-start justify-between gap-3 rounded-lg px-2 py-2 hover:bg-gray-50"
      >
        <span className="min-w-0">
          <span className="block break-words text-sm font-medium text-gray-900">{title}</span>
          {sub ? <span className="block text-xs text-gray-500">{sub}</span> : null}
        </span>
        <span className="shrink-0 text-right">
          <span className={cn("block whitespace-nowrap text-sm font-semibold tabular-nums", amountTone)}>{amount}</span>
          {amountSub ? <span className="block whitespace-nowrap text-xs text-gray-500">{amountSub}</span> : null}
        </span>
      </Link>
    </li>
  );
}

export function LoadingBlock() {
  return (
    <div className="flex justify-center py-16">
      <span className="h-6 w-6 animate-spin rounded-full border-2 border-gray-300 border-t-gray-600" aria-hidden />
    </div>
  );
}

export function ErrorLine({ text }: { text: string }) {
  return <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{text}</p>;
}

/** «не подписана клиентом» / «похоже на дубль — аннулировать в e-Factura» next to an invoice. */
export function InvoiceSignChip({
  mark,
  labels,
  className,
}: {
  mark: { unsigned?: boolean; duplicate?: boolean } | null | undefined;
  labels: { unsignedChip: string; duplicateChip: string };
  className?: string;
}) {
  if (!mark?.unsigned && !mark?.duplicate) return null;
  const dup = mark.duplicate === true;
  return (
    <span
      className={cn(
        "inline-block rounded-full px-1.5 py-0.5 text-[10px] font-medium leading-4 ring-1",
        dup ? "bg-orange-50 text-orange-800 ring-orange-200" : "bg-gray-50 text-gray-600 ring-gray-200",
        className,
      )}
    >
      {dup ? labels.duplicateChip : labels.unsignedChip}
    </span>
  );
}
