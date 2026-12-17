-- Order discussions: read receipts («Прочитали: …», «Прочитано клиентом / студией»).
-- Additive only: one new table + two nullable columns, with backfills.
-- comment_reads and client_message_reads.read_at are untouched (unread badges keep using them).

-- Staff discussion: how far each user has SEEN each thread.
-- thread_key = the line id, or '' for the «Весь заказ» view (it shows every message, so it
-- covers every thread). seen_through = the newest message that was on screen (a watermark);
-- read_at = when it last moved. No FK to the line: a deleted line's row stays.
-- CreateTable
CREATE TABLE "comment_thread_reads" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "thread_key" TEXT NOT NULL DEFAULT '',
    "user_id" TEXT NOT NULL,
    "seen_through" TIMESTAMP(3) NOT NULL,
    "read_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comment_thread_reads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "comment_thread_reads_user_id_idx" ON "comment_thread_reads"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "comment_thread_reads_order_id_user_id_thread_key_key" ON "comment_thread_reads"("order_id", "user_id", "thread_key");

-- AddForeignKey
ALTER TABLE "comment_thread_reads" ADD CONSTRAINT "comment_thread_reads_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_thread_reads" ADD CONSTRAINT "comment_thread_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Client chat: the receipt watermark, moved only by real views (not by «Отметить всё прочитанным»).
-- AlterTable
ALTER TABLE "client_message_reads" ADD COLUMN "seen_through" TIMESTAMP(3),
ADD COLUMN "seen_at" TIMESTAMP(3);

-- Backfill (one-time, may be generous: a bulk mark before the release counts as seen).
-- Whoever had read an order's staff discussion has seen all of it up to then: one «Весь заказ»
-- row (it covers every thread).
INSERT INTO "comment_thread_reads" ("id", "order_id", "thread_key", "user_id", "seen_through", "read_at")
SELECT gen_random_uuid()::text, r."order_id", '', r."user_id", r."read_at", r."read_at"
FROM "comment_reads" r
JOIN "users" u ON u."id" = r."user_id"
ON CONFLICT DO NOTHING;

UPDATE "client_message_reads" SET "seen_through" = "read_at", "seen_at" = "read_at";
