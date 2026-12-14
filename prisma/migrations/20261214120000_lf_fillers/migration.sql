-- «Для остатков»: the studio's own artwork for the empty spots of wide-format
-- roll layouts, and the log of confirmed prints. Additive only: new tables.

-- CreateTable
CREATE TABLE "lf_filler_designs" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "material_kind" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "size_bytes" DOUBLE PRECISION,
    "pixel_width" INTEGER,
    "pixel_height" INTEGER,
    "dpi" DOUBLE PRECISION,
    "width_mm" DOUBLE PRECISION,
    "height_mm" DOUBLE PRECISION,
    "page_count" INTEGER,
    "width_cm" DOUBLE PRECISION NOT NULL,
    "height_cm" DOUBLE PRECISION NOT NULL,
    "stock_limit" INTEGER NOT NULL DEFAULT 10,
    "on_shelf" INTEGER NOT NULL DEFAULT 0,
    "printed_total" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "archived_at" TIMESTAMP(3),

    CONSTRAINT "lf_filler_designs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lf_filler_prints" (
    "id" TEXT NOT NULL,
    "material_kind" TEXT NOT NULL,
    "material_label" TEXT NOT NULL,
    "layout_key" TEXT NOT NULL,
    "pieces" INTEGER NOT NULL,
    "area_m2" DOUBLE PRECISION NOT NULL,
    "created_by_id" TEXT,
    "created_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lf_filler_prints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lf_filler_print_items" (
    "id" TEXT NOT NULL,
    "print_id" TEXT NOT NULL,
    "design_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "width_cm" DOUBLE PRECISION NOT NULL,
    "height_cm" DOUBLE PRECISION NOT NULL,
    "pieces" INTEGER NOT NULL,
    "area_m2" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "lf_filler_print_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "lf_filler_designs_storage_key_key" ON "lf_filler_designs"("storage_key");

-- CreateIndex
CREATE INDEX "lf_filler_designs_material_kind_archived_at_idx" ON "lf_filler_designs"("material_kind", "archived_at");

-- CreateIndex
CREATE INDEX "lf_filler_prints_layout_key_created_at_idx" ON "lf_filler_prints"("layout_key", "created_at");

-- CreateIndex
CREATE INDEX "lf_filler_prints_created_at_idx" ON "lf_filler_prints"("created_at");

-- CreateIndex
CREATE INDEX "lf_filler_print_items_design_id_idx" ON "lf_filler_print_items"("design_id");

-- CreateIndex
CREATE UNIQUE INDEX "lf_filler_print_items_print_id_design_id_key" ON "lf_filler_print_items"("print_id", "design_id");

-- AddForeignKey
ALTER TABLE "lf_filler_print_items" ADD CONSTRAINT "lf_filler_print_items_print_id_fkey" FOREIGN KEY ("print_id") REFERENCES "lf_filler_prints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lf_filler_print_items" ADD CONSTRAINT "lf_filler_print_items_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "lf_filler_designs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

