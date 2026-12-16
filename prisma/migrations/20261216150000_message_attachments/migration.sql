-- Order discussions: photos in the staff thread and the client chat.
-- Additive only: one new table. Objects live under discussions/ (no R2 lifecycle rule).

-- CreateTable
CREATE TABLE "message_attachments" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "comment_id" TEXT,
    "client_message_id" TEXT,
    "storage_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "uploaded_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "message_attachments_storage_key_key" ON "message_attachments"("storage_key");

-- CreateIndex
CREATE INDEX "message_attachments_comment_id_idx" ON "message_attachments"("comment_id");

-- CreateIndex
CREATE INDEX "message_attachments_client_message_id_idx" ON "message_attachments"("client_message_id");

-- CreateIndex
CREATE INDEX "message_attachments_order_id_idx" ON "message_attachments"("order_id");

-- AddForeignKey
ALTER TABLE "message_attachments" ADD CONSTRAINT "message_attachments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_attachments" ADD CONSTRAINT "message_attachments_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_attachments" ADD CONSTRAINT "message_attachments_client_message_id_fkey" FOREIGN KEY ("client_message_id") REFERENCES "client_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

