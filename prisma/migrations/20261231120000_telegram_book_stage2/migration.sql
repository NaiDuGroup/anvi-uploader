-- «Из Telegram», stage 2: «🛒 Купил» notes, the bot's questions about new supplier invoices and
-- «Нужно перечисление». Additive only: new nullable columns, one new table, one unique index on a
-- new column. Nothing existing changes until the owner presses «Верно».

-- Bot question about a purchase invoice: the Telegram message id (to edit it after an answer) and
-- the asked invoice (unique: an invoice is never asked twice; NULL for every other entry).
ALTER TABLE "telegram_book_entries" ADD COLUMN "message_id" INTEGER;
ALTER TABLE "telegram_book_entries" ADD COLUMN "ask_invoice_id" TEXT;
CREATE UNIQUE INDEX "telegram_book_entries_ask_invoice_id_key" ON "telegram_book_entries"("ask_invoice_id");

-- «Нужно перечисление» confirmed by the owner: shown on «К оплате» while the invoice is unpaid.
ALTER TABLE "purchase_invoices" ADD COLUMN "transfer_requested_at" TIMESTAMP(3);
ALTER TABLE "purchase_invoices" ADD COLUMN "transfer_requested_by_name" TEXT;

-- Feature start of the questions: set on the first configured run, so the history is never asked.
ALTER TABLE "accounting_settings" ADD COLUMN "telegram_asks_since" TIMESTAMP(3);

-- «Не спрашивать про поставщиков»: not_purchase («Это не покупка») | always_transfer («Всегда перечислением»).
CREATE TABLE "telegram_book_supplier_mutes" (
    "supplier_idno" TEXT NOT NULL,
    "supplier_name" TEXT,
    "mode" TEXT NOT NULL,
    "created_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telegram_book_supplier_mutes_pkey" PRIMARY KEY ("supplier_idno")
);
