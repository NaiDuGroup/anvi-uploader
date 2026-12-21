-- «Наклейки на листе» · «Пакет файлов» of different sizes: each design's own ordered size (mm; a circle: its diameter both ways).
-- Additive: two nullable columns, null = the line's size (`src/lib/stickerSheet/stickerSheet.ts`, `stickerFileSizeColumns`).
ALTER TABLE "files" ADD COLUMN "sticker_width_mm" DOUBLE PRECISION, ADD COLUMN "sticker_height_mm" DOUBLE PRECISION;
