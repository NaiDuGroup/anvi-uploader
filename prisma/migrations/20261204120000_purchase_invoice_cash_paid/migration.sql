-- «Оплачено наличными»: supplier invoices paid in cash (till / owner's pocket), marked by hand
-- in «Взаиморасчёты». Additive only: nullable columns + one index.
-- AlterTable
ALTER TABLE "purchase_invoices" ADD COLUMN     "cash_paid_at" TIMESTAMP(3),
ADD COLUMN     "cash_source" TEXT,
ADD COLUMN     "cash_note" TEXT,
ADD COLUMN     "cash_marked_by_id" TEXT,
ADD COLUMN     "cash_marked_by_name" TEXT,
ADD COLUMN     "cash_marked_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "purchase_invoices_cash_paid_at_idx" ON "purchase_invoices"("cash_paid_at");
