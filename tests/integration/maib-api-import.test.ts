/**
 * «Выписка из банка (API maib)»: import from a mocked MAIB API into the real
 * test database.
 *  - dry run writes nothing and counts rows already in the system;
 *  - a real run inserts only new rows (a row already imported from CSV with
 *    the same dedupe key is not duplicated), a second run inserts 0 and leaves
 *    no empty statement;
 *  - every real run (ok / failed) becomes the «Последняя загрузка»;
 *  - history mode («Старый период»): rows compared by day + direction + amount;
 *  - the admin route: accountant / studio admin cannot run it.
 * No network: fetch is injected. Dates are in 2031 so real rows never collide.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";
import { buildBankTxDedupeKey } from "@/lib/bankStatement/dedupeKey";
import { getMaibApiConfig } from "@/lib/maibApi/config";
import { resetMaibTokenCache } from "@/lib/maibApi/client";
import { MaibApiError } from "@/lib/maibApi/errors";
import { getLastMaibImportRun, importFromMaibApi, MAIB_IMPORT_AUDIT_ACTION } from "@/lib/maibApi/importStatements";
import { baseUrl, login, TEST_ADMIN, TEST_SUPERADMIN } from "./helpers";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);
const TEST_ACCOUNTANT = { name: "e2e-accountant@anvi.test", password: "testpass123" };

const RUN = randomUUID().slice(0, 8);
const BUYER = `77${Date.now().toString().slice(-11)}`;
const CONFIG = getMaibApiConfig({ MAIB_API_CLIENT_ID: "it-client", MAIB_API_CLIENT_SECRET: "it-secret" })!;
const FROM = "2031-03-01";
const TO = "2031-03-05";

const ACCOUNTS_XML = `<root xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Operational>
    <Account value="22516850000"><Name/><IbanCode>MD11AG000000022516850000</IbanCode><Currency>MDL</Currency><Status>ACTIVE</Status></Account>
    <Account value="22516850009"><Currency>EUR</Currency><Status>ACTIVE</Status></Account>
  </Operational>
  <Card><Account value="22586568000"><Currency>MDL</Currency><Status>ACTIVE</Status><Pan>0000</Pan></Account></Card>
</root>`;

const doc = (n: number) => `IT${RUN}-${n}`;

const STATEMENT_XML = `<root>
  <Operational>
    <Account value="22516850000">
      <Currency>MDL</Currency>
      <Balance><Initial><Date>20310301</Date><Value>1000.00</Value></Initial></Balance>
      <Date value="20310302">
        <Transaction><DocumentNumber>${doc(1)}</DocumentNumber><ContraParty value="IT BUYER SRL"><FiscalCode>${BUYER}</FiscalCode></ContraParty><PaymentDestination>plata factura IT</PaymentDestination><CreditOrDebit>C</CreditOrDebit><TransactionId>T1</TransactionId><TransactionAmount>584.00</TransactionAmount></Transaction>
        <Transaction><DocumentNumber>${doc(2)}</DocumentNumber><ContraParty value="IT BUYER SRL"><FiscalCode>${BUYER}</FiscalCode></ContraParty><PaymentDestination>plata 2</PaymentDestination><CreditOrDebit>C</CreditOrDebit><TransactionId>T2</TransactionId><TransactionAmount>100,50</TransactionAmount></Transaction>
      </Date>
      <Date value="20310303">
        <Transaction><DocumentNumber>${doc(3)}</DocumentNumber><ContraParty value="BC MAIB"><FiscalCode>1002600003778</FiscalCode></ContraParty><PaymentDestination>comision</PaymentDestination><CreditOrDebit>D</CreditOrDebit><TransactionId>T3</TransactionId><TransactionAmount>12.40</TransactionAmount></Transaction>
      </Date>
    </Account>
  </Operational>
  <Card>
    <Account value="22586568000"><Currency>MDL</Currency><Message>No data</Message></Account>
  </Card>
</root>`;

function bankFetch(opts: { statementStatus?: number } = {}) {
  const calls: string[] = [];
  const fetchImpl = (async (url: string | URL | Request) => {
    const u = String(url);
    calls.push(u);
    if (u.endsWith("/connect/token")) {
      return new Response(JSON.stringify({ access_token: "it-token", token_type: "Bearer", expires_in: 7199 }), { status: 200 });
    }
    if (u.endsWith("/api/customer-accounts-queries")) return new Response(ACCOUNTS_XML, { status: 200 });
    if (u.endsWith("/api/account-statement-queries")) {
      return opts.statementStatus
        ? new Response("", { status: opts.statementStatus })
        : new Response(STATEMENT_XML, { status: 200 });
    }
    throw new Error(`unexpected call ${u}`);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

describe.skipIf(!shouldRun)("integration: MAIB API statement import", () => {
  const startedAt = new Date();
  let iban: string;
  const csvStatementIds: string[] = [];

  const keyFor = (n: number, amount: string, direction: "CREDIT" | "DEBIT", date: string, idno: string) =>
    buildBankTxDedupeKey({
      accountIban: iban,
      bookingDate: new Date(`${date}T00:00:00Z`),
      direction,
      amount,
      documentNumber: doc(n),
      counterpartyIban: "MD00CSV",
      counterpartyIdno: idno,
      purpose: "csv purpose text",
    });

  const ourRows = () =>
    prisma.bankTransaction.findMany({
      where: { documentNumber: { startsWith: `IT${RUN}-` } },
      include: { statement: true },
      orderBy: { documentNumber: "asc" },
    });

  beforeAll(async () => {
    iban = (await getOrCreateCompanyProfile()).iban;
    // Row 1 was already imported from a CSV upload (same key fields).
    const s = await prisma.bankStatement.create({
      data: { fileName: `it-maib-csv-${RUN}.csv`, format: "maib_csv", accountIban: iban, rowCount: 1 },
    });
    csvStatementIds.push(s.id);
    await prisma.bankTransaction.create({
      data: {
        statementId: s.id,
        bookingDate: new Date("2031-03-02T00:00:00Z"),
        direction: "CREDIT",
        amount: "584.00",
        counterpartyIdno: BUYER,
        counterpartyIban: "MD00CSV",
        documentNumber: doc(1),
        purpose: "csv purpose text",
        dedupeKey: keyFor(1, "584.00", "CREDIT", "2031-03-02", BUYER),
      },
    });
  });

  afterAll(async () => {
    const rows = await ourRows();
    const statementIds = [...new Set([...csvStatementIds, ...rows.map((r) => r.statementId)])];
    await prisma.bankTransaction.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    await prisma.bankStatement.deleteMany({ where: { id: { in: statementIds } } });
    await prisma.reconciliationAuditLog.deleteMany({
      where: { action: MAIB_IMPORT_AUDIT_ACTION, at: { gte: startedAt } },
    });
  });

  it("dry run: counts known rows, samples the new ones, writes nothing", async () => {
    resetMaibTokenCache();
    const statementsBefore = await prisma.bankStatement.count();
    const { fetchImpl, calls } = bankFetch();
    const res = await importFromMaibApi({ from: FROM, to: TO, dryRun: true, triggeredBy: null, config: CONFIG, fetchImpl, runMatch: false });

    expect(calls.some((c) => /transfer|payment/i.test(c))).toBe(false);
    expect(res.accounts.map((a) => [a.group, a.accountNumber])).toEqual([
      ["Operational", "22516850000"],
      ["Card", "22586568000"],
    ]);
    const op = res.accounts[0]!;
    expect(op).toMatchObject({ fetched: 3, alreadyInSystem: 1, newCount: 2, inserted: 0 });
    expect(op.sample.map((s) => [s.documentNumber, s.direction, s.amount, s.date])).toEqual([
      [doc(2), "CREDIT", "100.50", "2031-03-02"],
      [doc(3), "DEBIT", "12.40", "2031-03-03"],
    ]);
    expect(res.accounts[1]).toMatchObject({ fetched: 0, newCount: 0 });
    expect(res.systemRowsInPeriod).toBeGreaterThanOrEqual(1);
    expect(await prisma.bankStatement.count()).toBe(statementsBefore);
    expect((await ourRows()).map((r) => r.documentNumber)).toEqual([doc(1)]);
    expect(
      await prisma.reconciliationAuditLog.count({ where: { action: MAIB_IMPORT_AUDIT_ACTION, at: { gte: startedAt } } }),
    ).toBe(0);
  });

  it("real run inserts only new rows; the CSV row is not duplicated", async () => {
    const { fetchImpl } = bankFetch();
    const res = await importFromMaibApi({ from: FROM, to: TO, dryRun: false, triggeredBy: null, config: CONFIG, fetchImpl, runMatch: false });
    expect(res.insertedTotal).toBe(2);
    const op = res.accounts[0]!;
    expect(op.inserted).toBe(2);
    expect(op.statementId).toBeTruthy();
    expect(res.accounts[1]!.statementId).toBeNull(); // empty card account → no statement

    const rows = await ourRows();
    expect(rows.map((r) => r.documentNumber)).toEqual([doc(1), doc(2), doc(3)]);
    const apiRows = rows.filter((r) => r.statementId === op.statementId);
    expect(apiRows).toHaveLength(2);
    expect(apiRows[0]!.statement).toMatchObject({
      format: "maib_api",
      fileName: "maib API · 22516850000 · 01.03–05.03.2031",
      accountIban: iban,
      rowCount: 3,
    });
    expect(apiRows.find((r) => r.documentNumber === doc(2))).toMatchObject({ bankRef: "T2", direction: "CREDIT" });
    expect(String(apiRows.find((r) => r.documentNumber === doc(2))!.amount)).toBe("100.5");

    const last = await getLastMaibImportRun();
    expect(last).toMatchObject({ ok: true, inserted: 2, auto: true, from: FROM, to: TO });
  });

  it("second run inserts 0 and leaves no empty statement", async () => {
    const statementsBefore = await prisma.bankStatement.count();
    const { fetchImpl } = bankFetch();
    const res = await importFromMaibApi({ from: FROM, to: TO, dryRun: false, triggeredBy: null, config: CONFIG, fetchImpl, runMatch: false });
    expect(res.insertedTotal).toBe(0);
    expect(res.accounts[0]).toMatchObject({ fetched: 3, alreadyInSystem: 3, newCount: 0, statementId: null });
    expect(await prisma.bankStatement.count()).toBe(statementsBefore);
    expect(await getLastMaibImportRun()).toMatchObject({ ok: true, inserted: 0 });
  });

  it("a card account listed once per card (two PANs) is counted and saved once", async () => {
    const accountsXml = `<root>
  <Card>
    <Account value="22586568000"><Currency>MDL</Currency><Status>ACTIVE</Status><Pan>5688</Pan></Account>
    <Account value="22586568000"><Currency>MDL</Currency><Status>ACTIVE</Status><Pan>6382</Pan></Account>
  </Card>
</root>`;
    const statementXml = `<root>
  <Card>
    <Account value="22586568000" PAN="5688"><Currency>MDL</Currency>
      <Date value="20310402"><Transaction><DocumentNumber>${doc(9)}</DocumentNumber><ContraParty value="BC MAIB"><FiscalCode>1002600003778</FiscalCode></ContraParty><PaymentDestination>card fee</PaymentDestination><CreditOrDebit>D</CreditOrDebit><TransactionId>T9</TransactionId><TransactionAmount>3.80</TransactionAmount></Transaction></Date>
    </Account>
    <Account value="22586568000" PAN="6382"><Currency>MDL</Currency>
      <Date value="20310402"><Transaction><DocumentNumber>${doc(9)}</DocumentNumber><ContraParty value="BC MAIB"><FiscalCode>1002600003778</FiscalCode></ContraParty><PaymentDestination>card fee</PaymentDestination><CreditOrDebit>D</CreditOrDebit><TransactionId>T9</TransactionId><TransactionAmount>3.80</TransactionAmount></Transaction></Date>
    </Account>
  </Card>
</root>`;
    const fetchImpl = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith("/connect/token")) {
        return new Response(JSON.stringify({ access_token: "it-token", expires_in: 7199 }), { status: 200 });
      }
      if (u.endsWith("/api/customer-accounts-queries")) return new Response(accountsXml, { status: 200 });
      if (u.endsWith("/api/account-statement-queries")) return new Response(statementXml, { status: 200 });
      throw new Error(`unexpected call ${u}`);
    }) as typeof fetch;
    const period = { from: "2031-04-01", to: "2031-04-05" };

    const dry = await importFromMaibApi({ ...period, dryRun: true, triggeredBy: null, config: CONFIG, fetchImpl, runMatch: false });
    expect(dry.newTotal).toBe(1);

    const real = await importFromMaibApi({ ...period, dryRun: false, triggeredBy: null, config: CONFIG, fetchImpl, runMatch: false });
    expect(real.insertedTotal).toBe(1);
    expect(real.accounts.filter((a) => a.statementId).length).toBe(1);
    expect((await ourRows()).filter((r) => r.documentNumber === doc(9))).toHaveLength(1);
  });

  it("history mode («Старый период»): only rows missing by day + direction + amount are saved", async () => {
    // Months loaded from the MAIB TXT: 7 same-day fees collapsed into one row, a payment
    // stored under another document number and without IDNO.
    const txt = await prisma.bankStatement.create({
      data: { fileName: `it-maib-txt-${RUN}.txt`, format: "maib_extras_txt", accountIban: iban, rowCount: 2 },
    });
    csvStatementIds.push(txt.id);
    const txtRow = (n: number, date: string, direction: "CREDIT" | "DEBIT", amount: string) =>
      prisma.bankTransaction.create({
        data: {
          statementId: txt.id,
          bookingDate: new Date(`${date}T00:00:00Z`),
          direction,
          amount,
          documentNumber: doc(n),
          purpose: "txt row",
          dedupeKey: buildBankTxDedupeKey({
            accountIban: iban,
            bookingDate: new Date(`${date}T00:00:00Z`),
            direction,
            amount,
            documentNumber: doc(n),
            counterpartyIban: null,
            counterpartyIdno: null,
            purpose: "txt row",
          }),
        },
      });
    await txtRow(30, "2031-05-02", "DEBIT", "3.50");
    await txtRow(21, "2031-05-03", "CREDIT", "9165.00");

    const fee = (n: number) =>
      `<Transaction><DocumentNumber>${doc(n)}</DocumentNumber><ContraParty value="BC MAIB"><FiscalCode>1002600003778</FiscalCode></ContraParty><PaymentDestination>comision ${n}</PaymentDestination><CreditOrDebit>D</CreditOrDebit><TransactionId>TF${n}</TransactionId><TransactionAmount>3.50</TransactionAmount></Transaction>`;
    const statementXml = `<root>
  <Operational>
    <Account value="22516850000"><Currency>MDL</Currency>
      <Date value="20310502">${[31, 32, 33, 34, 35, 36, 37].map(fee).join("")}</Date>
      <Date value="20310503"><Transaction><DocumentNumber>${doc(22)}</DocumentNumber><ContraParty value="CRIO-SG SRL"><FiscalCode>${BUYER}</FiscalCode></ContraParty><PaymentDestination>plata</PaymentDestination><CreditOrDebit>C</CreditOrDebit><TransactionId>TP</TransactionId><TransactionAmount>9165.00</TransactionAmount></Transaction></Date>
      <Date value="20310504"><Transaction><DocumentNumber>${doc(40)}</DocumentNumber><ContraParty value="IT BUYER SRL"><FiscalCode>${BUYER}</FiscalCode></ContraParty><PaymentDestination>plata noua</PaymentDestination><CreditOrDebit>C</CreditOrDebit><TransactionId>TN</TransactionId><TransactionAmount>777.00</TransactionAmount></Transaction></Date>
    </Account>
  </Operational>
  <Card><Account value="22586568000"><Currency>MDL</Currency><Message>No data</Message></Account></Card>
</root>`;
    const fetchImpl = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith("/connect/token")) {
        return new Response(JSON.stringify({ access_token: "it-token", expires_in: 7199 }), { status: 200 });
      }
      if (u.endsWith("/api/customer-accounts-queries")) return new Response(ACCOUNTS_XML, { status: 200 });
      if (u.endsWith("/api/account-statement-queries")) return new Response(statementXml, { status: 200 });
      throw new Error(`unexpected call ${u}`);
    }) as typeof fetch;
    const period = { from: "2031-05-01", to: "2031-05-05", triggeredBy: null, config: CONFIG, fetchImpl, runMatch: false };

    // The normal check would load everything again (other dedupe keys).
    const normal = await importFromMaibApi({ ...period, dryRun: true });
    expect(normal.accounts[0]).toMatchObject({ fetched: 9, newCount: 9 });

    const dry = await importFromMaibApi({ ...period, dryRun: true, history: true });
    expect(dry.history).toBe(true);
    expect(dry.accounts[0]).toMatchObject({ fetched: 9, alreadyInSystem: 2, newCount: 7, inserted: 0 });
    expect(dry.newTotal).toBe(7);
    const sample = dry.accounts[0]!.sample;
    expect(sample.filter((r) => r.amount === "3.50")).toHaveLength(6);
    expect(sample.find((r) => r.amount === "777.00")?.documentNumber).toBe(doc(40));
    expect(sample.some((r) => r.amount === "9165.00")).toBe(false);

    const real = await importFromMaibApi({ ...period, dryRun: false, history: true });
    expect(real.insertedTotal).toBe(7);
    const saved = await prisma.bankStatement.findUniqueOrThrow({ where: { id: real.accounts[0]!.statementId! } });
    expect(saved).toMatchObject({ format: "maib_api", fileName: "maib API · история · 22516850000 · 01.05–05.05.2031", rowCount: 7 });
    const may = (await ourRows()).filter((r) => r.bookingDate >= new Date("2031-05-01T00:00:00Z") && r.bookingDate < new Date("2031-06-01T00:00:00Z"));
    expect(may.filter((r) => String(r.amount) === "3.5")).toHaveLength(7);
    expect(may.filter((r) => String(r.amount) === "9165")).toHaveLength(1);
    expect(may.filter((r) => String(r.amount) === "777")).toHaveLength(1);
    expect(await getLastMaibImportRun()).toMatchObject({ ok: true, inserted: 7 });
    const audit = await prisma.reconciliationAuditLog.findFirst({
      where: { action: MAIB_IMPORT_AUDIT_ACTION, at: { gte: startedAt } },
      orderBy: { at: "desc" },
    });
    expect(audit?.details).toMatchObject({ history: true, inserted: 7 });

    // Repeat: nothing missing any more, no empty statement left behind.
    const statementsBefore = await prisma.bankStatement.count();
    const again = await importFromMaibApi({ ...period, dryRun: false, history: true });
    expect(again.insertedTotal).toBe(0);
    expect(again.accounts[0]).toMatchObject({ newCount: 0, statementId: null });
    expect(await prisma.bankStatement.count()).toBe(statementsBefore);
  });

  it("a bank refusal is recorded as the last run and rethrown", async () => {
    const { fetchImpl } = bankFetch({ statementStatus: 403 });
    const err = await importFromMaibApi({ from: FROM, to: TO, dryRun: false, triggeredBy: null, config: CONFIG, fetchImpl, runMatch: false }).catch(
      (e) => e,
    );
    expect(err).toBeInstanceOf(MaibApiError);
    expect(err.kind).toBe("forbidden");
    expect(await getLastMaibImportRun()).toMatchObject({
      ok: false,
      errorKind: "forbidden",
      errorText: expect.stringMatching(/^Банк отказал в доступе \(возможно, ограничение по IP\) \(ответ банка: .*HTTP 403/),
    });
  });

  it("admin route: only the super admin may run it", async () => {
    const superCookie = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    const adminCookie = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
    const accountantCookie = (await login(TEST_ACCOUNTANT.name, TEST_ACCOUNTANT.password)).cookie;
    const url = `${baseUrl()}/api/admin/bank-statements/maib-api`;

    for (const cookie of [accountantCookie, adminCookie]) {
      const res = await fetch(url, {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "import" }),
      });
      expect(res.status).toBe(403);
    }
    const status = await fetch(url, { headers: { Cookie: accountantCookie } });
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({ canRun: false });

    // The test server has no MAIB keys: the super admin gets the plain «not connected» answer.
    const res = await fetch(url, {
      method: "POST",
      headers: { Cookie: superCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "import" }),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ errorKind: "not_configured" });
  });
});
