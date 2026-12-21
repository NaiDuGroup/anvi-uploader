"use client";

import { useCallback, useEffect, useState } from "react";
import { onLineThreadsChanged } from "@/lib/comments/openThreadEvent";
import type { WorkshopOrderOverview } from "@/lib/workshopBoard/orderOverviewTypes";

export type OrderContextState = {
  data: WorkshopOrderOverview | null;
  failed: boolean;
  /** All messages of the order («Весь заказ · N»), live from the comment panel. */
  total: number | null;
  retry: () => void;
};

/**
 * The order beside its discussion (`/api/inbox/order/[id]`): one load per
 * opened order; the line thread chips follow the panel without a refetch.
 */
export function useOrderContext(orderId: string): OrderContextState {
  const [loaded, setLoaded] = useState<{ orderId: string; data: WorkshopOrderOverview | null; failed: boolean } | null>(null);
  const [total, setTotal] = useState<{ orderId: string; n: number } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    fetch(`/api/inbox/order/${orderId}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const data = (await r.json()) as WorkshopOrderOverview;
        if (alive) setLoaded({ orderId, data, failed: false });
      })
      .catch(() => {
        if (alive) setLoaded({ orderId, data: null, failed: true });
      });
    return () => {
      alive = false;
    };
  }, [orderId, attempt]);

  useEffect(
    () =>
      onLineThreadsChanged(({ orderId: changed, lineThreads, total: all }) => {
        if (typeof all === "number") setTotal({ orderId: changed, n: all });
        setLoaded((d) =>
          d?.data && d.data.order.id === changed
            ? { ...d, data: { ...d.data, lines: d.data.lines.map((l) => ({ ...l, lineThread: lineThreads[l.orderLineId] ?? null })) } }
            : d,
        );
      }),
    [],
  );

  const retry = useCallback(() => {
    setLoaded(null);
    setAttempt((n) => n + 1);
  }, []);
  const current = loaded?.orderId === orderId ? loaded : null;
  return {
    data: current?.data ?? null,
    failed: current?.failed ?? false,
    total: total?.orderId === orderId ? total.n : null,
    retry,
  };
}
