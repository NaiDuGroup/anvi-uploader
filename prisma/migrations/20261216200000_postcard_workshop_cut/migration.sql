-- Postcards: the workshop picks guillotine / Purcell per line on the board (owner, 2026-12-16).
-- Additive: one nullable column, null = default (guillotine).
ALTER TABLE "order_lines" ADD COLUMN "workshop_cut" TEXT;

-- Lines ordered with «Резка на Purcell» keep Purcell even after an edit re-saves them without the option.
UPDATE "order_lines"
SET "workshop_cut" = 'purcell'
WHERE "product_type" = 'postcard'
  AND "business_card_line_data" -> 'postcard' ->> 'figuredCut' = 'true'
  AND COALESCE("business_card_line_data" -> 'postcard' ->> 'wholeSheet', 'false') <> 'true';
