-- Order discussions, stage 2: a thread per order line in the staff discussion
-- (comments.order_line_id, null = «Весь заказ») and the «Решено» log of line threads.
-- Additive only: one nullable column, one new table, indexes, foreign keys.

-- AlterTable
ALTER TABLE "comments" ADD COLUMN     "order_line_id" TEXT;

-- CreateTable
CREATE TABLE "comment_thread_events" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "order_line_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "auto" BOOLEAN NOT NULL DEFAULT false,
    "by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comment_thread_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "comment_thread_events_order_id_created_at_idx" ON "comment_thread_events"("order_id", "created_at");

-- CreateIndex
CREATE INDEX "comment_thread_events_order_line_id_created_at_idx" ON "comment_thread_events"("order_line_id", "created_at");

-- CreateIndex
CREATE INDEX "comments_order_id_order_line_id_created_at_idx" ON "comments"("order_id", "order_line_id", "created_at");

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_order_line_id_fkey" FOREIGN KEY ("order_line_id") REFERENCES "order_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_thread_events" ADD CONSTRAINT "comment_thread_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_thread_events" ADD CONSTRAINT "comment_thread_events_order_line_id_fkey" FOREIGN KEY ("order_line_id") REFERENCES "order_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_thread_events" ADD CONSTRAINT "comment_thread_events_by_user_id_fkey" FOREIGN KEY ("by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

