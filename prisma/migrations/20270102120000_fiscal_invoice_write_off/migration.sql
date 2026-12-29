-- «Списать остаток»: a small unpaid remainder of one sales fiscal invoice written off.
-- Additive only: new nullable columns and a reference to the user who did it.
ALTER TABLE "fiscal_invoices" ADD COLUMN "written_off_amount" DECIMAL(14,2),
ADD COLUMN "written_off_at" TIMESTAMP(3),
ADD COLUMN "written_off_reason" TEXT,
ADD COLUMN "written_off_by_id" TEXT;

ALTER TABLE "fiscal_invoices" ADD CONSTRAINT "fiscal_invoices_written_off_by_id_fkey" FOREIGN KEY ("written_off_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
