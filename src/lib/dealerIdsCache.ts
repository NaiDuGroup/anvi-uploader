import { prisma } from "./prisma";

/**
 * In-process TTL cache of dealer ids for the orders list filters
 * («Кто создал → Дилеры (кабинет)», «Клиент → Все дилеры»).
 *
 * Same pattern as `staffUsersCache.ts`: the lists are tiny and change rarely,
 * so the orders query uses `created_by = ANY($ids)` / `client_id = ANY($ids)`
 * instead of joining users → clients on every 10-second poll.
 */
const DEALER_IDS_TTL_MS = 60_000;

export interface DealerIds {
  /** Cabinet (portal) users whose studio customer is a dealer. */
  userIds: string[];
  /** Studio customers with `is_dealer = true`. */
  clientIds: string[];
}

interface CacheEntry {
  expiresAt: number;
  value: DealerIds | null;
  loading?: Promise<DealerIds>;
}

let cache: CacheEntry | null = null;

async function loadDealerIds(): Promise<DealerIds> {
  const [users, clients] = await Promise.all([
    prisma.user.findMany({
      where: { role: "customer", studioCustomer: { isDealer: true } },
      select: { id: true },
    }),
    prisma.studioCustomer.findMany({
      where: { isDealer: true },
      select: { id: true },
    }),
  ]);
  return {
    userIds: users.map((u) => u.id),
    clientIds: clients.map((c) => c.id),
  };
}

/** Cached dealer user / client ids; concurrent callers share one in-flight load. */
export async function getDealerIds(): Promise<DealerIds> {
  const now = Date.now();
  if (cache?.value && cache.expiresAt > now) return cache.value;
  if (cache?.loading) return cache.loading;

  const loading = loadDealerIds()
    .then((value) => {
      cache = { expiresAt: Date.now() + DEALER_IDS_TTL_MS, value };
      return value;
    })
    .catch((err) => {
      cache = null;
      throw err;
    });
  cache = { expiresAt: now, value: cache?.value ?? null, loading };
  return loading;
}

export function invalidateDealerIdsCache(): void {
  cache = null;
}
