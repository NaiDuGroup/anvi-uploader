-- Business cards / flyers / postcards: «Раскладка: С припусками | Стык в стык» chosen by the workshop on the board.
-- Additive: one nullable column, null = «С припусками» (bleed).
ALTER TABLE "order_lines" ADD COLUMN "workshop_layout" TEXT;
