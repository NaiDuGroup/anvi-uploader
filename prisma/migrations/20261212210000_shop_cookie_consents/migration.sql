-- Proof log of cookie consent on the storefront (GA4 / Meta Pixel): one row per
-- consent given, changed or withdrawn. Append-only; no IP, user agent, account
-- or order. Purely additive: one new table.

-- CreateTable
CREATE TABLE "shop_cookie_consents" (
    "id" TEXT NOT NULL,
    "consent_id" TEXT NOT NULL,
    "analytics" BOOLEAN NOT NULL,
    "marketing" BOOLEAN NOT NULL,
    "text_version" TEXT NOT NULL,
    "lang" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_cookie_consents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shop_cookie_consents_consent_id_idx" ON "shop_cookie_consents"("consent_id");
CREATE INDEX "shop_cookie_consents_created_at_idx" ON "shop_cookie_consents"("created_at");
