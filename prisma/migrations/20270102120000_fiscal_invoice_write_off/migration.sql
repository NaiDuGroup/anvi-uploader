-- «Закрыть остаток»: the small unpaid remainder of one sales fiscal invoice closed by the studio.
-- kind 'cash_pko' (default): taken in through the cash desk with a cash receipt order (ПКО) — cash received;
-- kind 'write_off': written off without money.
-- Additive only: new columns and a reference to the user who did it.
ALTER TABLE "fiscal_invoices" ADD COLUMN "written_off_amount" DECIMAL(14,2),
ADD COLUMN "written_off_at" TIMESTAMP(3),
ADD COLUMN "written_off_reason" TEXT,
ADD COLUMN "written_off_kind" TEXT NOT NULL DEFAULT 'cash_pko',
ADD COLUMN "written_off_by_id" TEXT;

ALTER TABLE "fiscal_invoices" ADD CONSTRAINT "fiscal_invoices_written_off_by_id_fkey" FOREIGN KEY ("written_off_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
