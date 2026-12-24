-- «Срок оплаты, дней»: one payment term for «просрочено» across «Бухгалтерия»
-- (debt book, «Сегодня», legacy debtor report). Additive: NOT NULL with a default,
-- existing row gets 14.
ALTER TABLE "accounting_settings" ADD COLUMN "payment_term_days" INTEGER NOT NULL DEFAULT 14;
