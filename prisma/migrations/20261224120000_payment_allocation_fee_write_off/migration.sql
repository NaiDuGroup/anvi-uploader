-- Fee-tolerant matching of foreign payments: the bank / FX fee withheld from a
-- transfer, written off with the allocation that closes the invoice.
-- Additive: one nullable column, null = no fee.
ALTER TABLE "payment_allocations" ADD COLUMN "fee_write_off" DECIMAL(14,2);
