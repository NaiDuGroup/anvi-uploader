-- Business cards / flyers / postcards: «Лист: A4+ | A3+» chosen by the workshop on the board.
-- Additive: one nullable column, null = the default sheet (`src/lib/sheetProduct/workshopSheet.ts`).
ALTER TABLE "order_lines" ADD COLUMN "workshop_sheet" TEXT;
