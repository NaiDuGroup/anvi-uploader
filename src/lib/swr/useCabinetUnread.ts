"use client";

import useSWR from "swr";
import { fetcher } from "./fetcher";
import { usePollingAllowed, useRefreshOnResume } from "@/hooks/useIdlePolling";
import type { UnreadOrderNotice } from "@/lib/discussions/unreadSnippets";

/** A live order of the customer with a «Нужен макет» line (oldest flag first). */
export interface CabinetLayoutIssueOrder {
  id: string;
  orderNumber: number;
  /** Flagged lines in the order. */
  lineCount: number;
  since: string | null;
}

interface CabinetUnreadResponse {
  totalUnread: number;
  /** Per order the newest unread studio message (snippet, never who). Newest first. */
  unreadOrders?: UnreadOrderNotice[];
  layoutIssueOrders?: CabinetLayoutIssueOrder[];
}

/** SWR key of the cabinet shell poll — `mutate(CABINET_UNREAD_KEY)` refreshes the banner. */
export const CABINET_UNREAD_KEY = "/api/cabinet/unread";

const NO_LAYOUT_ISSUES: CabinetLayoutIssueOrder[] = [];
const NO_UNREAD_ORDERS: UnreadOrderNotice[] = [];

/**
 * Polls the total number of unread studio messages for the logged-in customer.
 * Drives the cabinet-wide unread badge + sound notification in `CabinetShell`,
 * and the «Нужен макет» banner / menu badge.
 */
export function useCabinetUnread() {
  // No polling in a hidden/idle tab so the database can sleep.
  const pollingAllowed = usePollingAllowed();
  const { data, mutate } = useSWR<CabinetUnreadResponse>(
    CABINET_UNREAD_KEY,
    fetcher,
    {
      refreshInterval: pollingAllowed ? 30_000 : 0,
      revalidateOnFocus: true,
      dedupingInterval: 5000,
    },
  );
  useRefreshOnResume(pollingAllowed, () => void mutate());

  return {
    totalUnread: data?.totalUnread ?? 0,
    /** Orders with unread studio messages (toast, order page banner); null before the first answer. */
    unreadOrders: data ? (data.unreadOrders ?? NO_UNREAD_ORDERS) : null,
    /** Orders waiting for the customer's new layout (red banner + «Заказы» badge). */
    layoutIssueOrders: data?.layoutIssueOrders ?? NO_LAYOUT_ISSUES,
    mutate,
  };
}
