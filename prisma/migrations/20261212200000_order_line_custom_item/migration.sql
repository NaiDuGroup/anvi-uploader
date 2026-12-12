-- «Другое изделие (цену назначит студия)»: free name / quantity / comment of a `custom_item` order line.
-- IF NOT EXISTS: local databases may have it from the same migration under its earlier (pre-merge) timestamp.
ALTER TABLE "order_lines" ADD COLUMN IF NOT EXISTS "custom_item_data" JSONB;
