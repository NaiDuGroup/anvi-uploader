"use client";

import useSWR from "swr";
import { fetcher } from "./fetcher";
import type { OrderAuthor } from "@/lib/orderAuthorsCache";
import type { OrderAuthorLookup } from "@/app/api/admin/order-authors/route";

interface AuthorsResponse {
  authors: OrderAuthor[];
}

const SWR_OPTIONS = {
  dedupingInterval: 5 * 60_000,
  revalidateOnFocus: false,
  revalidateIfStale: false,
} as const;

/**
 * Staff who created orders («Кто создал → Сотрудники»). Pass `enabled = false`
 * until the list is really needed (dropdown opened, or a staff user is the
 * active filter) so the orders page does not pay for it on load or on polls.
 */
export function useOrderAuthors(enabled: boolean) {
  const { data, error, isLoading } = useSWR<AuthorsResponse>(
    enabled ? "/api/admin/order-authors" : null,
    fetcher,
    SWR_OPTIONS,
  );
  return { authors: data?.authors ?? [], error, isLoading };
}

/** Staff who sent orders to the workshop («Передал в цех»); same lazy loading as {@link useOrderAuthors}. */
export function useOrderSenders(enabled: boolean) {
  const { data, error, isLoading } = useSWR<AuthorsResponse>(
    enabled ? "/api/admin/order-authors?kind=senders" : null,
    fetcher,
    SWR_OPTIONS,
  );
  return { senders: data?.authors ?? [], error, isLoading };
}

/** One author by id (a cabinet / dealer user from a link); `null` key = no request. */
export function useOrderAuthorLookup(id: string | null) {
  const { data, error, isLoading } = useSWR<{ user: OrderAuthorLookup | null }>(
    id ? `/api/admin/order-authors?id=${encodeURIComponent(id)}` : null,
    fetcher,
    SWR_OPTIONS,
  );
  return { user: data?.user ?? null, error, isLoading };
}
