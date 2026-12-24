-- «Бухгалтерия» stage 3: supplier rules («Разбор по поставщикам»), expense categories,
-- «до начала учёта склада», supplier payment term, supplier bank accounts.
-- Additive only: two new tables, nullable columns / columns with defaults; nothing is rewritten.

ALTER TABLE "purchase_invoices" ADD COLUMN "expense_category" TEXT;
ALTER TABLE "purchase_invoices" ADD COLUMN "expense_category_source" TEXT;

ALTER TABLE "purchase_invoice_lines" ADD COLUMN "auto_ignored_by" TEXT;
CREATE INDEX "purchase_invoice_lines_auto_ignored_by_idx" ON "purchase_invoice_lines"("auto_ignored_by");

ALTER TABLE "accounting_settings" ADD COLUMN "supplier_payment_term_days" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "accounting_settings" ADD COLUMN "stock_start_date" DATE;

CREATE TABLE "supplier_rules" (
    "id" TEXT NOT NULL,
    "supplier_idno" TEXT NOT NULL,
    "supplier_name" TEXT,
    "mode" TEXT NOT NULL,
    "expense_category" TEXT,
    "note" TEXT,
    "updated_by_id" TEXT,
    "updated_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "supplier_rules_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "supplier_rules_supplier_idno_key" ON "supplier_rules"("supplier_idno");

CREATE TABLE "supplier_bank_accounts" (
    "supplier_idno" TEXT NOT NULL,
    "iban" TEXT NOT NULL,
    "bank_name" TEXT,
    "bic" TEXT,
    "source_invoice_id" TEXT,
    "source_issue_date" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "supplier_bank_accounts_pkey" PRIMARY KEY ("supplier_idno")
);
