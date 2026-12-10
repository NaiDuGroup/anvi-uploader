"use client";

import useSWR from "swr";
import { fetcher } from "./fetcher";
import { usePollingAllowed, useRefreshOnResume } from "@/hooks/useIdlePolling";
import type { FooterStatusCounts } from "@/lib/studioInfo/footerStatus";

/** Shift counters for the admin footer; cheap COUNT queries, refreshed every minute. */
export function useAdminFooterStatus(enabled = true) {
  // No polling in a hidden/idle tab so the database can sleep.
  const pollingAllowed = usePollingAllowed();
  const { data, mutate } = useSWR<FooterStatusCounts>(enabled ? "/api/admin/footer-status" : null, fetcher, {
    refreshInterval: pollingAllowed ? 60_000 : 0,
    revalidateOnFocus: true,
    dedupingInterval: 15_000,
  });
  useRefreshOnResume(pollingAllowed, () => void mutate(), enabled);
  return data ?? null;
}
