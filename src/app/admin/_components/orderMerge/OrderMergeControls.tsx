"use client";

import { createContext, useContext, useEffect } from "react";
import dynamic from "next/dynamic";
import { Merge, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { orderHash } from "@/lib/orderMerge/orderHash";
import { MERGEABLE_ORDER_STATUSES } from "@/lib/orderMerge/orderMergeRules";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { useOrderMergeStore } from "@/stores/useOrderMergeStore";

const OrderMergeDialog = dynamic(() => import("./OrderMergeDialog").then((m) => m.OrderMergeDialog), { ssr: false });

/** `canMergeOrders(role)`: without it the list looks as before. */
export const OrderMergeEnabledContext = createContext(false);

/** Tick of a list row. Only on orders not started yet: the others can never be merged. */
export function OrderMergeCheckbox({
  order,
  className,
}: {
  order: { id: string; orderNumber: number; status: string };
  className?: string;
}) {
  const enabled = useContext(OrderMergeEnabledContext);
  const t = useLanguageStore((s) => s.t);
  const checked = useOrderMergeStore((s) => s.selectedIds.includes(order.id));
  const toggle = useOrderMergeStore((s) => s.toggle);
  if (!enabled) return null;
  if (!checked && !(MERGEABLE_ORDER_STATUSES as readonly string[]).includes(order.status)) return null;
  return (
    <label className={cn("inline-flex shrink-0 cursor-pointer items-center justify-center", className)}>
      <input
        type="checkbox"
        checked={checked}
        onChange={() => toggle(order.id)}
        aria-label={t.orderMerge.select(orderHash(order.orderNumber))}
        data-testid={`order-merge-select-${order.orderNumber}`}
        className="h-4 w-4 cursor-pointer rounded border-gray-300 accent-amber-500"
      />
    </label>
  );
}

/** «Ещё 3 заказа с этого номера»: opens the dialog with them. Nothing is merged by itself. */
export function SamePhoneOrdersHint({
  order,
  className,
}: {
  order: { id: string; samePhoneOrders?: Array<{ id: string }> };
  className?: string;
}) {
  const enabled = useContext(OrderMergeEnabledContext);
  const t = useLanguageStore((s) => s.t);
  const openDialog = useOrderMergeStore((s) => s.openDialog);
  const others = order.samePhoneOrders ?? [];
  if (!enabled || others.length === 0) return null;
  return (
    <button
      type="button"
      onClick={() => openDialog([order.id, ...others.map((o) => o.id)])}
      data-testid="order-merge-same-phone"
      className={cn(
        "inline-flex max-w-full items-start gap-1 rounded-md bg-teal-50 px-2 py-1 text-left text-[11px] font-medium leading-snug text-teal-800 ring-1 ring-teal-200 transition-colors hover:bg-teal-100",
        className,
      )}
    >
      <Merge className="mt-px h-3 w-3 shrink-0" aria-hidden />
      <span className="min-w-0">{t.orderMerge.samePhone(others.length)}</span>
    </button>
  );
}

/** Bar with the ticked orders + the dialog. Rendered once on the orders page. */
export function OrderMergeLayer({ onMerged }: { onMerged: () => void }) {
  const enabled = useContext(OrderMergeEnabledContext);
  const t = useLanguageStore((s) => s.t);
  const selectedIds = useOrderMergeStore((s) => s.selectedIds);
  const dialogIds = useOrderMergeStore((s) => s.dialogIds);
  const clear = useOrderMergeStore((s) => s.clear);
  const openDialog = useOrderMergeStore((s) => s.openDialog);
  const closeDialog = useOrderMergeStore((s) => s.closeDialog);

  // Leaving the orders page forgets the ticks.
  useEffect(
    () => () => {
      clear();
      closeDialog();
    },
    [clear, closeDialog],
  );

  if (!enabled) return null;
  const count = selectedIds.length;
  return (
    <>
      {count > 0 ? (
        <>
          {/* Room under the list, so the bar never covers its last row. */}
          <div className="h-20" aria-hidden />
          <div
            role="region"
            aria-label={t.orderMerge.merge}
            data-testid="order-merge-bar"
            className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-xl flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-gray-200 bg-white p-3 text-gray-900 shadow-[0_12px_32px_rgba(17,24,39,0.18)] sm:bottom-5"
          >
            <span className="text-sm font-semibold tabular-nums">{t.orderMerge.selected(count)}</span>
            {count === 1 ? (
              <span className="min-w-0 flex-1 text-xs leading-snug text-gray-500">{t.orderMerge.selectMore}</span>
            ) : (
              <Button
                type="button"
                size="sm"
                className="gap-2 max-sm:order-last max-sm:min-h-11 max-sm:w-full sm:ml-auto"
                onClick={() => openDialog(selectedIds)}
                data-testid="order-merge-open"
              >
                <Merge className="h-4 w-4 shrink-0" aria-hidden />
                {t.orderMerge.merge}
              </Button>
            )}
            <button
              type="button"
              onClick={clear}
              aria-label={t.orderMerge.clear}
              title={t.orderMerge.clear}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 max-sm:ml-auto"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </>
      ) : null}
      {dialogIds ? (
        <OrderMergeDialog
          key={dialogIds.join()}
          orderIds={dialogIds}
          onClose={closeDialog}
          onMerged={() => {
            closeDialog();
            clear();
            onMerged();
          }}
        />
      ) : null}
    </>
  );
}
