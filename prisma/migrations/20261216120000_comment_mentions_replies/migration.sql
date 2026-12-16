-- Order discussions, stage 1: «@Имя» mentions + «Ответить» in the staff-internal
-- comment thread, and an index for «Входящие → Дилеры ждут ответа».
-- Additive only: two nullable columns, one new table, indexes.

-- AlterTable
ALTER TABLE "comments" ADD COLUMN     "reply_to_id" TEXT,
ADD COLUMN     "reply_to_user_id" TEXT;

-- CreateTable
CREATE TABLE "comment_mentions" (
    "id" TEXT NOT NULL,
    "comment_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seen_at" TIMESTAMP(3),

    CONSTRAINT "comment_mentions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "comment_mentions_user_id_seen_at_idx" ON "comment_mentions"("user_id", "seen_at");

-- CreateIndex
CREATE INDEX "comment_mentions_user_id_created_at_idx" ON "comment_mentions"("user_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "comment_mentions_comment_id_user_id_key" ON "comment_mentions"("comment_id", "user_id");

-- CreateIndex
CREATE INDEX "client_messages_created_at_idx" ON "client_messages"("created_at");

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_reply_to_id_fkey" FOREIGN KEY ("reply_to_id") REFERENCES "comments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_mentions" ADD CONSTRAINT "comment_mentions_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_mentions" ADD CONSTRAINT "comment_mentions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
