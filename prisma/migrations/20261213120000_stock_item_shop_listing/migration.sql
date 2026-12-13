-- «Показывать на сайте» on the stock item card: how the item is sold on anvi.md
-- (visibility, category, slug, texts, colour label). NULL = as the code catalog
-- says, i.e. exactly today's behaviour. Additive.
ALTER TABLE "stock_items" ADD COLUMN IF NOT EXISTS "shop_listing" JSONB;
