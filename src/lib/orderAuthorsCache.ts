import { prisma } from "./prisma";

/**
 * Staff lists of the admin orders filters (`GET /api/admin/order-authors`):
 * - `creators`: staff who created at least one live order — «Кто создал → Сотрудники»;
 * - `senders`: staff who sent at least one live order to the workshop — «Передал в цех».
 *
 * Cached per process (same pattern as `staffUsersCache.ts`): a handful of
 * users, changes rarely; the dropdown asks for it only when it opens.
 * `creators` is one probe per staff user on `orders(deleted_at, created_by, …)`;
 * `senders` is one pass over `orders` (`sent_to_workshop_by` has no index —
 * a few ms on ~9k orders, then cached).
 */
const ORDER_AUTHORS_TTL_MS = 5 * 60_000;

export type OrderAuthorsKind = "creators" | "senders";

export interface OrderAuthor {
  id: string;
  name: string;
}

interface CacheEntry {
  expiresAt: number;
  value: OrderAuthor[] | null;
  loading?: Promise<OrderAuthor[]>;
}

const caches = new Map<OrderAuthorsKind, CacheEntry>();

async function loadOrderAuthors(kind: OrderAuthorsKind): Promise<OrderAuthor[]> {
  const rows =
    kind === "senders"
      ? await prisma.$queryRaw<Array<{ id: string; name: string }>>`
          SELECT u.id, COALESCE(NULLIF(BTRIM(u.display_name), ''), u.name) AS name
          FROM users u
          JOIN (
            SELECT DISTINCT o.sent_to_workshop_by AS id
            FROM orders o
            WHERE o.deleted_at IS NULL AND o.sent_to_workshop_by IS NOT NULL
          ) s ON s.id = u.id
          WHERE u.role <> 'customer'
        `
      : await prisma.$queryRaw<Array<{ id: string; name: string }>>`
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

export async function getOrderAuthors(kind: OrderAuthorsKind = "creators"): Promise<OrderAuthor[]> {
  const now = Date.now();
  const cache = caches.get(kind);
  if (cache?.value && cache.expiresAt > now) return cache.value;
  if (cache?.loading) return cache.loading;

  const loading = loadOrderAuthors(kind)
    .then((value) => {
      caches.set(kind, { expiresAt: Date.now() + ORDER_AUTHORS_TTL_MS, value });
      return value;
    })
    .catch((err) => {
      caches.delete(kind);
      throw err;
    });
  caches.set(kind, { expiresAt: now, value: cache?.value ?? null, loading });
  return loading;
}

export function invalidateOrderAuthorsCache(): void {
  caches.clear();
}
