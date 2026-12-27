"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Loader2, Merge, StickyNote, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useDialogFocus, useEscapeToClose } from "@/hooks/useDialogFocus";
import { formatAmountMdl } from "@/lib/money";
import { orderHash } from "@/lib/orderMerge/orderHash";
import {
  defaultKeepId,
  mergedNotes,
  mergedPrice,
  mergeProblems,
  mergeSequence,
  notesTooLong,
  type MergeProblem,
} from "@/lib/orderMerge/orderMergeRules";
import type { MergePreviewOrder } from "@/lib/orderMerge/orderMergeServer";
import { lineInWords } from "@/lib/orderHistoryChanges";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";

type PreviewOrder = MergePreviewOrder & { fingerprint: string };

const DATE_LOCALES = { ru: "ru-RU", ro: "ro-RO", en: "en-GB" } as const;
const JSON_HEADERS = { "Content-Type": "application/json", "x-no-error-toast": "1" };

/**
 * «Объединить в один заказ»: the orders with their lines, prices and notes,
 * which number stays, and what the result will be. The server checks it all
 * again; if anything changed meanwhile, the fresh data is shown instead.
 */
export function OrderMergeDialog({
  orderIds,
  onClose,
  onMerged,
}: {
  orderIds: readonly string[];
  onClose: () => void;
  onMerged: () => void;
}) {
  const t = useLanguageStore((s) => s.t);
  const locale = useLanguageStore((s) => s.locale);
  const m = t.orderMerge;
  const titleId = useId();
  const radioName = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const [orders, setOrders] = useState<PreviewOrder[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [keepChoice, setKeepChoice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useDialogFocus(cardRef, { open: true, busy, initialFocus: "[data-merge-cancel]" });
  useEscapeToClose(onClose, { disabled: busy });
  useBodyScrollLock();

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      const res = await fetch("/api/admin/orders/merge/preview", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ orderIds }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setOrders(((await res.json()) as { orders: PreviewOrder[] }).orders);
    } catch {
      setLoadFailed(true);
    }
  }, [orderIds]);

  useEffect(() => {
    void load();
  }, [load]);

  const problemText = (list: readonly MergeProblem[]): string[] =>
    list.map((p) => m.problems[p.code](p.orderNumbers.map(orderHash).join(", ")));

  const included = useMemo(() => (orders ?? []).filter((o) => !excluded.has(o.id)), [orders, excluded]);
  const keepId = included.some((o) => o.id === keepChoice) ? keepChoice : defaultKeepId(included);
  const seq = useMemo(() => (keepId ? mergeSequence(included, keepId) : []), [included, keepId]);
  const keep = seq[0] ?? null;
  const notes = mergedNotes(seq.map((o) => ({ orderNumber: o.orderNumber, notes: o.notes, lineCount: o.lines.length })));
  const price = mergedPrice(seq.map((o) => o.price));
  const unpriced = seq.filter((o) => o.price == null);
  const problems: MergeProblem[] = [
    ...mergeProblems(included),
    ...(notesTooLong(notes) ? [{ code: "notes_too_long" as const, orderNumbers: [] }] : []),
  ];
  const lineCount = seq.reduce((n, o) => n + o.lines.length, 0);

  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(DATE_LOCALES[locale], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }),
    [locale],
  );
  const money = (v: number | null) => (v == null ? m.noPrice : formatAmountMdl(v, t.admin.currency));

  const toggleIncluded = (id: string) => {
    setError(null);
    setExcluded((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const confirm = async () => {
    // Ref guard: a double click must not send the request twice.
    if (busyRef.current || !keep || problems.length > 0) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/orders/merge", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ keepId: keep.id, orders: seq.map((o) => ({ id: o.id, fingerprint: o.fingerprint })) }),
      });
      if (res.ok) {
        toast.success(m.done(orderHash(keep.orderNumber), seq.length));
        onMerged();
        return;
      }
      const body = (await res.json().catch(() => ({}))) as { code?: string; problems?: MergeProblem[] };
      if (res.status === 409) {
        setError(body.code === "changed" ? m.changed : problemText(body.problems ?? []).join(" ") || m.failed);
        await load();
      } else {
        setError(m.failed);
      }
    } catch {
      // The answer may be lost although the merge went through: pressing again is safe (`alreadyMerged`).
      setError(m.failed);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      role="dialog"
      aria-modal
      aria-labelledby={titleId}
      data-testid="order-merge-dialog"
    >
      <div
        ref={cardRef}
        className="flex max-h-[94dvh] w-full max-w-2xl flex-col rounded-t-2xl border border-gray-200 bg-white text-gray-900 shadow-xl sm:max-h-[90dvh] sm:rounded-2xl"
      >
        <div className="flex items-start gap-3 border-b border-gray-100 px-4 py-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-lg font-semibold leading-snug">
              {m.title}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-gray-600">{m.intro}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={m.close}
            className="-mr-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-600 disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          {!orders ? (
            loadFailed ? (
              <div className="py-10 text-center">
                <p className="text-sm text-gray-600">{m.loadFailed}</p>
                <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
                  {m.retry}
                </Button>
              </div>
            ) : (
              <p className="flex items-center justify-center gap-2 py-10 text-sm text-gray-500">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                {m.loading}
              </p>
            )
          ) : (
            <>
              <ul className="space-y-2.5">
                {orders.map((o) => {
                  const on = !excluded.has(o.id);
                  const stays = on && o.id === keepId;
                  const number = orderHash(o.orderNumber);
                  return (
                    <li
                      key={o.id}
                      data-testid={`order-merge-item-${o.orderNumber}`}
                      className={cn(
                        "rounded-xl border p-3 transition-colors",
                        stays ? "border-amber-300 bg-amber-50/60" : "border-gray-200",
                        !on && "opacity-55",
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={on}
                          disabled={busy}
                          onChange={() => toggleIncluded(o.id)}
                          aria-label={m.include(number)}
                          className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-gray-300 accent-amber-500"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                            <p className="font-mono text-sm font-semibold">
                              {number}
                              <span className="ml-2 font-sans text-xs font-normal text-gray-500">
                                {dateFormat.format(new Date(o.createdAt))}
                              </span>
                            </p>
                            <p className={cn("text-sm font-semibold tabular-nums", o.price == null && "text-amber-700")}>
                              {money(o.price)}
                            </p>
                          </div>
                          <p className="text-xs text-gray-500 [overflow-wrap:anywhere]">
                            {[o.phone, o.clientName].filter(Boolean).join(" · ")}
                          </p>
                          <ul className="mt-1.5 space-y-0.5">
                            {o.items.map((item) => (
                              <li key={item.id} className="text-sm leading-snug [overflow-wrap:anywhere]">
                                {item.product?.[locale] ?? lineInWords(item, t)}
                                {item.qty != null ? <span className="text-gray-500"> · {m.pcs(item.qty)}</span> : null}
                              </li>
                            ))}
                          </ul>
                          {o.notes?.trim() ? (
                            <p className="mt-1.5 flex items-start gap-1.5 text-xs leading-snug text-gray-600">
                              <StickyNote className="mt-0.5 h-3 w-3 shrink-0 text-amber-500" aria-hidden />
                              <span className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">{o.notes}</span>
                            </p>
                          ) : null}
                          {on ? (
                            <label className="mt-2 inline-flex min-h-8 cursor-pointer items-center gap-2 text-xs font-medium text-gray-700">
                              <input
                                type="radio"
                                name={radioName}
                                checked={stays}
                                disabled={busy}
                                onChange={() => setKeepChoice(o.id)}
                                className="h-4 w-4 cursor-pointer accent-amber-500"
                              />
                              {stays ? m.staysBadge : m.keepNumber}
                            </label>
                          ) : null}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {problems.length > 0 ? (
                <div role="alert" data-testid="order-merge-problems" className="rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-800">
                  <p className="flex items-center gap-2 font-semibold">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                    {m.cannot}
                  </p>
                  <ul className="mt-1.5 space-y-1 pl-6">
                    {problemText(problems).map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ul>
                </div>
              ) : keep ? (
                <div data-testid="order-merge-result" className="rounded-xl bg-gray-50 px-3.5 py-3 text-sm">
                  {unpriced.length > 0 ? (
                    <p className="mb-2 text-amber-800">
                      {m.totalMissing(unpriced.map((o) => orderHash(o.orderNumber)).join(", "))}
                    </p>
                  ) : null}
                  <div>
                    <p className="text-gray-600">{m.notesResult}</p>
                    <p className="mt-0.5 whitespace-pre-line [overflow-wrap:anywhere]">{notes ?? m.noNotes}</p>
                  </div>
                  <p className="mt-3 border-t border-gray-200 pt-2.5 text-xs leading-relaxed text-gray-600">{m.afterInfo}</p>
                </div>
              ) : null}
            </>
          )}
        </div>

        <div className="border-t border-gray-100 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-4">
          {error ? (
            <p role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          ) : null}
          {/* The outcome is always in sight, however long the list above is. */}
          {keep && problems.length === 0 ? (
            <p data-testid="order-merge-total" className="mb-3 flex items-baseline justify-between gap-3 text-sm">
              <span className="text-gray-600">{m.resultTitle(orderHash(keep.orderNumber), lineCount)}</span>
              <span className={cn("shrink-0 text-base font-bold tabular-nums", price == null && "text-amber-700")}>{money(price)}</span>
            </p>
          ) : null}
          <div className="flex justify-end gap-2 max-sm:[&>button]:min-h-11 max-sm:[&>button]:flex-1">
            <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={busy} data-merge-cancel="">
              {m.cancel}
            </Button>
            <Button
              type="button"
              size="sm"
              className="gap-2"
              onClick={() => void confirm()}
              disabled={busy || !orders || problems.length > 0}
              data-testid="order-merge-confirm"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Merge className="h-4 w-4" aria-hidden />}
              {busy ? m.merging : m.confirm}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
