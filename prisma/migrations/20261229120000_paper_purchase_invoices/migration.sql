-- «Бумажная накладная»: a supplier invoice received on paper, entered by hand from photos.
-- Same table as the e-Factura purchase invoices (source = 'paper'), so it counts in the
-- supplier balance, the supplier card, «Кому мы должны» and payment orders like a signed
-- e-Factura. Additive only: nullable columns / columns with defaults; existing rows become
-- source = 'efactura'. Photos live under the never-expiring `paper-invoices/` prefix.

ALTER TABLE "purchase_invoices" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'efactura';
ALTER TABLE "purchase_invoices" ADD COLUMN "paper_photo_keys" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "purchase_invoices" ADD COLUMN "paper_note" TEXT;
ALTER TABLE "purchase_invoices" ADD COLUMN "paper_vat_mode" TEXT;
ALTER TABLE "purchase_invoices" ADD COLUMN "entered_by_id" TEXT;
ALTER TABLE "purchase_invoices" ADD COLUMN "entered_by_name" TEXT;
ALTER TABLE "purchase_invoices" ADD COLUMN "entered_at" TIMESTAMP(3);
ALTER TABLE "purchase_invoices" ADD COLUMN "reviewed_at" TIMESTAMP(3);
ALTER TABLE "purchase_invoices" ADD COLUMN "reviewed_by_id" TEXT;
ALTER TABLE "purchase_invoices" ADD COLUMN "reviewed_by_name" TEXT;

CREATE INDEX "purchase_invoices_source_idx" ON "purchase_invoices"("source");
