import { prisma } from "./prisma";

/**
 * Staff who created at least one live order — the «Кто создал → Сотрудники»
 * list of the admin orders filter (`GET /api/admin/order-authors`).
 *
 * Cached per process (same pattern as `staffUsersCache.ts`): a handful of
 * users, changes rarely; the dropdown asks for it only when it opens.
 * The query is one probe per staff user on `orders(deleted_at, created_by, …)`.
 */
const ORDER_AUTHORS_TTL_MS = 5 * 60_000;

export interface OrderAuthor {
  id: string;
  name: string;
}

interface CacheEntry {
  expiresAt: number;
  value: OrderAuthor[] | null;
  loading?: Promise<OrderAuthor[]>;
}

let cache: CacheEntry | null = null;

async function loadOrderAuthors(): Promise<OrderAuthor[]> {
  const rows = await prisma.$queryRaw<Array<{ id: string; name: string }>>`
    SELECT u.id, COALESCE(NULLIF(BTRIM(u.display_name), ''), u.name) AS name
    FROM users u
    WHERE u.role <> 'customer'
      AND EXISTS (
        SELECT 1 FROM orders o
        WHERE o.deleted_at IS NULL AND o.created_by = u.id
      )
  `;
  return rows
    .map((r) => ({ id: r.id, name: r.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getOrderAuthors(): Promise<OrderAuthor[]> {
  const now = Date.now();
  if (cache?.value && cache.expiresAt > now) return cache.value;
  if (cache?.loading) return cache.loading;

  const loading = loadOrderAuthors()
    .then((value) => {
      cache = { expiresAt: Date.now() + ORDER_AUTHORS_TTL_MS, value };
      return value;
    })
    .catch((err) => {
      cache = null;
      throw err;
    });
  cache = { expiresAt: now, value: cache?.value ?? null, loading };
  return loading;
}

export function invalidateOrderAuthorsCache(): void {
  cache = null;
}
