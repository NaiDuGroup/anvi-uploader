-- maib API statement rows were saved without the maib operation type (TD): the API XML
-- has no such field. Every rule that counts «a transfer = TD 1» (supplier balance,
-- supplier matching, «Поставщики → Переводы») dropped them, so supplier debts looked too
-- high (INPRINT 6 822 on 10.12.2026, PRINTERRA 1 158 on 22.12.2026).
-- In the CSV every row with a counterparty other than maib and us has TD 1; give the
-- same code to the API rows that have such a counterparty. Rows booked to maib, to our
-- own IDNO or without an IDNO keep NULL. Only NULL codes of maib_api statements change.

UPDATE "bank_transactions" AS t
SET "tx_type_code" = '1'
FROM "bank_statements" AS s
WHERE s."id" = t."statement_id"
  AND s."format" = 'maib_api'
  AND t."tx_type_code" IS NULL
  AND NULLIF(BTRIM(t."counterparty_idno"), '') IS NOT NULL
  AND BTRIM(t."counterparty_idno") NOT IN ('1002600003778', '1023600000396')
  AND BTRIM(t."counterparty_idno") NOT IN (SELECT BTRIM("fiscal_code") FROM "company_profiles");
