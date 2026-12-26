-- «Бухгалтерия → Из Telegram»: the bookkeeping Telegram bot (stage 1). Additive only: two new
-- tables, nothing existing is touched. An entry changes no balance until the owner presses «Верно».

CREATE TABLE "telegram_book_entries" (
    "id" TEXT NOT NULL,
    "kind" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "step" TEXT NOT NULL DEFAULT 'menu',
    "telegram_user_id" TEXT NOT NULL,
    "sender_name" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "file_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "photo_keys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "data" JSONB NOT NULL DEFAULT '{}',
    "result_ref" TEXT,
    "error" TEXT,
    "reviewed_by_id" TEXT,
    "reviewed_by_name" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "reject_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "submitted_at" TIMESTAMP(3),

    CONSTRAINT "telegram_book_entries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "telegram_book_entries_status_created_at_idx" ON "telegram_book_entries"("status", "created_at");
CREATE INDEX "telegram_book_entries_telegram_user_id_status_idx" ON "telegram_book_entries"("telegram_user_id", "status");

CREATE TABLE "telegram_book_updates" (
    "update_id" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telegram_book_updates_pkey" PRIMARY KEY ("update_id")
);

CREATE INDEX "telegram_book_updates_created_at_idx" ON "telegram_book_updates"("created_at");
