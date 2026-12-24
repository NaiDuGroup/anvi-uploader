-- «Напоминания о долгах» (bookkeeping stage 2). Additive only: one new table and three
-- columns with defaults on the accounting settings singleton; nothing is rewritten.

CREATE TABLE "counterparty_contacts" (
    "id" TEXT NOT NULL,
    "idno" TEXT NOT NULL,
    "emails" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "phone" TEXT,
    "contact_name" TEXT,
    "language" TEXT,
    "reminders_paused" BOOLEAN NOT NULL DEFAULT false,
    "pause_reason" TEXT,
    "updated_by_id" TEXT,
    "updated_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "counterparty_contacts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "counterparty_contacts_idno_key" ON "counterparty_contacts"("idno");

ALTER TABLE "accounting_settings" ADD COLUMN "reminder_interval_days" INTEGER NOT NULL DEFAULT 7;
ALTER TABLE "accounting_settings" ADD COLUMN "reminder_default_lang" TEXT NOT NULL DEFAULT 'ru';
ALTER TABLE "accounting_settings" ADD COLUMN "reminder_sender_name" TEXT;
