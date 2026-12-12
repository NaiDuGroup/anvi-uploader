"use client";

import useSWR from "swr";
import { fetcher } from "./fetcher";
import { clientsListQuery, type ClientsListState } from "@/lib/clientsListParams";

export interface ClientRow {
  id: string;
  kind: string;
  phone: string | null;
  personName: string | null;
  companyName: string | null;
  companyIdno: string | null;
  email: string | null;
  isDealer: boolean;
  /** «Доп. контакты»: other contact persons / phones, free text. */
  extraContacts: string | null;
  userAccount: { id: string; name: string } | null;
  /** Non-deleted orders of the client. */
  ordersCount: number;
  /** Non-deleted unpaid orders (including ones without a price). */
  unpaidCount: number;
  /** Debt in MDL — same figure the client sees in the cabinet ("De plată"). */
  unpaidTotalMdl: number;
  /** Sum of prices of the client's orders, MDL (unpaid storefront orders left out). */
  turnoverMdl: number;
  /** Newest order, ISO; null = no orders. */
  lastOrderAt: string | null;
}

/** Tiles above the list: counted over the search / kind / cabinet filters (not the dealer / debtor chips). */
export interface ClientsSummary {
  total: number;
  dealers: number;
  debtors: number;
  /** Sum of all debts, MDL. */
  debtTotalMdl: number;
}

interface ClientsResponse {
  clients: ClientRow[];
  /** Rows matching the filters (all pages). */
  total?: number;
  summary?: ClientsSummary;
}

/** `state === null` → no request yet (the page has not read its address bar). */
export function useClients(state: ClientsListState | null) {
  const { data, error, isLoading, isValidating, mutate } = useSWR<ClientsResponse>(
    state ? `/api/admin/clients?${clientsListQuery(state, { alwaysLimit: true })}` : null,
    fetcher,
    {
      dedupingInterval: 5000,
      revalidateOnFocus: false,
      // Keep the old rows while the next page / sort loads (no flash to skeleton).
      keepPreviousData: true,
    },
  );

  return {
    clients: data?.clients ?? [],
    total: data?.total ?? data?.clients.length ?? 0,
    summary: data?.summary ?? null,
    error,
    isLoading,
    /** A response is on screen (maybe the previous one while the next loads). */
    loaded: data !== undefined,
    isValidating,
    mutate,
  };
}
