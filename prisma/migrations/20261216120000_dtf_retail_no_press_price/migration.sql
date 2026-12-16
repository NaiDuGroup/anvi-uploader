-- DTF «Только плёнка» (client brings nothing to press): retail price of a transfer
-- handed over unpressed, per format. Empty until the owner sets it — the line is
-- then priced as pressed, so nothing gets cheaper. Idempotent.
ALTER TABLE "print_price_presets" ADD COLUMN IF NOT EXISTS "retail_no_press_price" DECIMAL(12,2);
