-- «Другое изделие (цену назначит студия)»: free name / quantity / comment of a `custom_item` order line.
ALTER TABLE "order_lines" ADD COLUMN "custom_item_data" JSONB;
