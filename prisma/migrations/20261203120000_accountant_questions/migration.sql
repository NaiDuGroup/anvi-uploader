-- «Вопросы бухгалтеру»: questions for the outsourced accountant + their comment thread. Additive only.
-- Role «accountant» needs no schema change (users.role is free text).
-- CreateTable
CREATE TABLE "accountant_questions" (
    "id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_by_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "counterparty_idno" TEXT,
    "counterparty_name" TEXT,
    "amount" DECIMAL(14,2),
    "currency" TEXT NOT NULL DEFAULT 'MDL',
    "title" TEXT NOT NULL,
    "situation" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "options" JSONB NOT NULL DEFAULT '[]',
    "bank_transaction_id" TEXT,
    "fiscal_invoice_id" TEXT,
    "purchase_invoice_id" TEXT,
    "answer_option" TEXT,
    "answered_by_id" TEXT,
    "answered_at" TIMESTAMP(3),
    "resolution_note" TEXT,
    "resolved_by_id" TEXT,
    "resolved_at" TIMESTAMP(3),

    CONSTRAINT "accountant_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accountant_question_messages" (
    "id" TEXT NOT NULL,
    "question_id" TEXT NOT NULL,
    "author_id" TEXT,
    "text" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accountant_question_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "accountant_questions_status_created_at_idx" ON "accountant_questions"("status", "created_at");

-- CreateIndex
CREATE INDEX "accountant_questions_counterparty_idno_idx" ON "accountant_questions"("counterparty_idno");

-- CreateIndex
CREATE INDEX "accountant_question_messages_question_id_created_at_idx" ON "accountant_question_messages"("question_id", "created_at");

-- AddForeignKey
ALTER TABLE "accountant_questions" ADD CONSTRAINT "accountant_questions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accountant_questions" ADD CONSTRAINT "accountant_questions_answered_by_id_fkey" FOREIGN KEY ("answered_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accountant_questions" ADD CONSTRAINT "accountant_questions_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accountant_questions" ADD CONSTRAINT "accountant_questions_bank_transaction_id_fkey" FOREIGN KEY ("bank_transaction_id") REFERENCES "bank_transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accountant_questions" ADD CONSTRAINT "accountant_questions_fiscal_invoice_id_fkey" FOREIGN KEY ("fiscal_invoice_id") REFERENCES "fiscal_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accountant_questions" ADD CONSTRAINT "accountant_questions_purchase_invoice_id_fkey" FOREIGN KEY ("purchase_invoice_id") REFERENCES "purchase_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accountant_question_messages" ADD CONSTRAINT "accountant_question_messages_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "accountant_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accountant_question_messages" ADD CONSTRAINT "accountant_question_messages_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

