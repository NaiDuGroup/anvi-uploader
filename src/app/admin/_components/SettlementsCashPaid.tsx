"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { Banknote, ChevronDown, FileSpreadsheet, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { fetcher } from "@/lib/swr/fetcher";
import { formatShortDate } from "@/lib/reconciliation/labels";
import { cashCsvRows, CASH_SOURCES, type CashPaidListResponse, type CashPaidSummary, type CashSource } from "@/lib/settlements/cashPaid";
import type { CashPaidLabels } from "@/lib/settlements/cashPaidLabels";
import { toCsv } from "@/lib/settlements/simple";
import { cn } from "@/lib/utils";

export const CASH_BADGE = "bg-teal-50 text-teal-800 ring-teal-200";

type CashPaidDialogProps = {
  open: boolean;
  count: number;
  /** Formatted sum. */
  sum: string;
  C: CashPaidLabels;
  busy: boolean;
  onSave: (v: { source: CashSource; paidAt: string | null; note: string | null }) => void;
  onClose: () => void;
};

/** «Оплачено наличными…»: source radio, optional payment date, note, count + sum. Fresh form on every open. */
export function CashPaidDialog(props: CashPaidDialogProps) {
  return props.open ? <CashPaidDialogBody {...props} /> : null;
}

function CashPaidDialogBody({
  count,
  sum,
  C,
  busy,
  onSave,
  onClose,
}: CashPaidDialogProps) {
  const [source, setSource] = useState<CashSource>("unknown");
  const [paidAt, setPaidAt] = useState("");
  const [note, setNote] = useState("");
  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    },
    [busy, onClose],
  );
  useEffect(() => {
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onKey]);
  useBodyScrollLock(true);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      role="dialog"
      aria-modal
      aria-labelledby="cash-paid-title"
    >
      <div
        className="absolute inset-0 z-0 touch-none"
        aria-hidden
      />
      <div className="relative z-10 max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-2xl border border-gray-200 bg-white p-4 shadow-xl sm:rounded-2xl sm:p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 ring-1 ring-teal-100">
            <Banknote className="h-5 w-5 text-teal-700" aria-hidden />
          </div>
          <div className="min-w-0">
            <h2 id="cash-paid-title" className="text-base font-semibold text-gray-900 sm:text-lg">
              {C.dialogTitle}
            </h2>
            <p className="mt-0.5 text-sm font-medium tabular-nums text-gray-800">{C.dialogCount(count, sum)}</p>
          </div>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-gray-500">{C.dialogHint}</p>

        <fieldset className="mt-4">
          <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-gray-500">{C.sourceTitle}</legend>
          <div className="space-y-1.5">
            {CASH_SOURCES.map((s) => (
              <label
                key={s}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm",
                  source === s ? "border-teal-400 bg-teal-50/60 text-gray-900" : "border-gray-200 text-gray-700",
                )}
              >
                <input
                  type="radio"
                  name="cash-source"
                  value={s}
                  checked={source === s}
                  onChange={() => setSource(s)}
                  className="h-4 w-4 accent-teal-600"
                />
                {C.sourceLong[s]}
              </label>
            ))}
          </div>
        </fieldset>

        <label className="mt-4 block text-sm">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-gray-500">{C.paidAtLabel}</span>
          <Input type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} className="h-11 md:h-9" />
          <span className="mt-0.5 block text-[11px] text-gray-400">{C.paidAtHint}</span>
        </label>

        <label className="mt-3 block text-sm">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-gray-500">{C.noteLabel}</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 500))}
            placeholder={C.notePlaceholder}
            rows={2}
            className="w-full rounded-md border border-gray-200 px-3 py-2 text-base focus:border-gray-400 focus:outline-none md:text-sm"
          />
        </label>

        <div className="mt-5 flex flex-col-reverse gap-2 border-t border-gray-100 pt-4 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" className="h-11 md:h-9" onClick={onClose} disabled={busy}>
            {C.cancel}
          </Button>
          <Button
            type="button"
            className="h-11 gap-2 md:h-9"
            disabled={busy || count === 0}
            onClick={() => onSave({ source, paidAt: paidAt || null, note: note.trim() || null })}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Banknote className="h-4 w-4" aria-hidden />}
            {C.save}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * «Оплачено наличными: N фактур на X (касса A, владелец B, неизвестно C)» — opens
 * the list grouped by supplier with a CSV for the accountant (read-only).
 */
export function CashPaidSummaryLine({
  summary,
  C,
  money,
}: {
  summary: CashPaidSummary | undefined;
  C: CashPaidLabels;
  money: (n: number) => string;
}) {
  const [open, setOpen] = useState(false);
  const { data, isLoading } = useSWR<CashPaidListResponse>(
    open ? "/api/admin/settlements/cash-paid" : null,
    fetcher,
    { revalidateOnFocus: false },
  );
  if (!summary || summary.count === 0) return null;
  const b = summary.bySource;

  function downloadCsv() {
    if (!data) return;
    const blob = new Blob([toCsv(cashCsvRows(data, C.csvLabels))], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `oplacheno-nalichnymi-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="rounded-xl border border-teal-200 bg-teal-50/40 shadow-sm">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-start gap-2 px-3 py-2.5 text-left sm:items-center sm:px-4"
      >
        <Banknote className="mt-0.5 h-4 w-4 shrink-0 text-teal-700 sm:mt-0" aria-hidden />
        <span className="min-w-0 flex-1 text-sm">
          <span className="font-medium text-gray-900">{C.summaryLine(summary.count, money(summary.sum))}</span>{" "}
          <span className="text-gray-500">
            ({C.summaryBySource(money(b.till.sum), money(b.owner.sum), money(b.unknown.sum), b.staff?.count ? money(b.staff.sum) : null)})
          </span>
          {summary.beforeStart?.count ? (
            <span className="block text-xs text-gray-400">
              {C.summaryBeforeStart(summary.beforeStart.count, money(summary.beforeStart.sum))}
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 items-center gap-1 text-xs text-teal-800">
          <span className="hidden sm:inline">{open ? C.summaryClose : C.summaryOpen}</span>
          <ChevronDown className={cn("h-4 w-4 transition-transform", open ? "" : "-rotate-90")} aria-hidden />
        </span>
      </button>
      {open ? (
        <div className="space-y-3 border-t border-teal-100 bg-white px-3 py-3 sm:px-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="text-sm font-medium text-gray-900">{C.listTitle}</div>
              <p className="text-xs text-gray-500">{C.listHint}</p>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-10 w-full gap-1.5 sm:w-auto md:h-8"
              disabled={!data || data.groups.length === 0}
              onClick={downloadCsv}
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden />
              {C.csv}
            </Button>
          </div>
          {isLoading && !data ? (
            <div className="flex justify-center py-4">
              <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
            </div>
          ) : !data || data.groups.length === 0 ? (
            <p className="text-xs text-gray-500">{C.listEmpty}</p>
          ) : (
            <ul className="space-y-2">
              {data.groups.map((g) => (
                <li key={g.idno} className="rounded-lg border border-gray-200">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-gray-100 bg-gray-50/60 px-2.5 py-2">
                    <Link
                      href={`/admin/bookkeeping/settlements/${encodeURIComponent(g.idno)}#supplier-match`}
                      className="min-w-0 break-words text-sm font-medium text-gray-900 hover:underline"
                      title={C.openCard}
                    >
                      {g.name}
                    </Link>
                    <span className="text-xs tabular-nums text-gray-600">
                      {C.invoices(g.count)} · <span className="font-medium text-gray-900">{money(g.sum)}</span>
                    </span>
                    <span className="w-full text-[11px] text-gray-400">
                      IDNO {g.idno} ·{" "}
                      {C.summaryBySource(
                        money(g.bySource.till.sum),
                        money(g.bySource.owner.sum),
                        money(g.bySource.unknown.sum),
                        g.bySource.staff?.count ? money(g.bySource.staff.sum) : null,
                      )}
                    </span>
                  </div>
                  <ul className="divide-y divide-gray-100">
                    {g.invoices.map((i) => (
                      <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-2.5 py-1.5 text-xs">
                        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="font-medium text-gray-900">{i.document}</span>
                          <span className="text-gray-500">{formatShortDate(i.issueDate)}</span>
                          <span className={cn("rounded-full px-1.5 py-0.5 text-[11px] ring-1", CASH_BADGE)}>
                            {C.badge(C.sourceShort[i.source])}
                          </span>
                          {i.beforeStart ? (
                            <span
                              className="rounded-full bg-gray-50 px-1.5 py-0.5 text-[11px] text-gray-500 ring-1 ring-gray-200"
                              title={C.beforeStartHint}
                            >
                              {C.beforeStartBadge}
                            </span>
                          ) : null}
                          {i.paidAt.slice(0, 10) !== (i.issueDate ?? "").slice(0, 10) ? (
                            <span className="text-gray-400">
                              {C.colPaid.toLowerCase()} {formatShortDate(i.paidAt)}
                            </span>
                          ) : null}
                        </span>
                        <span className="tabular-nums text-gray-700">{money(i.total)}</span>
                        {i.note || i.markedBy ? (
                          <span className="w-full break-words text-gray-400">
                            {[i.note, i.markedBy].filter(Boolean).join(" · ")}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
