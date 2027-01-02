-- «Товар со склада» (productType = stock_item): name, SKU, quantity, comment and frozen unit cost of the goods.
ALTER TABLE "order_lines" ADD COLUMN IF NOT EXISTS "stock_item_data" JSONB;
