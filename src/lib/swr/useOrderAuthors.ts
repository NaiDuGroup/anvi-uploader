"use client";

import useSWR from "swr";
import { fetcher } from "./fetcher";
import type { OrderAuthor } from "@/lib/orderAuthorsCache";

interface AuthorsResponse {
  authors: OrderAuthor[];
}

/**
 * Staff who created orders («Кто создал → Сотрудники»). Pass `enabled = false`
 * until the list is really needed (dropdown opened, or a staff user is the
 * active filter) so the orders page does not pay for it on load or on polls.
 */
export function useOrderAuthors(enabled: boolean) {
  const { data, error, isLoading } = useSWR<AuthorsResponse>(
    enabled ? "/api/admin/order-authors" : null,
    fetcher,
    {
      dedupingInterval: 5 * 60_000,
      revalidateOnFocus: false,
      revalidateIfStale: false,
    },
  );
  return { authors: data?.authors ?? [], error, isLoading };
}
