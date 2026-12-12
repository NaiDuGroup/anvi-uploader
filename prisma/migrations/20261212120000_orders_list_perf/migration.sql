-- Admin orders list at scale (see src/lib/orderListPagePlan.ts, src/lib/orderSearchSql.ts).
-- Additive only. Plain CREATE INDEX (migrate deploy runs in a transaction, so no
-- CONCURRENTLY); the tables are small enough today for a short lock.

-- Trigram search on phones. pg_trgm is a trusted extension (PG 13+), so the
-- database owner can create it without superuser.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Page selection: the newest DELIVERED orders per 🔥 group, read in list order
-- (created_at DESC, id DESC) and stopped after offset + limit rows.
CREATE INDEX IF NOT EXISTS "orders_list_status_prio_created_idx"
  ON "orders" ("status", "is_prio", "created_at" DESC, "id" DESC)
  WHERE "deleted_at" IS NULL;

-- Page selection + count: the live (non-DELIVERED) orders, a few hundred rows.
-- The predicate must match the query text `status <> 'DELIVERED'` exactly.
CREATE INDEX IF NOT EXISTS "orders_live_created_idx"
  ON "orders" ("created_at" DESC)
  WHERE "deleted_at" IS NULL AND "status" <> 'DELIVERED';

-- Search box: plain `phone LIKE '%q%'` and the phone's digits LIKE '%digits%'.
CREATE INDEX IF NOT EXISTS "orders_phone_trgm_idx"
  ON "orders" USING gin ("phone" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "orders_phone_digits_trgm_idx"
  ON "orders" USING gin ((regexp_replace("phone", '[^0-9]', '', 'g')) gin_trgm_ops);

-- «Нужен макет»: list filter, studio banner / nav badge.
CREATE INDEX IF NOT EXISTS "order_lines_needs_layout_order_idx"
  ON "order_lines" ("order_id")
  WHERE "production_status" = 'NEEDS_LAYOUT';

-- «Тип продукции»: EXISTS per order, and orders by a rare type.
CREATE INDEX IF NOT EXISTS "order_lines_order_id_product_type_idx"
  ON "order_lines" ("order_id", "product_type");
CREATE INDEX IF NOT EXISTS "order_lines_product_type_order_id_idx"
  ON "order_lines" ("product_type", "order_id");

-- «Доставка: курьер …»: only storefront orders have a delivery method, so a
-- rare courier filter no longer reads every order.
CREATE INDEX IF NOT EXISTS "orders_delivery_method_idx"
  ON "orders" ("delivery_method")
  WHERE "delivery_method" IS NOT NULL;
