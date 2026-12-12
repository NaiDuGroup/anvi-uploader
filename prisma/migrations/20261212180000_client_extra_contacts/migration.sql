-- «Доп. контакты» on the studio client card: free text, other contact persons
-- and phones. Admin only; not copied to invoices, cabinet or shop. Additive.
ALTER TABLE "clients" ADD COLUMN IF NOT EXISTS "extra_contacts" TEXT;
