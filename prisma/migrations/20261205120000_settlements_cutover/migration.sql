-- «Взаиморасчёты → Дата начала учёта»: settlements count from this date; the opening balance is
-- computed from the carry-over window (start − N months). Additive only: two columns with defaults.
-- AlterTable
ALTER TABLE "accounting_settings" ADD COLUMN     "settlements_start_date" DATE NOT NULL DEFAULT '2026-01-01'::date,
ADD COLUMN     "settlements_carry_months" INTEGER NOT NULL DEFAULT 3;
