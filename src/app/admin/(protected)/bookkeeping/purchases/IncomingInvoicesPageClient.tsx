"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { X as XIcon } from "lucide-react";
import { getSupplierReviewLabels } from "@/lib/bookkeeping/supplierLabels";
import { BOOKKEEPING_ROUTES } from "@/lib/bookkeeping/nav";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";
import {
  PurchaseSyncFailure,
  type PurchaseInvoiceListResponse,
  type PurchaseSyncErrorResponse,
  type PurchaseSyncResult,
} from "@/lib/purchasing/dto";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { PurchaseInvoiceStatus, PurchaseLineStatus } from "@/lib/purchasing/types";
import {
  formatDate,
  formatDateTime,
  formatMdl,
  PURCHASE_API,
  STALE_SYNC_MS,
} from "@/app/admin/_components/purchasing/purchaseUi";
import { PaymentStatusPill } from "@/app/admin/_components/SupplierMatchPanel";
import { getSettlementExtraLabels } from "@/lib/settlements/checkLabels";
import { readOnlyTitle, useBookkeepingReadOnly } from "@/app/admin/_components/bookkeeping/readOnly";
import { AddPaperInvoiceButton, PaperChips } from "@/app/admin/_components/bookkeeping/PaperInvoice";
import { purchaseDocumentSpaced } from "@/lib/purchasing/purchaseDocument";
import { getPaperInvoiceLabels } from "@/lib/purchasing/paperInvoiceLabels";

enum ListFilter {
  Open = "open",
  All = "all",
}

const STATUS_TONE: Record<PurchaseInvoiceStatus, string> = {
  [PurchaseInvoiceStatus.New]: "bg-sky-50 text-sky-800 ring-sky-200",
  [PurchaseInvoiceStatus.NeedsReview]: "bg-amber-50 text-amber-800 ring-amber-200",
  [PurchaseInvoiceStatus.PartiallyPosted]: "bg-violet-50 text-violet-800 ring-violet-200",
  [PurchaseInvoiceStatus.Posted]: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  [PurchaseInvoiceStatus.Ignored]: "bg-gray-100 text-gray-600 ring-gray-200",
};

function syncFailureText(
  failure: PurchaseSyncErrorResponse | null,
  p: TranslationDictionary["purchases"],
): string {
  const summary: string =
    failure?.reason === PurchaseSyncFailure.DatabaseSchemaOutdated
      ? p.syncFailedSchema
      : failure?.reason === PurchaseSyncFailure.EFacturaUnavailable
        ? p.syncFailedEFactura
        : p.syncFailedUnknown;
  return failure?.detail ? `${summary} (${failure.detail})` : summary;
}

export default function IncomingInvoicesPageClient() {
  const { t, locale } = useLanguageStore();
  const readOnly = useBookkeepingReadOnly();
  const p = t.purchases;
  const router = useRouter();
  const [filter, setFilter] = useState<ListFilter>(ListFilter.Open);
  const [data, setData] = useState<PurchaseInvoiceListResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const autoSyncTried = useRef<boolean>(false);
  // `?supplier=<IDNO>`: «Смешанный — разобрать по строкам» from «Разбор по поставщикам».
  const supplier: string = useSearchParams()?.get("supplier")?.trim() ?? "";
  const RL = getSupplierReviewLabels(locale);

  const load = useCallback(async (): Promise<PurchaseInvoiceListResponse | null> => {
    setLoading(true);
    try {
      const q = new URLSearchParams({ filter });
      if (supplier) q.set("supplier", supplier);
      const res = await fetch(`${PURCHASE_API.list}?${q.toString()}`, { cache: "no-store" });
      if (res.status === 503) {
        setError(p.syncFailedSchema);
        return null;
      }
      if (!res.ok) throw new Error(String(res.status));
      const body: PurchaseInvoiceListResponse = await res.json();
      setData(body);
      return body;
    } catch {
      setError(p.errorGeneric);
      return null;
    } finally {
      setLoading(false);
    }
  }, [filter, supplier, p.errorGeneric, p.syncFailedSchema]);

  const sync = useCallback(async (): Promise<void> => {
    setSyncing(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(PURCHASE_API.list, { method: "POST" });
      if (!res.ok) {
        const failure: PurchaseSyncErrorResponse | null = await res.json().catch(() => null);
        setError(syncFailureText(failure, p));
        return;
      }
      const result: PurchaseSyncResult = await res.json();
      if (!result.skipped) {
        const done: string = p.syncDone(result.imported, result.autoPosted);
        setMessage(result.failedDetails > 0 ? `${done}. ${p.syncPartial(result.failedDetails)}` : done);
      }
      await load();
    } catch {
      setError(p.errorGeneric);
    } finally {
      setSyncing(false);
    }
  }, [load, p]);

  useEffect(() => {
    void load().then((body) => {
      if (!body || autoSyncTried.current || !body.live) return;
      autoSyncTried.current = true;
      const last: number = body.lastSyncedAt ? new Date(body.lastSyncedAt).getTime() : 0;
      if (Date.now() - last > STALE_SYNC_MS) void sync();
    });
    // `sync` is stable for the page lifetime except on language change; auto-sync runs once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const invoices = data?.invoices ?? [];
  const payLabels = getSettlementExtraLabels(locale).match.status;

  return (
    <main className="mx-auto w-full max-w-[1600px] px-4 pb-6 sm:px-5">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <h1 className="text-2xl font-bold tracking-tight text-gray-900">{p.title}</h1>
          <p className="mt-1 text-sm text-gray-600">{p.intro}</p>
        </div>
        <div className="flex w-full flex-col items-stretch gap-1 md:w-auto md:items-end">
          <div className="grid grid-cols-1 gap-2 md:flex">
            <AddPaperInvoiceButton
              size="default"
              disabled={readOnly}
              disabledTitle={readOnlyTitle(locale)}
              onSaved={(inv) => {
                setFilter(ListFilter.All);
                setMessage(getPaperInvoiceLabels(locale).savedMessage(inv.document));
                void load();
              }}
            />
            <Button variant="outline" asChild>
              <Link href="/admin/bookkeeping/purchases/mappings">{p.mappingsLink}</Link>
            </Button>
            <Button
              onClick={() => void sync()}
              disabled={syncing || data?.live === false || readOnly}
              title={readOnly ? readOnlyTitle(locale) : undefined}
            >
              {syncing ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <RefreshCw className="h-4 w-4" aria-hidden />
              )}
              {syncing ? p.checking : p.checkNow}
            </Button>
          </div>
          <span className="break-words text-xs text-gray-500">
            {data?.lastSyncedAt ? p.lastSync(formatDateTime(data.lastSyncedAt, locale)) : p.neverSynced}
          </span>
        </div>
      </div>

      {data?.live === false && (
        <p className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
          {p.mockMode}
        </p>
      )}
      {message && (
        <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
          {message}
        </p>
      )}
      {error && (
        <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800 ring-1 ring-red-200">
          {error}
        </p>
      )}

      <Link href={BOOKKEEPING_ROUTES.suppliersReview} className="mb-3 inline-block py-2 text-sm text-gray-600 hover:text-gray-900 md:py-0">
        {RL.backToReview}
      </Link>
      {supplier ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-gray-900 px-3 py-1 text-xs font-medium text-white">
            {RL.supplierFilter(invoices[0]?.supplierName ?? supplier)}
            <Link href={BOOKKEEPING_ROUTES.suppliersInvoices} aria-label={RL.supplierFilterClear} className="-mr-1 rounded-full p-0.5 hover:bg-white/20">
              <XIcon className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </span>
        </div>
      ) : null}
      <div className="mb-4 grid grid-cols-2 rounded-lg bg-gray-100 p-1 md:inline-flex">
        {[ListFilter.Open, ListFilter.All].map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={cn(
              "min-h-9 rounded-md px-3 py-1.5 text-sm font-medium md:min-h-0",
              filter === f ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900",
            )}
          >
            {f === ListFilter.Open ? `${p.filterOpen} (${data?.openInvoiceCount ?? 0})` : p.filterAll}
          </button>
        ))}
      </div>

      <div className="md:hidden">
        {loading && invoices.length === 0 && (
          <div className="py-8 text-center text-gray-500">
            <Loader2 className="mx-auto h-5 w-5 animate-spin" aria-hidden />
          </div>
        )}
        {!loading && invoices.length === 0 && (
          <p className="rounded-xl border border-gray-200 bg-white px-4 py-8 text-center text-sm text-gray-500">
            {filter === ListFilter.Open ? p.empty : p.emptyAll}
          </p>
        )}
        <ul className="space-y-2">
          {invoices.map((inv) => {
            const total: number = Object.values(inv.lineCounts).reduce((a, b) => a + b, 0);
            const done: number =
              inv.lineCounts[PurchaseLineStatus.Posted] + inv.lineCounts[PurchaseLineStatus.Ignored];
            return (
              <li key={inv.id}>
                <Link
                  href={`/admin/bookkeeping/purchases/${inv.id}`}
                  className="block rounded-xl border border-gray-200 bg-white p-3 text-sm shadow-sm active:bg-gray-50"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 break-words font-medium text-gray-900">
                      {inv.supplierName ?? inv.supplierIdno ?? "—"}
                    </span>
                    <span className="whitespace-nowrap font-medium tabular-nums text-gray-900">
                      {inv.totalAmount != null ? `${formatMdl(inv.totalAmount, locale)} MDL` : "—"}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-gray-500">
                    <span className="whitespace-nowrap">{formatDate(inv.deliveryDate ?? inv.issueDate, locale)}</span>
                    {" · "}
                    <span className="whitespace-nowrap">
                      {purchaseDocumentSpaced(inv.seria, inv.number)}
                    </span>
                    {inv.supplierName && inv.supplierIdno ? (
                      <>
                        {" · "}
                        <span className="whitespace-nowrap">{inv.supplierIdno}</span>
                      </>
                    ) : null}
                    {inv.source === "paper" ? null : (
                      <>
                        {" · "}
                        <span className="whitespace-nowrap tabular-nums">{p.linesProgress(done, total)}</span>
                      </>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {inv.source === "paper" ? (
                      <PaperChips pending={inv.paperPending} />
                    ) : (
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1",
                          STATUS_TONE[inv.status],
                        )}
                      >
                        {p.invoiceStatus[inv.status]}
                      </span>
                    )}
                    {inv.paymentStatus ? <PaymentStatusPill status={inv.paymentStatus} labels={payLabels} /> : null}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="hidden overflow-x-auto rounded-2xl border border-gray-200 bg-white shadow-sm md:block">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-4 py-3">{p.colInvoice}</th>
              <th className="px-4 py-3">{p.colSupplier}</th>
              <th className="px-4 py-3">{p.colDate}</th>
              <th className="px-4 py-3 text-right">{p.colTotal}</th>
              <th className="px-4 py-3">{p.colLines}</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading && invoices.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin" aria-hidden />
                </td>
              </tr>
            )}
            {!loading && invoices.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                  {filter === ListFilter.Open ? p.empty : p.emptyAll}
                </td>
              </tr>
            )}
            {invoices.map((inv) => {
              const total: number = Object.values(inv.lineCounts).reduce((a, b) => a + b, 0);
              const done: number =
                inv.lineCounts[PurchaseLineStatus.Posted] + inv.lineCounts[PurchaseLineStatus.Ignored];
              return (
                <tr
                  key={inv.id}
                  onClick={() => router.push(`/admin/bookkeeping/purchases/${inv.id}`)}
                  className="cursor-pointer hover:bg-gray-50"
                >
                  <td className="px-4 py-3 font-medium text-gray-900">
                    {purchaseDocumentSpaced(inv.seria, inv.number)}
                  </td>
                  <td className="px-4 py-3 text-gray-700">{inv.supplierName ?? inv.supplierIdno ?? "—"}</td>
                  <td className="px-4 py-3 text-gray-700">
                    {formatDate(inv.deliveryDate ?? inv.issueDate, locale)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-gray-900">
                    {inv.totalAmount != null ? `${formatMdl(inv.totalAmount, locale)} MDL` : "—"}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-gray-700">
                    {inv.source === "paper" ? <span className="text-gray-400">—</span> : p.linesProgress(done, total)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {inv.source === "paper" ? (
                        <PaperChips pending={inv.paperPending} />
                      ) : (
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1",
                            STATUS_TONE[inv.status],
                          )}
                        >
                          {p.invoiceStatus[inv.status]}
                        </span>
                      )}
                      {inv.paymentStatus ? <PaymentStatusPill status={inv.paymentStatus} labels={payLabels} /> : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </main>
  );
}
