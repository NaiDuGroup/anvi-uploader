"use client";

/**
 * «Данные обновлены» — one quiet line on every «Бухгалтерия» tab: when the
 * nightly e-Factura (sales, purchases) and MAIB loads last succeeded. A job
 * without a successful run for more than 26 h turns amber («не обновлялось
 * с …»); the tooltip shows the last error when the newest run failed.
 */
import useSWR from "swr";
import { RefreshCw } from "lucide-react";
import { fetcher } from "@/lib/swr/fetcher";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { cn } from "@/lib/utils";
import type { DataFreshnessResponse } from "@/lib/jobs/jobStatus";
import { describeJob, freshnessLabels } from "@/lib/jobs/freshnessLabels";

export const DATA_FRESHNESS_API = "/api/admin/bookkeeping/data-freshness";

export function DataFreshnessStrip() {
  const locale = useLanguageStore((s) => s.locale);
  const L = freshnessLabels(locale);
  const { data } = useSWR<DataFreshnessResponse>(DATA_FRESHNESS_API, fetcher, {
    revalidateOnFocus: true,
    refreshInterval: 300_000,
  });
  if (!data?.jobs?.length) return null;
  const now = new Date();

  return (
    <div className="mx-auto w-full max-w-[1600px] px-3 pt-2 sm:px-5">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500" aria-live="polite">
        <span className="inline-flex items-center gap-1 font-medium text-gray-600">
          <RefreshCw className="h-3.5 w-3.5 text-gray-400" aria-hidden />
          {L.title}:
        </span>
        {data.jobs.map((s) => {
          const d = describeJob(s, L, now);
          const failed = s.lastRunOk === false;
          return (
            <span
              key={s.job}
              title={d.title}
              className={cn(
                "inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums",
                d.tone === "stale" && "font-medium text-amber-700",
                d.tone === "off" && "text-gray-400",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 shrink-0 rounded-full",
                  d.tone === "stale" || failed ? "bg-amber-500" : d.tone === "off" ? "bg-gray-300" : "bg-emerald-500",
                )}
                aria-hidden
              />
              {d.text}
            </span>
          );
        })}
      </p>
    </div>
  );
}
