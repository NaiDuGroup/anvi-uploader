-- Photo lab: every order line has a place where it is made (workshop / outside photo lab / studio),
-- and photos go to the lab in shipments (an archive under a private link, sent by e-mail).
-- Additive only: new nullable columns, new tables, new indexes. Old code keeps working:
-- it never reads the columns, and a line it creates has work_place NULL = made in the workshop, as before.

-- AlterTable
ALTER TABLE "order_lines" ADD COLUMN     "lab_error" JSONB,
ADD COLUMN     "lab_finish" TEXT,
ADD COLUMN     "lab_shipment_id" TEXT,
ADD COLUMN     "lab_status" TEXT,
ADD COLUMN     "lab_status_at" TIMESTAMP(3),
ADD COLUMN     "work_place" TEXT,
ADD COLUMN     "work_place_manual" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "photo_lab_shipments" (
    "id" TEXT NOT NULL,
    "request_key" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BUILDING',
    "folder_name" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "sent_at" TIMESTAMP(3),
    "ready_at" TIMESTAMP(3),
    "email_to" TEXT,
    "email_copies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "email_status" TEXT,
    "email_error" TEXT,
    "email_at" TIMESTAMP(3),
    "fail_code" TEXT,
    "archive_key" TEXT,
    "archive_bytes" BIGINT,
    "archive_files" INTEGER,
    "archive_hash" TEXT,
    "link_token" TEXT NOT NULL,
    "link_expires_at" TIMESTAMP(3),

    CONSTRAINT "photo_lab_shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "photo_lab_shipment_items" (
    "id" TEXT NOT NULL,
    "shipment_id" TEXT NOT NULL,
    "order_line_id" TEXT,
    "order_number" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "groups" JSONB NOT NULL DEFAULT '[]',
    "fingerprint" TEXT NOT NULL,
    "received_at" TIMESTAMP(3),
    "received_by_id" TEXT,

    CONSTRAINT "photo_lab_shipment_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "photo_lab_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "email" TEXT,
    "email_copies" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "subject" TEXT,
    "message" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" TEXT,
    "reminded_day" TEXT,

    CONSTRAINT "photo_lab_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "photo_lab_shipments_request_key_key" ON "photo_lab_shipments"("request_key");

-- CreateIndex
CREATE UNIQUE INDEX "photo_lab_shipments_link_token_key" ON "photo_lab_shipments"("link_token");

-- CreateIndex
CREATE INDEX "photo_lab_shipments_created_at_idx" ON "photo_lab_shipments"("created_at" DESC);

-- CreateIndex
CREATE INDEX "photo_lab_shipments_status_idx" ON "photo_lab_shipments"("status");

-- CreateIndex
CREATE INDEX "photo_lab_shipment_items_order_line_id_idx" ON "photo_lab_shipment_items"("order_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "photo_lab_shipment_items_shipment_id_order_line_id_key" ON "photo_lab_shipment_items"("shipment_id", "order_line_id");

-- CreateIndex
CREATE INDEX "order_lines_lab_shipment_id_idx" ON "order_lines"("lab_shipment_id");

-- AddForeignKey
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_lab_shipment_id_fkey" FOREIGN KEY ("lab_shipment_id") REFERENCES "photo_lab_shipments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photo_lab_shipment_items" ADD CONSTRAINT "photo_lab_shipment_items_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "photo_lab_shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "photo_lab_shipment_items" ADD CONSTRAINT "photo_lab_shipment_items_order_line_id_fkey" FOREIGN KEY ("order_line_id") REFERENCES "order_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Orders waiting for the lab (list filter, lab page, the 17:00 reminder).
CREATE INDEX "order_lines_lab_open_idx" ON "order_lines"("order_id") WHERE "work_place" = 'lab' AND "production_status" <> 'DONE';

-- Photo lines of orders still in the studio (NEW / IN_PROGRESS) belong to the lab. No status changes:
-- they are NOT put in the queue (some of them were sent to the lab by hand already), staff hand them
-- over or mark them as sent. Orders in the workshop or later keep NULL and go on as they were.
UPDATE "order_lines" l SET "work_place" = 'lab'
FROM "orders" o
WHERE o."id" = l."order_id"
  AND o."status" IN ('NEW', 'IN_PROGRESS')
  AND o."is_workshop" = false
  AND o."deleted_at" IS NULL
  AND l."work_place" IS NULL
  AND l."product_type" = 'paper_print'
  AND l."shop_line_data"->>'kind' = 'print'
  AND l."shop_line_data"->'quote'->>'mode' = 'photo'
  AND NOT EXISTS (
    SELECT 1 FROM "files" f WHERE f."order_line_id" = l."id" AND COALESCE(f."paper_type", '') NOT LIKE 'other:%'
  );
