-- Order discussions: «Прочитали: …» read receipts per thread of the staff discussion.
-- Additive only: one new table (indexes, foreign keys, one CHECK) + a backfill from
-- comment_reads. comment_reads itself is not touched (unread badges keep using it).
--
-- thread_key = COALESCE(order_line_id, ''): '' is the «Весь заказ» view (it shows
-- every message, so it reads every thread). A plain unique index over a nullable
-- column would let NULL lines repeat, so the key column carries the line id.

-- CreateTable
CREATE TABLE "comment_thread_reads" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "order_line_id" TEXT,
    "thread_key" TEXT NOT NULL DEFAULT '',
    "user_id" TEXT NOT NULL,
    "read_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comment_thread_reads_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "comment_thread_reads_thread_key_check" CHECK ("thread_key" = COALESCE("order_line_id", ''))
);

-- CreateIndex
CREATE INDEX "comment_thread_reads_order_line_id_idx" ON "comment_thread_reads"("order_line_id");

-- CreateIndex
CREATE INDEX "comment_thread_reads_user_id_idx" ON "comment_thread_reads"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "comment_thread_reads_order_id_user_id_thread_key_key" ON "comment_thread_reads"("order_id", "user_id", "thread_key");

-- AddForeignKey
ALTER TABLE "comment_thread_reads" ADD CONSTRAINT "comment_thread_reads_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_thread_reads" ADD CONSTRAINT "comment_thread_reads_order_line_id_fkey" FOREIGN KEY ("order_line_id") REFERENCES "order_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_thread_reads" ADD CONSTRAINT "comment_thread_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: whoever had read an order's discussion (comment_reads) has read every
-- thread of it up to that moment — the «Весь заказ» row plus a row per line thread
-- that has messages, all with the same read_at. Nobody shows as «not read» after
-- the release for messages they had already seen.
INSERT INTO "comment_thread_reads" ("id", "order_id", "order_line_id", "thread_key", "user_id", "read_at")
SELECT gen_random_uuid()::text, r."order_id", NULL, '', r."user_id", r."read_at"
FROM "comment_reads" r
JOIN "users" u ON u."id" = r."user_id"
ON CONFLICT DO NOTHING;

INSERT INTO "comment_thread_reads" ("id", "order_id", "order_line_id", "thread_key", "user_id", "read_at")
SELECT gen_random_uuid()::text, r."order_id", t."order_line_id", t."order_line_id", r."user_id", r."read_at"
FROM "comment_reads" r
JOIN "users" u ON u."id" = r."user_id"
JOIN (
    SELECT DISTINCT c."order_id", c."order_line_id"
    FROM "comments" c
    WHERE c."order_line_id" IS NOT NULL
) t ON t."order_id" = r."order_id"
ON CONFLICT DO NOTHING;
