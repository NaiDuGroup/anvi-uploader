-- «Бухгалтерия» stage 4: payment orders to suppliers created in maib business by the API
-- (they wait there for the owner's signature). Additive only: three new tables and three
-- nullable columns on supplier_bank_accounts; nothing is rewritten.

ALTER TABLE "supplier_bank_accounts" ADD COLUMN "manual_bic" TEXT;
ALTER TABLE "supplier_bank_accounts" ADD COLUMN "manual_bic_by" TEXT;
ALTER TABLE "supplier_bank_accounts" ADD COLUMN "manual_bic_at" TIMESTAMP(3);

CREATE TABLE "supplier_payment_batches" (
    "id" TEXT NOT NULL,
    "submit_id" TEXT NOT NULL,
    "created_by_id" TEXT,
    "created_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_payment_batches_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "supplier_payment_batches_submit_id_key" ON "supplier_payment_batches"("submit_id");

CREATE TABLE "supplier_payment_orders" (
    "id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "supplier_idno" TEXT NOT NULL,
    "beneficiary_name" TEXT NOT NULL,
    "fiscal_code" TEXT NOT NULL,
    "iban" TEXT NOT NULL,
    "bic" TEXT NOT NULL,
    "bic_source" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "purpose" TEXT NOT NULL,
    "payment_type" TEXT NOT NULL DEFAULT 'NORMAL',
    "payment_date" DATE NOT NULL,
    "document_number" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "instruction_id" TEXT,
    "bank_status" TEXT,
    "last_error" TEXT,
    "sent_at" TIMESTAMP(3),
    "sent_by_id" TEXT,
    "sent_by_name" TEXT,
    "last_state_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "linked_transaction_id" TEXT,
    "linked_at" TIMESTAMP(3),
    "canceled_by_name" TEXT,
    "created_by_id" TEXT,
    "created_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "supplier_payment_orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "supplier_payment_orders_document_number_key" ON "supplier_payment_orders"("document_number");
CREATE UNIQUE INDEX "supplier_payment_orders_instruction_id_key" ON "supplier_payment_orders"("instruction_id");
CREATE INDEX "supplier_payment_orders_status_idx" ON "supplier_payment_orders"("status");
CREATE INDEX "supplier_payment_orders_supplier_idno_idx" ON "supplier_payment_orders"("supplier_idno");
CREATE INDEX "supplier_payment_orders_created_at_idx" ON "supplier_payment_orders"("created_at");

ALTER TABLE "supplier_payment_orders" ADD CONSTRAINT "supplier_payment_orders_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "supplier_payment_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "supplier_payment_order_invoices" (
    "order_id" TEXT NOT NULL,
    "purchase_invoice_id" TEXT NOT NULL,
    "document" TEXT NOT NULL,
    "issue_date" TIMESTAMP(3),
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "supplier_payment_order_invoices_pkey" PRIMARY KEY ("order_id","purchase_invoice_id")
);

CREATE INDEX "supplier_payment_order_invoices_purchase_invoice_id_idx" ON "supplier_payment_order_invoices"("purchase_invoice_id");

ALTER TABLE "supplier_payment_order_invoices" ADD CONSTRAINT "supplier_payment_order_invoices_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "supplier_payment_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
