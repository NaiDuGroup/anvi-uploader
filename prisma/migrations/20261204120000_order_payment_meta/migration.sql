-- Paynet: state of the latest payment attempt of a storefront order (full signed payment link, expiry, Paynet Order). Additive only: one nullable column.
-- AlterTable
ALTER TABLE "orders" ADD COLUMN "payment_meta" JSONB;
