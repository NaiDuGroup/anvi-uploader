-- «Объединить в один заказ»: an absorbed order points to the order that took its lines.
-- Additive only: new nullable columns, an index and a self reference.
ALTER TABLE "orders" ADD COLUMN "merged_into_id" TEXT,
ADD COLUMN "merged_at" TIMESTAMP(3),
ADD COLUMN "merged_by_id" TEXT;

CREATE INDEX "orders_merged_into_id_idx" ON "orders"("merged_into_id");

ALTER TABLE "orders" ADD CONSTRAINT "orders_merged_into_id_fkey" FOREIGN KEY ("merged_into_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
