-- Finished goods made of two purchased goods (pillow = cover + insert): a stock
-- variant may name one other variant that leaves the stock with it and how many
-- per piece. NULL = nothing else is taken (every variant so far).
-- «Печать на второй стороне»: retail / dealer surcharge per piece; NULL retail =
-- the option is not offered, NULL dealer = the studio prices the dealer's line.
-- Additive, safe to run twice.
ALTER TABLE "stock_variants" ADD COLUMN IF NOT EXISTS "component_variant_id" TEXT;
ALTER TABLE "stock_variants" ADD COLUMN IF NOT EXISTS "component_quantity" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "stock_variants" ADD COLUMN IF NOT EXISTS "second_side_price" DECIMAL(12,2);
ALTER TABLE "stock_variants" ADD COLUMN IF NOT EXISTS "second_side_dealer_price" DECIMAL(12,2);

CREATE INDEX IF NOT EXISTS "stock_variants_component_variant_id_idx" ON "stock_variants"("component_variant_id");

-- RESTRICT: deleting the insert must not silently turn pillows into bare covers.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_variants_component_variant_id_fkey') THEN
    ALTER TABLE "stock_variants"
      ADD CONSTRAINT "stock_variants_component_variant_id_fkey"
      FOREIGN KEY ("component_variant_id") REFERENCES "stock_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
