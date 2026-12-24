"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Link2, Loader2, RotateCcw, Undo2, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { formatShortDate } from "@/lib/reconciliation/labels";
import { getBookkeepingLabels } from "@/lib/bookkeeping/labels";
import { firmCardHref, queueForPayerHref } from "@/lib/bookkeeping/nav";
import type { MoneyDecision, MoneyItem } from "@/lib/bookkeeping/debtBook";
import { AdminConfirmDialog } from "../AdminConfirmDialog";
import { useMoney } from "./ui";

const API = "/api/admin/bookkeeping/money-decision";

async function sendDecision(txId: string, decision: MoneyDecision | null): Promise<boolean> {
  try {
    const res = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ txId, decision }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * «Деньги без фактуры»: payer, date, amount, purpose + «Привязать к фактуре»
 * (the queue filtered to that payer), «Аванс — фактура будет», «Вернуть деньги».
 * Decided items show who decided and an undo. The accountant only reads.
 */
export default function MoneyWithoutInvoiceList({
  items,
  readOnly,
  onChanged,
}: {
  items: readonly MoneyItem[];
  readOnly: boolean;
  onChanged: () => void | Promise<unknown>;
}) {
  const locale = useLanguageStore((s) => s.locale);
  const B = getBookkeepingLabels(locale);
  const M = B.money;
  const money = useMoney(locale);
  const [pending, setPending] = useState<{ item: MoneyItem; decision: MoneyDecision } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function apply(item: MoneyItem, decision: MoneyDecision | null) {
    setBusy(item.txId);
    const ok = await sendDecision(item.txId, decision);
    setBusy(null);
    setPending(null);
    if (!ok) {
      toast.error(M.error);
      return;
    }
    toast.success(M.saved);
    await onChanged();
  }

  return (
    <>
      <ul className="divide-y divide-gray-100">
        {items.map((item) => {
          const decided = item.decision;
          const isBusy = busy === item.txId;
          return (
            <li key={item.txId} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link
                    href={firmCardHref(item.idno, "clients", "ledger")}
                    className="break-words text-sm font-medium text-gray-900 hover:underline"
                  >
                    {item.name}
                  </Link>
                  <div className="text-xs text-gray-500">
                    {[formatShortDate(item.date), item.idno].join(" · ")}
                  </div>
                  {item.purpose ? (
                    <div className="mt-0.5 line-clamp-2 break-words text-xs text-gray-500" title={item.purpose}>
                      {item.purpose}
                    </div>
                  ) : null}
                </div>
                <div className="shrink-0 text-right">
                  <div className="whitespace-nowrap text-sm font-semibold tabular-nums text-sky-700">
                    {money(item.withoutInvoice)}
                  </div>
                  {Math.abs(item.amount - item.withoutInvoice) >= 0.005 ? (
                    <div className="whitespace-nowrap text-xs text-gray-500">
                      {M.colAmount}: {money(item.amount)}
                    </div>
                  ) : null}
                </div>
              </div>
              {decided ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-600">
                  <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 font-medium">
                    {decided.decision === "advance" ? <Clock className="h-3 w-3" /> : <RotateCcw className="h-3 w-3" />}
                    {M.decisions[decided.decision]}
                  </span>
                  <span className="text-gray-400">{M.decidedBy(decided.by, formatShortDate(decided.at))}</span>
                  {!readOnly ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-9 md:h-7"
                      disabled={isBusy}
                      onClick={() => void apply(item, null)}
                    >
                      {isBusy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Undo2 className="mr-1 h-3.5 w-3.5" />}
                      {M.undo}
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Link
                    href={queueForPayerHref(item.idno)}
                    title={M.linkHint}
                    className="inline-flex min-h-10 flex-1 basis-[calc(50%-0.25rem)] items-center justify-center gap-1 rounded-md border border-gray-200 bg-white px-3 text-sm font-medium text-gray-800 hover:bg-gray-50 md:h-8 md:min-h-0 md:flex-none md:basis-auto"
                  >
                    <Link2 className="h-4 w-4" />
                    {M.link}
                  </Link>
                  {!readOnly
                    ? (["advance", "refund"] as const).map((d) => (
                        <Button
                          key={d}
                          size="sm"
                          variant="outline"
                          title={M.decisionHints[d]}
                          disabled={isBusy}
                          className="min-h-10 flex-1 basis-[calc(50%-0.25rem)] md:h-8 md:min-h-0 md:flex-none md:basis-auto"
                          onClick={() => setPending({ item, decision: d })}
                        >
                          {d === "advance" ? <Clock className="mr-1 h-4 w-4" /> : <RotateCcw className="mr-1 h-4 w-4" />}
                          {M.decisions[d]}
                        </Button>
                      ))
                    : null}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <AdminConfirmDialog
        open={pending !== null}
        title={pending ? M.confirmTitle[pending.decision] : ""}
        description={pending ? M.confirmText(pending.item.name, money(pending.item.withoutInvoice)) : ""}
        confirmLabel={pending ? M.decisions[pending.decision] : ""}
        cancelLabel={M.cancel}
        busy={pending ? busy === pending.item.txId : false}
        tone="neutral"
        onConfirm={() => {
          if (pending) void apply(pending.item, pending.decision);
        }}
        onClose={() => setPending(null)}
      />
    </>
  );
}
