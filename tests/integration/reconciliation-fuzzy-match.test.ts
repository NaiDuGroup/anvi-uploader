/**
 * Incoming-payment matching on a real database:
 *  - foreign payer (WP Logistik-like): nothing auto-applied, the queue shows
 *    fee-tolerant suggestions, confirming writes the bank fee off and closes
 *    the invoices, the act balance is 0;
 *  - SALT EDGE-like re-plan: a payment citing its invoice with the exact
 *    amount takes it back from FIFO allocations of older payments.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { runAutoMatch } from "@/lib/reconciliation/autoMatch";
import { baseUrl, login, TEST_SUPERADMIN } from "./helpers";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);

const RUN = randomUUID().slice(0, 8);
/** Letters-only tag so the normalized names are unique in a shared database. */
const TAG = Array.from({ length: 8 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join("");
const FOREIGN_CODE = `9${Date.now().toString().slice(-4)}`;
const IDNO = `78${Date.now().toString().slice(-11)}`;
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe.skipIf(!shouldRun)("integration: fuzzy matching, bank fee and re-plan", () => {
  let superCookie: string;
  const statementIds: string[] = [];
  const fiscalIds: string[] = [];
  let num = 0;

  async function statement(name: string) {
    const s = await prisma.bankStatement.create({
      data: { fileName: `${name}-${RUN}.csv`, periodFrom: day("2024-01-01"), periodTo: day("2026-12-31"), rowCount: 0 },
    });
    statementIds.push(s.id);
    return s;
  }

  async function credit(statementId: string, data: { date: string; amount: string; idno?: string | null; name: string; purpose: string; status?: string }) {
    return prisma.bankTransaction.create({
      data: {
        statementId,
        bookingDate: day(data.date),
        direction: "CREDIT",
        amount: data.amount,
        counterpartyIdno: data.idno ?? null,
        counterpartyName: data.name,
        purpose: data.purpose,
        matchStatus: data.status ?? "UNMATCHED",
        dedupeKey: `it-fuzzy-${RUN}-${randomUUID()}`,
      },
    });
  }

  async function fiscal(seria: string, total: string, issue: string, buyerIdno: string, buyerName: string, paid = false) {
    num += 1;
    const fi = await prisma.fiscalInvoice.create({
      data: {
        seria,
        number: `${Date.now().toString().slice(-7)}${num}`,
        eFacturaStatus: 3,
        issueDate: day(issue),
        totalAmount: total,
        buyerIdno,
        buyerName,
        paidAt: paid ? day(issue) : null,
      },
    });
    fiscalIds.push(fi.id);
    return fi;
  }

  async function queueRow(statementId: string, txId: string) {
    const res = await fetch(`${baseUrl()}/api/admin/reconciliation/queue?statementId=${statementId}&pageSize=200`, {
      headers: { Cookie: superCookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      rows: Array<{ transaction: { id: string }; suggestions: Array<Record<string, unknown>> }>;
    };
    return body.rows.find((r) => r.transaction.id === txId)!;
  }

  beforeAll(async () => {
    superCookie = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
  });

  afterAll(async () => {
    const txIds = (
      await prisma.bankTransaction.findMany({ where: { statementId: { in: statementIds } }, select: { id: true } })
    ).map((t) => t.id);
    await prisma.reconciliationAuditLog.deleteMany({ where: { entityId: { in: txIds } } });
    await prisma.bankStatement.deleteMany({ where: { id: { in: statementIds } } });
    await prisma.fiscalInvoice.deleteMany({ where: { id: { in: fiscalIds } } });
    await prisma.$disconnect();
  });

  it("foreign payer: suggestions only; confirm writes off the bank fee; act balance 0", async () => {
    const s = await statement("wp");
    const buyer = `${TAG} WP LOGISTIK gMBH`;
    const payer = `DE80501900006000353700 ${TAG} WP Logistik GmbH`;
    const big = await fiscal("ZZW", "19195.00", "2026-12-07", FOREIGN_CODE, buyer);
    const small = await fiscal("ZZW", "12400.00", "2026-12-07", FOREIGN_CODE, buyer);
    const adv = await credit(s.id, { date: "2026-11-26", amount: "9013.50", name: payer, purpose: "Advance payment invoice No.: 0110" });
    const fin = await credit(s.id, { date: "2026-12-09", amount: "10124.05", name: payer, purpose: "Final payment invoice No.: 0110 Restzahlung" });
    const p130 = await credit(s.id, { date: "2026-12-09", amount: "12351.60", name: payer, purpose: "Payment invoice No.: 0130 07.12.2026" });

    const res = await runAutoMatch({ statementId: s.id });
    expect(res.applied).toBe(0);
    expect(await prisma.paymentAllocation.count({ where: { bankTransactionId: { in: [adv.id, fin.id, p130.id] } } })).toBe(0);

    const rowAdv = await queueRow(s.id, adv.id);
    expect(rowAdv.suggestions[0]).toMatchObject({
      fiscalInvoiceId: big.id,
      feeTolerant: true,
      reason: { code: "foreign_name_combo_fee" },
      combo: { shortfall: "57.45" },
    });
    const rowP130 = await queueRow(s.id, p130.id);
    expect(rowP130.suggestions[0]).toMatchObject({
      fiscalInvoiceId: small.id,
      feeTolerant: true,
      reason: { code: "foreign_name_fee" },
    });

    const confirm = async (txId: string, fiscalInvoiceId: string, amount: number) => {
      const r = await fetch(`${baseUrl()}/api/admin/bank-transactions/${txId}/match`, {
        method: "POST",
        headers: { Cookie: superCookie, "Content-Type": "application/json" },
        body: JSON.stringify({ allocations: [{ fiscalInvoiceId, amount, feeTolerant: true }] }),
      });
      expect(r.status).toBe(200);
    };
    await confirm(adv.id, big.id, 9013.5);
    expect((await prisma.fiscalInvoice.findUniqueOrThrow({ where: { id: big.id } })).paidAt).toBeNull();
    await confirm(fin.id, big.id, 10124.05);
    await confirm(p130.id, small.id, 12351.6);

    const fees = await prisma.paymentAllocation.findMany({
      where: { bankTransactionId: { in: [adv.id, fin.id, p130.id] } },
      select: { bankTransactionId: true, feeWriteOff: true },
    });
    const feeOf = (id: string) => fees.find((f) => f.bankTransactionId === id)?.feeWriteOff?.toFixed(2) ?? null;
    expect([feeOf(adv.id), feeOf(fin.id), feeOf(p130.id)]).toEqual([null, "57.45", "48.40"]);
    for (const id of [big.id, small.id]) {
      expect((await prisma.fiscalInvoice.findUniqueOrThrow({ where: { id } })).paidAt).not.toBeNull();
    }

    const act = await fetch(`${baseUrl()}/api/admin/reconciliation/act/${FOREIGN_CODE}`, {
      headers: { Cookie: superCookie },
    });
    expect(act.status).toBe(200);
    const { statement: st } = (await act.json()) as {
      statement: { totalOutstanding: string; entries: Array<{ bankFee?: boolean; credit: string }> };
    };
    expect(st.totalOutstanding).toBe("0.00");
    expect(st.entries.filter((e) => e.bankFee).map((e) => e.credit).sort()).toEqual(["48.40", "57.45"]);
  });

  it("re-plan: the citing exact payment takes its invoice back from FIFO allocations", async () => {
    const s = await statement("replan");
    const name = `${TAG} SALT EDGE S.R.L.`;
    const inv = await fiscal("EZS", "2250.00", "2026-09-07", IDNO, name, true);
    const old = await credit(s.id, { date: "2024-11-22", amount: "1800.00", idno: IDNO, name, purpose: "plata preventiva", status: "MATCHED" });
    const mid = await credit(s.id, { date: "2025-11-14", amount: "2628.00", idno: IDNO, name, purpose: "Invoice Nr.3269", status: "SUGGESTED" });
    const cite = await credit(s.id, {
      date: "2026-09-11",
      amount: "2250.00",
      idno: IDNO,
      name,
      purpose: `Plata conform e-factura Nr.${inv.seria}${inv.number} din 07-09-2026`,
    });
    await prisma.paymentAllocation.createMany({
      data: [
        { bankTransactionId: old.id, fiscalInvoiceId: inv.id, amount: "1800.00", matchedBy: "AUTO", confidence: 50 },
        { bankTransactionId: mid.id, fiscalInvoiceId: inv.id, amount: "450.00", matchedBy: "AUTO", confidence: 60 },
      ],
    });

    const res = await runAutoMatch({ statementId: s.id });
    expect(res.replanned).toBeGreaterThanOrEqual(1);

    const after = await prisma.paymentAllocation.findMany({
      where: { fiscalInvoiceId: inv.id },
      select: { bankTransactionId: true, amount: true, matchedBy: true },
    });
    expect(after.map((a) => [a.bankTransactionId, a.amount.toFixed(2)])).toEqual([[cite.id, "2250.00"]]);
    expect((await prisma.fiscalInvoice.findUniqueOrThrow({ where: { id: inv.id } })).paidAt).not.toBeNull();
    const statuses = await prisma.bankTransaction.findMany({
      where: { id: { in: [old.id, mid.id, cite.id] } },
      select: { id: true, matchStatus: true },
    });
    const st = (id: string) => statuses.find((x) => x.id === id)!.matchStatus;
    expect(st(cite.id)).toBe("MATCHED");
    expect(st(old.id)).toBe("UNMATCHED");
    expect(st(mid.id)).toBe("UNMATCHED");

    const journal = await prisma.reconciliationAuditLog.findMany({
      where: { action: "auto_replan", entityId: { in: [old.id, mid.id, cite.id] } },
    });
    expect(journal).toHaveLength(3);
    expect(journal.every((j) => j.userId === null)).toBe(true);
  });
});
