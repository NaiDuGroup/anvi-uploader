"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CalendarClock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { formatShortDate } from "@/lib/reconciliation/labels";
import type { Locale } from "@/lib/i18n/types";
import { MAX_CARRY_MONTHS, shiftMonths, type CutoverDto } from "@/lib/settlements/cutover";
import { formatCutoverWindow, type CutoverLabels } from "@/lib/settlements/labels";
import { getBookkeepingLabels } from "@/lib/bookkeeping/labels";
import { DEFAULT_PAYMENT_TERM_DAYS, MAX_PAYMENT_TERM_DAYS } from "@/lib/settlements/paymentTerm";

const ymd = (day: string) => formatShortDate(`${day}T12:00:00Z`);

/**
 * «Учёт с 01.01.2026 · срок оплаты 14 дней · изменить» + the note under it. The link (and the
 * dialog) only for the super admin; the accountant just reads.
 */
export default function SettlementsCutoverHeader({
  cutover,
  paymentTermDays,
  T,
  locale,
  canEdit,
  onSaved,
}: {
  cutover: CutoverDto | null | undefined;
  /** «Срок оплаты, дней» (accounting settings); edited in the same dialog. */
  paymentTermDays?: number;
  T: CutoverLabels;
  locale: Locale;
  canEdit: boolean;
  onSaved: () => Promise<unknown> | void;
}) {
  const [open, setOpen] = useState(false);
  const B = getBookkeepingLabels(locale);
  if (!cutover) return null;
  const term = paymentTermDays ?? DEFAULT_PAYMENT_TERM_DAYS;
  const win = formatCutoverWindow(cutover.windowStart, cutover.startDate, locale);
  return (
    <div className="mb-3 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm shadow-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <CalendarClock className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
        <span className="font-medium text-gray-900">{T.since(ymd(cutover.startDate))}</span>
        <span className="text-gray-300">·</span>
        <span className="text-gray-700">{B.term.inline(term)}</span>
        {canEdit ? (
          <>
            <span className="text-gray-300">·</span>
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="min-h-9 text-sm text-sky-700 underline-offset-2 hover:underline md:min-h-0"
            >
              {T.change}
            </button>
          </>
        ) : null}
      </div>
      <p className="mt-0.5 text-xs text-gray-500">{T.note(ymd(cutover.startDate), win)}</p>
      {open ? (
        <CutoverDialog
          cutover={cutover}
          paymentTermDays={term}
          T={T}
          locale={locale}
          onClose={() => setOpen(false)}
          onSaved={async () => {
            await onSaved();
            setOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

function CutoverDialog({
  cutover,
  paymentTermDays,
  T,
  locale,
  onClose,
  onSaved,
}: {
  cutover: CutoverDto;
  paymentTermDays: number;
  T: CutoverLabels;
  locale: Locale;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [start, setStart] = useState(cutover.startDate);
  const [months, setMonths] = useState(String(cutover.carryMonths));
  const [termText, setTermText] = useState(String(paymentTermDays));
  const B = getBookkeepingLabels(locale);
  const [busy, setBusy] = useState(false);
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

  const n = Number(months);
  const term = Number(termText);
  const termValid = termText.trim() !== "" && Number.isInteger(term) && term >= 0 && term <= MAX_PAYMENT_TERM_DAYS;
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(start) && Number.isInteger(n) && n >= 0 && n <= MAX_CARRY_MONTHS && termValid;
  const preview = valid ? formatCutoverWindow(shiftMonths(start, n), start, locale) : null;

  async function save() {
    if (!valid) {
      toast.error(T.invalid);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin/settlements/cutover", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startDate: start, carryMonths: n, paymentTermDays: term }),
      });
      if (!res.ok) throw new Error(String(res.status));
      await onSaved();
      toast.success(T.saved);
    } catch {
      toast.error(T.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      role="dialog"
      aria-modal
      aria-labelledby="cutover-title"
    >
      <div
        className="absolute inset-0 z-0 touch-none"
        aria-hidden
      />
      <div className="relative z-10 max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-2xl border border-gray-200 bg-white p-4 shadow-xl sm:rounded-2xl sm:p-6">
        <h2 id="cutover-title" className="text-base font-semibold text-gray-900 sm:text-lg">
          {T.dialogTitle}
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-gray-500">{T.dialogHint}</p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-gray-500">{T.startDate}</span>
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="h-11 md:h-9" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-gray-500">{T.carryMonths}</span>
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_CARRY_MONTHS}
              step={1}
              value={months}
              onChange={(e) => setMonths(e.target.value)}
              className="h-11 tabular-nums md:h-9"
            />
          </label>
        </div>
        {valid ? <p className="mt-2 text-xs text-gray-500">{T.carryHint(preview)}</p> : null}
        <label className="mt-4 block text-sm">
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-gray-500">{B.term.label}</span>
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            max={MAX_PAYMENT_TERM_DAYS}
            step={1}
            value={termText}
            onChange={(e) => setTermText(e.target.value)}
            className="h-11 tabular-nums sm:max-w-[10rem] md:h-9"
          />
          <span className="mt-1 block text-xs text-gray-500">{B.term.hint}</span>
        </label>
        <div className="mt-5 flex flex-col-reverse gap-2 border-t border-gray-100 pt-4 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" className="h-11 md:h-9" onClick={onClose} disabled={busy}>
            {T.cancel}
          </Button>
          <Button type="button" className="h-11 gap-2 md:h-9" disabled={busy || !valid} onClick={save}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {T.save}
          </Button>
        </div>
      </div>
    </div>
  );
}
