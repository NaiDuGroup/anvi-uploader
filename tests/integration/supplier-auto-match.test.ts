/**
 * «Подобрать» runs by itself (A-2 / B-4) against the real test database:
 *  - after a maib API import (mocked bank, injected fetch — never the real one) for the
 *    suppliers of the new outgoing rows: a transfer citing the invoice number with the
 *    exact amount is confirmed (journal «auto_confirm», trigger bank_import); a unique
 *    equal amount and a cited number with another amount stay suggestions;
 *  - idempotent: a repeat import adds nothing; a repeat run keeps confirmed links and
 *    leaves a rejected suggestion rejected;
 *  - after the category is set to «Поставщик» (route) for that supplier only;
 *  - «Кому мы должны»: the invoice with the pending suggestion is «похоже, уже оплачена»;
 *  - an unlinked transfer citing an invoice (no suggestion yet): «Не эта оплата» / «Подтвердить»
 *    through POST /api/admin/bookkeeping/payables/seems-paid (the supplier is matched first).
 * Dates are in 2031 so real rows never collide.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { EFACTURA_STATUS } from "@/lib/efactura/types";
import { getMaibApiConfig } from "@/lib/maibApi/config";
import { resetMaibTokenCache } from "@/lib/maibApi/client";
import { importFromMaibApi, MAIB_IMPORT_AUDIT_ACTION } from "@/lib/maibApi/importStatements";
import { rejectSupplierAllocations, runSupplierAutoMatchFor } from "@/lib/settlements/supplierMatchLoad";
import { loadPayables } from "@/lib/bookkeeping/payablesLoad";
import { baseUrl, login, TEST_SUPERADMIN } from "./helpers";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);
const RUN = randomUUID().slice(0, 8);
const stamp = Date.now().toString().slice(-9);
const SUP = `72${stamp}01`;
const SUP2 = `72${stamp}02`;
const SUP3 = `72${stamp}03`;
const CONFIG = getMaibApiConfig({ MAIB_API_CLIENT_ID: `it-auto-${RUN}`, MAIB_API_CLIENT_SECRET: "it-secret" })!;
const FROM = "2031-05-01";
const TO = "2031-05-10";
const doc = (n: number) => `IA${RUN}-${n}`;
const num = (k: string) => `${stamp}${k}`;

const ACCOUNTS_XML = `<root>
  <Operational>
    <Account value="22516850000"><Name/><IbanCode>MD11AG000000022516850000</IbanCode><Currency>MDL</Currency><Status>ACTIVE</Status></Account>
  </Operational>
</root>`;

const tx = (n: number, amount: string, purpose: string) =>
  `<Transaction><DocumentNumber>${doc(n)}</DocumentNumber><ContraParty value="IT FURNIZOR SRL"><FiscalCode>${SUP}</FiscalCode></ContraParty><PaymentDestination>${purpose}</PaymentDestination><CreditOrDebit>D</CreditOrDebit><TransactionId>T${n}</TransactionId><TransactionAmount>${amount}</TransactionAmount></Transaction>`;

const STATEMENT_XML = `<root>
  <Operational>
    <Account value="22516850000">
      <Currency>MDL</Currency>
      <Balance><Initial><Date>20310501</Date><Value>90000.00</Value></Initial></Balance>
      <Date value="20310505">
        ${tx(1, "1500.00", `Plata conform e-factura Nr.EBA${num("A")} din 02.05.2031`)}
        ${tx(2, "777.00", "Plata pentru marfa")}
        ${tx(3, "5000.00", `Plata conform e-factura Nr.EBA${num("C")} din 03.05.2031`)}
      </Date>
    </Account>
  </Operational>
</root>`;

function bankFetch() {
  return (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith("/connect/token")) return new Response(JSON.stringify({ access_token: "it-token", token_type: "Bearer", expires_in: 7199 }), { status: 200 });
    if (u.endsWith("/api/customer-accounts-queries")) return new Response(ACCOUNTS_XML, { status: 200 });
    if (u.endsWith("/api/account-statement-queries")) return new Response(STATEMENT_XML, { status: 200 });
    throw new Error(`unexpected call ${u}`);
  }) as typeof fetch;
}

describe.skipIf(!shouldRun)("integration: automatic supplier matching", () => {
  const startedAt = new Date();
  const inv: Record<string, string> = {};

  async function invoice(key: string, idno: string, day: string, total: number) {
    const row = await prisma.purchaseInvoice.create({
      data: {
        seria: "EBA",
        number: num(key),
        eFacturaStatus: EFACTURA_STATUS.ACCEPTED_BUYER,
        supplierIdno: idno,
        supplierName: "IT FURNIZOR SRL",
        issueDate: new Date(`${day}T10:00:00.000Z`),
        totalAmount: new Prisma.Decimal(total.toFixed(2)),
        detailsFetchedAt: new Date(),
        status: "posted",
      },
    });
    inv[key] = row.id;
  }
  const links = (invoiceId: string) =>
    prisma.supplierPaymentAllocation.findMany({ where: { purchaseInvoiceId: invoiceId }, orderBy: { createdAt: "asc" } });
  const ourTxs = () => prisma.bankTransaction.findMany({ where: { documentNumber: { startsWith: `IA${RUN}-` } } });

  beforeAll(async () => {
    resetMaibTokenCache();
    await prisma.counterpartyCategory.create({ data: { idno: SUP, category: "supplier", name: "IT FURNIZOR SRL" } });
    await invoice("A", SUP, "2031-05-02", 1500); // cited + exact → confirmed by itself
    await invoice("B", SUP, "2031-05-02", 777); // equal amount only → suggestion
    await invoice("C", SUP, "2031-05-03", 5000.03); // cited, other amount → suggestion
  });

  afterAll(async () => {
    const txs = await ourTxs();
    const statementIds = [...new Set(txs.map((t) => t.statementId))];
    await prisma.supplierPaymentAllocation.deleteMany({ where: { bankTransactionId: { in: txs.map((t) => t.id) } } });
    await prisma.bankTransaction.deleteMany({ where: { id: { in: txs.map((t) => t.id) } } });
    await prisma.bankStatement.deleteMany({ where: { id: { in: statementIds } } });
    const st2 = await prisma.bankStatement.findMany({ where: { fileName: `it-auto-${RUN}.csv` }, select: { id: true } });
    await prisma.bankStatement.deleteMany({ where: { id: { in: st2.map((s) => s.id) } } });
    await prisma.purchaseInvoice.deleteMany({ where: { supplierIdno: { in: [SUP, SUP2, SUP3] } } });
    await prisma.counterpartyCategory.deleteMany({ where: { idno: { in: [SUP, SUP2, SUP3] } } });
    await prisma.reconciliationAuditLog.deleteMany({ where: { counterpartyIdno: { in: [SUP, SUP2, SUP3] }, at: { gte: startedAt } } });
    await prisma.reconciliationAuditLog.deleteMany({ where: { action: MAIB_IMPORT_AUDIT_ACTION, at: { gte: startedAt } } });
    await prisma.$disconnect();
  });

  it("after a maib import: only the cited number with the exact amount is confirmed; the rest are suggestions", async () => {
    const res = await importFromMaibApi({ from: FROM, to: TO, dryRun: false, triggeredBy: null, config: CONFIG, fetchImpl: bankFetch() });
    expect(res.insertedTotal).toBe(3);
    expect(res.supplierMatch).toMatchObject({ processed: 1, confirmed: 1, idnos: [SUP] });

    const [a] = await links(inv.A!);
    expect(a).toMatchObject({ status: "confirmed", createdById: null });
    expect(Number(a!.amount)).toBe(1500);
    const b = await links(inv.B!);
    expect(b.map((l) => l.status)).toEqual(["suggested"]);
    const c = await links(inv.C!);
    expect(c.map((l) => [l.status, Number(l.amount)])).toEqual([["suggested", 5000]]);

    const journal = await prisma.reconciliationAuditLog.findMany({ where: { counterpartyIdno: SUP, at: { gte: startedAt } } });
    const confirm = journal.find((j) => j.action === "auto_confirm");
    expect(confirm).toMatchObject({ entityId: inv.A, userId: null });
    expect(confirm!.details).toMatchObject({ trigger: "bank_import", document: `EBA${num("A")}` });
    const run = journal.find((j) => j.action === "supplier_auto_match");
    expect(run!.details).toMatchObject({ trigger: "bank_import", auto: true, processed: 1, confirmed: 1, suggested: 2 });
  });

  it("«Кому мы должны»: the invoice our transfer cites is «похоже, уже оплачена» with its suggestion", async () => {
    const payables = await loadPayables();
    const all = [...payables.suppliers, ...payables.prepaid].filter((s) => s.idno === SUP).flatMap((s) => s.invoices);
    const c = all.find((i) => i.id === inv.C);
    expect(c?.seemsPaid).toMatchObject({ paymentAmount: 5000, amount: 5000 });
    expect(c!.seemsPaid!.allocationIds).toHaveLength(1);
  });

  it("idempotent: a repeat import adds nothing; a repeat run keeps the confirmed link and a rejection", async () => {
    const again = await importFromMaibApi({ from: FROM, to: TO, dryRun: false, triggeredBy: null, config: CONFIG, fetchImpl: bankFetch() });
    expect(again.insertedTotal).toBe(0);
    expect(again.supplierMatch).toBeNull();

    const [bSug] = await links(inv.B!);
    await rejectSupplierAllocations([bSug!.id], null);
    const snapshot = async () =>
      (await prisma.supplierPaymentAllocation.findMany({ where: { purchaseInvoiceId: { in: [inv.A!, inv.B!, inv.C!] } } }))
        .map((l) => `${l.bankTransactionId}|${l.purchaseInvoiceId}|${l.status}|${Number(l.amount)}`)
        .sort();
    const r1 = await runSupplierAutoMatchFor({ idnos: [SUP] }, "category");
    expect(r1).toMatchObject({ processed: 1, confirmed: 0 });
    const first = await snapshot();
    const r2 = await runSupplierAutoMatchFor({ idnos: [SUP] }, "category");
    expect(r2).toMatchObject({ processed: 1, confirmed: 0 });
    expect(await snapshot()).toEqual(first);
    // Confirmed and rejected links are left alone; the cited 5 000 stays a suggestion.
    expect((await links(inv.A!)).map((l) => l.status)).toEqual(["confirmed"]);
    expect((await links(inv.B!)).map((l) => l.status)).toEqual(["rejected"]);
    const c = await links(inv.C!);
    expect(c.filter((l) => l.status === "confirmed")).toEqual([]);
    expect(c.some((l) => l.status === "suggested" && Number(l.amount) === 5000)).toBe(true);
  });

  it("category set to «Поставщик» (route): that supplier is matched at once", async () => {
    await invoice("D", SUP2, "2031-06-01", 640);
    const st = await prisma.bankStatement.create({ data: { fileName: `it-auto-${RUN}.csv`, rowCount: 1 } });
    await prisma.bankTransaction.create({
      data: {
        statementId: st.id,
        bookingDate: new Date("2031-06-03T00:00:00.000Z"),
        direction: "DEBIT",
        amount: new Prisma.Decimal("640.00"),
        counterpartyIdno: SUP2,
        counterpartyName: "IT CURIER SRL",
        documentNumber: doc(9),
        purpose: `Plata conform factura EBA${num("D")}`,
        txTypeCode: "1",
        dedupeKey: `it-auto-${RUN}-9`,
      },
    });
    const cookie = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    const res = await fetch(`${baseUrl()}/api/admin/settlements/category`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ idno: SUP2, category: "courier", name: "IT CURIER SRL" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { supplierMatch: { processed: number; confirmed: number; idnos: string[] } | null };
    expect(body.supplierMatch).toMatchObject({ processed: 1, confirmed: 1, idnos: [SUP2] });
    expect((await links(inv.D!)).map((l) => l.status)).toEqual(["confirmed"]);
  });

  it("unlinked transfers citing invoices: the route matches the supplier first, then rejects / reports", async () => {
    await invoice("F", SUP3, "2031-07-01", 900); // cited by a 300 transfer → a suggestion
    await invoice("G", SUP3, "2031-07-02", 450); // cited with the exact amount → confirmed by the run
    const st = await prisma.bankStatement.create({ data: { fileName: `it-auto-${RUN}.csv`, rowCount: 2 } });
    const txF = await prisma.bankTransaction.create({
      data: {
        statementId: st.id,
        bookingDate: new Date("2031-07-03T00:00:00.000Z"),
        direction: "DEBIT",
        amount: new Prisma.Decimal("300.00"),
        counterpartyIdno: SUP3,
        counterpartyName: "IT TREI SRL",
        documentNumber: doc(11),
        purpose: `Avans conform factura EBA${num("F")}`,
        txTypeCode: "1",
        dedupeKey: `it-auto-${RUN}-11`,
      },
    });
    const txG = await prisma.bankTransaction.create({
      data: {
        statementId: st.id,
        bookingDate: new Date("2031-07-04T00:00:00.000Z"),
        direction: "DEBIT",
        amount: new Prisma.Decimal("450.00"),
        counterpartyIdno: SUP3,
        counterpartyName: "IT TREI SRL",
        documentNumber: doc(12),
        purpose: `Plata factura EBA${num("G")}`,
        txTypeCode: "1",
        dedupeKey: `it-auto-${RUN}-12`,
      },
    });
    await prisma.counterpartyCategory.create({ data: { idno: SUP3, category: "supplier", name: "IT TREI SRL" } });

    const before = await loadPayables();
    const f = [...before.suppliers, ...before.prepaid].flatMap((x) => x.invoices).find((i) => i.id === inv.F)!;
    expect(f.seemsPaid).toMatchObject({ paymentId: txF.id, allocationIds: [], paymentAmount: 300 });

    const cookie = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    const decide = (invoiceId: string, paymentId: string, action: string) =>
      fetch(`${baseUrl()}/api/admin/bookkeeping/payables/seems-paid`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ invoiceId, paymentId, action }),
      });
    expect((await decide(inv.F!, txF.id, "maybe")).status).toBe(400);

    const rej = await decide(inv.F!, txF.id, "reject");
    expect(rej.status).toBe(200);
    expect(await rej.json()).toMatchObject({ outcome: "rejected" });
    expect((await links(inv.F!)).map((l) => l.status)).toEqual(["rejected"]);
    const run = await prisma.reconciliationAuditLog.findFirst({ where: { counterpartyIdno: SUP3, action: "supplier_auto_match" } });
    expect(run?.details).toMatchObject({ trigger: "payables" });
    const after = await loadPayables();
    expect([...after.suppliers, ...after.prepaid].flatMap((x) => x.invoices).find((i) => i.id === inv.F)?.seemsPaid).toBeUndefined();

    // G was confirmed by that same run (cited + exact): confirm → nothing to do; reject → refused with the reason.
    expect((await links(inv.G!)).map((l) => l.status)).toEqual(["confirmed"]);
    const conf = await decide(inv.G!, txG.id, "confirm");
    expect(await conf.json()).toMatchObject({ outcome: "already_confirmed" });
    const late = await decide(inv.G!, txG.id, "reject");
    expect(late.status).toBe(409);
    expect(((await late.json()) as { message: string }).message).toMatch(/подтверждена автоматически/);
  });
});
