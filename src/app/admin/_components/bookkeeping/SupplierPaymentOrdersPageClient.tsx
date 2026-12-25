"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import { Ban, ExternalLink, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { fetcher } from "@/lib/swr/fetcher";
import { firmCardHref } from "@/lib/bookkeeping/nav";
import { getSupplierPaymentLabels, paymentStatusTone } from "@/lib/bookkeeping/supplierPaymentLabels";
import type { PaymentOrderDto, PaymentOrdersResponse } from "@/lib/bookkeeping/supplierPaymentsLoad";
import type { RefreshResult } from "@/lib/bookkeeping/supplierPaymentsLoad";
import { isOrderStatus } from "@/lib/bookkeeping/supplierPayments";
import { formatChisinauShort } from "@/lib/jobs/jobStatus";
import { isAccountant, isSuperAdmin } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { AdminConfirmDialog } from "../AdminConfirmDialog";
import { ErrorLine, LoadingBlock, useMoney } from "./ui";
import { docDate } from "./PurchaseReviewPageClient";

const API = "/api/admin/bookkeeping/supplier-payments";

/** «Поставщики → Платёжки»: maib payment orders, newest first, with status checks. */
export default function SupplierPaymentOrdersPageClient({ role }: { role: string }) {
  const locale = useLanguageStore((s) => s.locale);
  const SP = getSupplierPaymentLabels(locale);
  const T = SP.list;
  const money = useMoney(locale);
  const readOnly = isAccountant(role) || !isSuperAdmin(role);
  const [active, setActive] = useState(false);
  const { data, error, mutate } = useSWR<PaymentOrdersResponse>(`${API}${active ? "?active=1" : ""}`, fetcher, {
    revalidateOnFocus: false,
    keepPreviousData: true,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [cancelFor, setCancelFor] = useState<PaymentOrderDto | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);

  async function refresh(ids?: string[]) {
    setBusy(ids ? ids[0]! : "all");
    try {
      const res = await fetch(`${API}/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ids ? { ids } : {}),
      });
      if (!res.ok) throw new Error(String(res.status));
      const r = (await res.json()) as RefreshResult;
      toast.success(T.refreshed(r.checked, r.changed));
      void mutate();
    } catch {
      toast.error(T.error);
    } finally {
      setBusy(null);
    }
  }

  async function cancel() {
    if (!cancelFor) return;
    setBusy(cancelFor.id);
    setCancelError(null);
    try {
      const res = await fetch(`${API}/${encodeURIComponent(cancelFor.id)}/cancel`, { method: "POST" });
      if (!res.ok) throw new Error(String(res.status));
      toast.success(T.canceled);
      setCancelFor(null);
      void mutate();
    } catch {
      setCancelError(T.error);
    } finally {
      setBusy(null);
    }
  }

  if (error && !data) return <ErrorLine text={T.error} />;
  if (!data) return <LoadingBlock />;
  const orders = data.orders;
  const statusText = (s: string) => (isOrderStatus(s) ? SP.status[s] : s);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <h1 className="text-xl font-bold tracking-tight text-gray-900 sm:text-2xl">{T.title}</h1>
          <p className="mt-1 text-sm text-gray-600">{T.intro}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="grid grid-cols-2 rounded-lg bg-gray-100 p-1">
            {([false, true] as const).map((a) => (
              <button
                key={String(a)}
                type="button"
                aria-pressed={active === a}
                onClick={() => setActive(a)}
                className={cn(
                  "min-h-9 rounded-md px-3 py-1 text-xs font-medium md:min-h-0",
                  active === a ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900",
                )}
              >
                {a ? T.filterActive : T.filterAll}
              </button>
            ))}
          </div>
          {!readOnly ? (
            <Button size="sm" variant="outline" className="min-h-10 md:min-h-9" disabled={busy !== null || !data.configured} onClick={() => void refresh()}>
              <RefreshCw className={cn("mr-1 h-4 w-4", busy === "all" && "animate-spin")} aria-hidden />
              {T.refreshAll}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" className="min-h-10 text-sky-700 md:min-h-9" asChild>
            <a href={data.maibUrl} target="_blank" rel="noopener noreferrer">
              {SP.result.openMaib}
              <ExternalLink className="ml-1 h-4 w-4" aria-hidden />
            </a>
          </Button>
        </div>
      </div>

      {orders.length === 0 ? (
        <p className="rounded-xl border border-gray-200 bg-white py-10 text-center text-sm text-gray-500">{T.empty}</p>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm md:block">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-3 py-2">{T.colDate}</th>
                  <th className="px-3 py-2">{T.colSupplier}</th>
                  <th className="px-3 py-2">{T.colInvoices}</th>
                  <th className="px-3 py-2 text-right">{T.colAmount}</th>
                  <th className="px-3 py-2">{T.colStatus}</th>
                  <th className="px-3 py-2">{T.colMaib}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {orders.map((o) => (
                  <tr key={o.id} className="align-top">
                    <td className="whitespace-nowrap px-3 py-2.5 text-gray-700">
                      {formatChisinauShort(o.createdAt)}
                      <span className="block text-xs text-gray-400">{T.doc(o.documentNumber)}</span>
                      {o.createdByName ? <span className="block text-xs text-gray-400">{T.by(o.createdByName)}</span> : null}
                    </td>
                    <td className="min-w-[14rem] max-w-[20rem] px-3 py-2.5">
                      <Link href={firmCardHref(o.idno, "suppliers", "supplier-match")} className="break-words font-medium text-gray-900 hover:underline">
                        {o.name}
                      </Link>
                      <span className="block whitespace-nowrap text-xs tabular-nums text-gray-500">{o.iban}</span>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-gray-600">
                      {o.invoices.slice(0, 4).map((i) => (
                        <span key={i.id} className="block whitespace-nowrap">
                          <span className="font-medium text-gray-800">{i.document}</span> · {docDate(i.issueDate)}
                        </span>
                      ))}
                      {o.invoices.length > 4 ? <span className="block text-gray-400">+{o.invoices.length - 4}</span> : null}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-gray-900">
                      {money(o.amount)}
                      {o.paymentType === "URGENT" ? <span className="block text-[11px] font-medium text-rose-700">{SP.review.urgent}</span> : null}
                    </td>
                    <td className="max-w-[18rem] px-3 py-2.5">
                      <StatusChip status={o.status} text={statusText(o.status)} />
                      {o.linked ? <span className="mt-0.5 block text-xs text-emerald-700">{T.linked}</span> : null}
                      {o.status === "send_unknown" ? <span className="mt-0.5 block text-xs text-orange-800">{T.unknownHint}</span> : null}
                      {o.lastError && o.status !== "send_unknown" && o.status !== "canceled" ? <span className="mt-0.5 block max-w-[16rem] text-xs text-rose-700">{o.lastError}</span> : null}
                      {o.lastStateAt ? <span className="mt-0.5 block text-[11px] text-gray-400">{T.lastCheck(formatChisinauShort(o.lastStateAt))}</span> : null}
                      {!readOnly && (o.canRefresh || o.canCancel) ? (
                        <span className="mt-1.5 block">
                          <RowActions o={o} busy={busy} T={T} onRefresh={() => void refresh([o.id])} onCancel={() => setCancelFor(o)} configured={data.configured} />
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs tabular-nums text-gray-600">{o.instructionId ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone cards */}
          <ul className="space-y-2 md:hidden">
            {orders.map((o) => (
              <li key={o.id} className="rounded-xl border border-gray-200 bg-white p-3 text-sm shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-words font-medium text-gray-900">{o.name}</span>
                  <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums">{money(o.amount)}</span>
                </div>
                <div className="mt-1">
                  <StatusChip status={o.status} text={statusText(o.status)} />
                  {o.linked ? <span className="ml-1.5 text-xs text-emerald-700">{T.linked}</span> : null}
                </div>
                {o.status === "send_unknown" ? <p className="mt-1 text-xs text-orange-800">{T.unknownHint}</p> : null}
                {o.lastError && o.status !== "send_unknown" && o.status !== "canceled" ? <p className="mt-1 text-xs text-rose-700">{o.lastError}</p> : null}
                <p className="mt-1 text-xs text-gray-600">{o.invoices.map((i) => i.document).join(", ")}</p>
                <p className="mt-0.5 text-xs text-gray-400">
                  {formatChisinauShort(o.createdAt)} · {T.doc(o.documentNumber)}
                  {o.instructionId ? ` · maib ${o.instructionId}` : ""}
                </p>
                {!readOnly ? (
                  <div className="mt-2 flex gap-2">
                    <RowActions o={o} busy={busy} T={T} onRefresh={() => void refresh([o.id])} onCancel={() => setCancelFor(o)} configured={data.configured} wide />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}

      <AdminConfirmDialog
        open={cancelFor !== null}
        title={T.cancelTitle}
        description={T.cancelText}
        confirmLabel={T.cancelConfirm}
        cancelLabel={SP.review.cancel}
        confirmVariant="destructive"
        initialFocus="cancel"
        busy={busy !== null && busy === cancelFor?.id}
        error={cancelError}
        onConfirm={() => void cancel()}
        onClose={() => {
          if (busy === null) setCancelFor(null);
        }}
      />
    </div>
  );
}

function StatusChip({ status, text }: { status: string; text: string }) {
  return <span className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-medium ring-1", paymentStatusTone(status))}>{text}</span>;
}

function RowActions({
  o,
  busy,
  T,
  onRefresh,
  onCancel,
  configured,
  wide,
}: {
  o: PaymentOrderDto;
  busy: string | null;
  T: ReturnType<typeof getSupplierPaymentLabels>["list"];
  onRefresh: () => void;
  onCancel: () => void;
  configured: boolean;
  wide?: boolean;
}) {
  return (
    <span className={cn("inline-flex gap-1.5", wide && "w-full")}>
      {o.canRefresh ? (
        <Button size="sm" variant="outline" className={cn("min-h-10 md:h-8 md:min-h-0", wide && "flex-1")} disabled={busy !== null || !configured} onClick={onRefresh}>
          <RefreshCw className={cn("mr-1 h-3.5 w-3.5", busy === o.id && "animate-spin")} aria-hidden />
          {T.refresh}
        </Button>
      ) : null}
      {o.canCancel ? (
        <Button size="sm" variant="outline" className={cn("min-h-10 text-rose-700 md:h-8 md:min-h-0", wide && "flex-1")} disabled={busy !== null} onClick={onCancel}>
          <Ban className="mr-1 h-3.5 w-3.5" aria-hidden />
          {T.cancelLocal}
        </Button>
      ) : null}
    </span>
  );
}
