-- ORACAL GLOSS joins family billing (like ORACAL MATT): the 1.05 m roll was
-- named «ORACAL GLOSS 1.05» without the «*50m» roll-size token, so its family
-- key was «ORACAL GLOSS 1.05» and it never grouped with «ORACAL GLOSS 1.27*50m».
-- Rename it to the catalog convention. Idempotent (no-op when already renamed).
UPDATE "large_format_materials"
SET "name" = 'ORACAL GLOSS 1.05*50m',
    "updated_at" = CURRENT_TIMESTAMP
WHERE btrim("name") = 'ORACAL GLOSS 1.05';

-- The unified stock item follows the material name (as the admin edit does).
UPDATE "stock_items" i
SET "name_ro" = 'ORACAL GLOSS 1.05*50m',
    "name_ru" = 'ORACAL GLOSS 1.05*50m',
    "name_en" = 'ORACAL GLOSS 1.05*50m',
    "updated_at" = CURRENT_TIMESTAMP
FROM "stock_variants" sv
JOIN "large_format_materials" m ON m."stock_variant_id" = sv."id"
WHERE sv."item_id" = i."id"
  AND m."name" = 'ORACAL GLOSS 1.05*50m'
  AND btrim(i."name_ro") = 'ORACAL GLOSS 1.05';
