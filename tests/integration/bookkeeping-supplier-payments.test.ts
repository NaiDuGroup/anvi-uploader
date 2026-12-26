/**
 * Stage 4 «Создать платёжки в maib» against the real test database with a
 * MOCKED maib (fetch injected — no network, never the real bank):
 *  - review rows come from the server (amounts, IBAN, BIC);
 *  - create: one order per supplier, posted one by one, exactly one POST to
 *    /transfers/mdl/ordinary per order; 400 → failed_validation; 504 →
 *    send_unknown and never re-sent (not by a repeat, not by a refresh);
 *  - the same submitId twice creates nothing new; the same invoice cannot go
 *    into two active orders; amounts sent by the browser are ignored;
 *  - state queries: RequiresConfirmation → waiting_signature → Succeeded;
 *    404 on a batch → one by one; 404 alone (after the grace time) → failed;
 *  - the outgoing statement row links the order's invoices (confirmed links);
 *  - routes: accountant / studio admin cannot create; the server (no MAIB keys) answers not_configured;
 *  - a supplier with our advance (balance not in our debt) but an invoice unpaid by links is
 *    listed under «prepaid» and paid by invoice in full, with the «prepaid» warning (MENAJ LUX);
 *  - a supplier in our debt whose older invoice the balance closes with an unlinked payment
 *    lists it as «covered» (toPay 0, totals untouched); selecting it makes one order «по
 *    фактурам» for the full unpaid sum with the «covered» warning (CASA MOROSAN);
 *  - an invoice our transfer already seems to pay («похоже, уже оплачена», VITOIL) blocks the
 *    order unless `payAgain` names it; then the order goes through with a reminder and a
 *    «supplier_pay_again» journal entry.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getMaibApiConfig } from "@/lib/maibApi/config";
import { resetMaibTokenCache } from "@/lib/maibApi/client";
import { EFACTURA_STATUS } from "@/lib/efactura/types";
import { chisinauTodayIso } from "@/lib/maibApi/importStatements";
import {
  buildPaymentReview,
  cancelSupplierPaymentLocally,
  createSupplierPayments,
  refreshSupplierPaymentStates,
  SupplierPaymentError,
} from "@/lib/bookkeeping/supplierPaymentsLoad";
import { loadPayables } from "@/lib/bookkeeping/payablesLoad";
import { baseUrl, login, TEST_ADMIN, TEST_SUPERADMIN } from "./helpers";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);
const TEST_ACCOUNTANT = { name: "e2e-accountant@anvi.test", password: "testpass123" };

const RUN = randomUUID().slice(0, 8);
const stamp = Date.now().toString().slice(-10);
const S1 = `71${stamp}1`;
const S2 = `71${stamp}2`;
const S3 = `71${stamp}3`;
const S4 = `71${stamp}4`;
const S5 = `71${stamp}5`;
const S6 = `71${stamp}6`;
const CONFIG = getMaibApiConfig({ MAIB_API_CLIENT_ID: `it-pay-${RUN}`, MAIB_API_CLIENT_SECRET: "it-secret" })!;
const ORDINARY = "/api/transfers/mdl/ordinary";
const STATE = "/api/transfers/state-queries";

/** A valid Moldovan IBAN for a bank code (check digits computed): never a real supplier's. */
function makeIban(code: string, digits: string): string {
  const bban = `${code}${digits.padStart(18, "0").slice(-18)}`;
  const rearranged = `${bban}MD00`.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const d of rearranged) rem = (rem * 10 + Number(d)) % 97;
  return `MD${String(98 - rem).padStart(2, "0")}${bban}`;
}
const IBAN1 = makeIban("FT", `9${stamp}01`);
const IBAN2 = makeIban("VI", `9${stamp}02`);
const IBAN3 = makeIban("AG", `9${stamp}03`);
const IBAN4 = makeIban("VI", `9${stamp}04`);
const IBAN5 = makeIban("AG", `9${stamp}05`);
const IBAN6 = makeIban("FT", `9${stamp}06`);

type BankState = Record<string, string>;

/** Fake maib: S2's transfer is refused (400), S3's times out (504); state answers from `states`. */
/** Instruction ids unique across fake banks of this run (a repeat would clash with a saved one). */
let instructionSeq = 0;

function fakeBank(states: BankState = {}) {
  const posts: Array<{ path: string; body: string }> = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (!u.startsWith("https://business-api.maib.md") && !u.startsWith("https://business-sso.maib.md")) throw new Error(`unexpected host ${u}`);
    if (u.endsWith("/connect/token")) {
      return new Response(JSON.stringify({ access_token: "it-token", expires_in: 3600 }), { status: 200 });
    }
    const body = String(init?.body ?? "");
    const path = new URL(u).pathname;
    posts.push({ path, body });
    if (path === ORDINARY) {
      if (body.includes(`<BENEFICIARY_FISCAL_CODE>${S2}<`)) {
        return new Response(
          "<root><Error><ErrorCode>400</ErrorCode><ErrorMessage>DESTINATION_BANK_SWIFT_BIC is not valid</ErrorMessage></Error></root>",
          { status: 400 },
        );
      }
      if (body.includes(`<BENEFICIARY_FISCAL_CODE>${S3}<`)) return new Response("Gateway Timeout", { status: 504 });
      instructionSeq += 1;
      return new Response(`<root><INSTRUCTION_ID>2026${stamp}${instructionSeq}</INSTRUCTION_ID></root>`, { status: 200 });
    }
    if (path === STATE) {
      const ids = [...body.matchAll(/<INSTRUCTION_ID>([^<]+)<\/INSTRUCTION_ID>/g)].map((m) => m[1]!);
      if (ids.some((id) => !states[id])) return new Response("<root><Error><ErrorCode>404</ErrorCode><ErrorMessage>Not found</ErrorMessage></Error></root>", { status: 404 });
      return new Response(
        `<root>${ids.map((id) => `<Transfer><INSTRUCTION_ID>${id}</INSTRUCTION_ID><INSTRUCTION_STATUS>${states[id]}</INSTRUCTION_STATUS></Transfer>`).join("")}</root>`,
        { status: 200 },
      );
    }
    throw new Error(`unexpected path ${path}`);
  }) as typeof fetch;
  return { fetchImpl, posts, ordinary: () => posts.filter((p) => p.path === ORDINARY) };
}

describe.skipIf(!shouldRun)("integration: maib payment orders to suppliers (mocked bank)", () => {
  const startedAt = new Date();
  const inv: Record<string, string> = {};
  const submitIds: string[] = [];
  const statementIds: string[] = [];
  const actor = { id: "it-actor", name: "IT Superadmin" };
  const today = chisinauTodayIso();
  let superCookie = "";
  let adminCookie = "";
  let accountantCookie = "";

  const sid = () => {
    const id = `it-${RUN}-${submitIds.length}-${randomUUID().slice(0, 8)}`;
    submitIds.push(id);
    return id;
  };

  async function invoice(key: string, idno: string, name: string, day: string, total: number) {
    const row = await prisma.purchaseInvoice.create({
      data: {
        seria: "EBT",
        number: `${stamp}${key}`,
        eFacturaStatus: EFACTURA_STATUS.ACCEPTED_BUYER,
        supplierIdno: idno,
        supplierName: name,
        issueDate: new Date(`${day}T10:00:00.000Z`),
        totalAmount: new Prisma.Decimal(total.toFixed(2)),
        totalExVat: new Prisma.Decimal((total / 1.2).toFixed(2)),
        vatAmount: new Prisma.Decimal((total - total / 1.2).toFixed(2)),
        detailsFetchedAt: new Date(),
        status: "posted",
      },
    });
    inv[key] = row.id;
  }

  beforeAll(async () => {
    resetMaibTokenCache();
    await invoice("A", S1, "IT PLATA UNU SRL", "2026-12-10", 1000);
    await invoice("B", S1, "IT PLATA UNU SRL", "2026-12-12", 500.5);
    await invoice("C", S2, "IT PLATA DOI SRL", "2026-12-14", 200);
    await invoice("D", S3, "IT PLATA TREI SRL", "2026-12-15", 300);
    // S4: we paid 1 000 by a document that is not in the system; its e-Factura 800 is unpaid by links.
    await invoice("E", S4, "IT PLATA PATRU SRL", "2026-12-16", 800);
    // S5: two e-Facturas 600 + 900 unpaid by links; an unlinked payment of 1 000 → we owe 500.
    await invoice("F", S5, "IT PLATA CINCI SRL", "2026-12-17", 600);
    await invoice("G", S5, "IT PLATA CINCI SRL", "2026-12-18", 900);
    // S6: H 5 000,03 cited by our 5 000,00 transfer (not confirmed); I 700 normal → we owe 700,03.
    await invoice("H", S6, "IT PLATA SASE SRL", "2026-12-05", 5000.03);
    await invoice("I", S6, "IT PLATA SASE SRL", "2026-12-19", 700);
    for (const [idno, iban, bic] of [
      [S1, IBAN1, "FTMDMD2X437"],
      [S2, IBAN2, null],
      [S3, IBAN3, null],
      [S4, IBAN4, null],
      [S5, IBAN5, null],
      [S6, IBAN6, "FTMDMD2X437"],
    ] as const) {
      await prisma.supplierBankAccount.create({ data: { supplierIdno: idno, iban, bankName: "IT bank", bic } });
    }
    if (shouldRun) {
      superCookie = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
      adminCookie = (await login(TEST_ADMIN.name, TEST_ADMIN.password)).cookie;
      accountantCookie = (await login(TEST_ACCOUNTANT.name, TEST_ACCOUNTANT.password)).cookie;
    }
  });

  afterAll(async () => {
    const batches = await prisma.supplierPaymentBatch.findMany({ where: { submitId: { in: submitIds } }, select: { id: true } });
    await prisma.supplierPaymentBatch.deleteMany({ where: { id: { in: batches.map((b) => b.id) } } });
    await prisma.supplierPaymentOrder.deleteMany({ where: { supplierIdno: { in: [S1, S2, S3, S4, S5, S6] } } });
    await prisma.bankStatement.deleteMany({ where: { id: { in: statementIds } } });
    await prisma.purchaseInvoice.deleteMany({ where: { supplierIdno: { in: [S1, S2, S3, S4, S5, S6] } } });
    await prisma.supplierBankAccount.deleteMany({ where: { supplierIdno: { in: [S1, S2, S3, S4, S5, S6] } } });
    await prisma.reconciliationAuditLog.deleteMany({ where: { counterpartyIdno: { in: [S1, S2, S3, S4, S5, S6] }, at: { gte: startedAt } } });
    await prisma.$disconnect();
  });

  const call = (method: string, path: string, cookie: string, body?: unknown) =>
    fetch(`${baseUrl()}${path}`, {
      method,
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  it("review: one row per supplier, server amounts, BIC from XML / IBAN table, Romanian purpose", async () => {
    const r = await buildPaymentReview([inv.A!, inv.B!, inv.C!], undefined, { config: CONFIG });
    expect(r.configured).toBe(true);
    const s1 = r.plan.rows.find((x) => x.idno === S1)!;
    const s2 = r.plan.rows.find((x) => x.idno === S2)!;
    expect(s1.amount).toBe(1500.5);
    expect(s1.bic).toBe("FTMDMD2X");
    expect(s1.bicSource).toBe("xml");
    expect(s1.purpose).toBe(`Plata pentru facturile EBT${stamp}A din 10.12.2026, EBT${stamp}B din 12.12.2026 TVA 20`);
    expect(s2.bic).toBe("VICBMD2X");
    expect(s2.bicSource).toBe("table");
    expect(r.plan.blocked).toBe(false);
  });

  let s1OrderId = "";
  let s1Instruction = "";
  const createSid = sid();

  it("create: one POST per order, 400 → failed_validation, ok → sent; browser amounts ignored", async () => {
    const bank = fakeBank();
    const result = await createSupplierPayments(
      {
        submitId: createSid,
        invoiceIds: [inv.A!, inv.B!, inv.C!],
        // A forged amount / IBAN must be ignored.
        choices: [{ idno: S1, amount: 1, iban: IBAN2, paymentType: "URGENT" } as never],
        actor,
      },
      { config: CONFIG, fetchImpl: bank.fetchImpl },
    );
    expect(result.replay).toBe(false);
    expect(result.orders).toHaveLength(2);
    expect(bank.ordinary()).toHaveLength(2);
    const o1 = result.orders.find((o) => o.idno === S1)!;
    const o2 = result.orders.find((o) => o.idno === S2)!;
    expect(o1.status).toBe("sent");
    expect(o1.instructionId).toMatch(/^2026/);
    expect(o1.amount).toBe(1500.5);
    expect(o2.status).toBe("failed_validation");
    expect(o2.error).toContain("BIC банка получателя");
    s1OrderId = o1.id;
    s1Instruction = o1.instructionId!;

    const sentBody = bank.ordinary().find((p) => p.body.includes(S1))!.body;
    expect(sentBody).toContain("<TRANSACTION_AMOUNT>1500.50</TRANSACTION_AMOUNT>");
    expect(sentBody).toContain(`<DESTINATION_ACCOUNT_NUMBER>${IBAN1}</DESTINATION_ACCOUNT_NUMBER>`);
    expect(sentBody).toContain("<PAYMENT_TYPE>URGENT</PAYMENT_TYPE>");
    expect(sentBody).toContain(`<PAYMENT_DATE>${today.replace(/-/g, "")}</PAYMENT_DATE>`);
    expect(sentBody).toContain("<SOURCE_ACCOUNT_NUMBER>MD82AG000000022515244995</SOURCE_ACCOUNT_NUMBER>");

    const stored = await prisma.supplierPaymentOrder.findUniqueOrThrow({ where: { id: o1.id }, include: { invoices: true } });
    expect(Number(stored.amount)).toBe(1500.5);
    expect(stored.invoices.map((i) => i.purchaseInvoiceId).sort()).toEqual([inv.A!, inv.B!].sort());
    expect(stored.documentNumber).toMatch(/^\d{9}$/);

    const log = await prisma.reconciliationAuditLog.findMany({ where: { counterpartyIdno: { in: [S1, S2] }, at: { gte: startedAt } } });
    expect(log.map((l) => l.action).sort()).toEqual(["supplier_payment_created", "supplier_payment_failed"]);
    expect((log.find((l) => l.action === "supplier_payment_created")!.details as Record<string, unknown>).instructionId).toBe(s1Instruction);
  });

  it("the same submitId again: nothing new, no POST", async () => {
    const bank = fakeBank();
    const again = await createSupplierPayments({ submitId: createSid, invoiceIds: [inv.A!, inv.B!, inv.C!], actor }, { config: CONFIG, fetchImpl: bank.fetchImpl });
    expect(again.replay).toBe(true);
    expect(again.orders.map((o) => o.id).sort()).toEqual((await prisma.supplierPaymentOrder.findMany({ where: { supplierIdno: { in: [S1, S2] } } })).map((o) => o.id).sort());
    expect(bank.posts).toHaveLength(0);
  });

  it("an invoice in an active order cannot go into a second one; a failed one can", async () => {
    const bank = fakeBank();
    await expect(
      createSupplierPayments({ submitId: sid(), invoiceIds: [inv.B!], actor }, { config: CONFIG, fetchImpl: bank.fetchImpl }),
    ).rejects.toMatchObject({ code: "blocked" });
    expect(bank.posts).toHaveLength(0);
    const review = await buildPaymentReview([inv.B!, inv.C!], undefined, { config: CONFIG });
    expect(review.plan.rows.find((r) => r.idno === S1)!.warnings.map((w) => w.code)).toContain("in_order");
    expect(review.plan.rows.find((r) => r.idno === S2)!.warnings.map((w) => w.code)).not.toContain("in_order");
  });

  let s3OrderId = "";

  it("504 → send_unknown: exactly one POST, never re-sent by a repeat or a refresh", async () => {
    const bank = fakeBank();
    const id = sid();
    const r = await createSupplierPayments({ submitId: id, invoiceIds: [inv.D!], actor }, { config: CONFIG, fetchImpl: bank.fetchImpl });
    expect(r.orders[0]!.status).toBe("send_unknown");
    expect(bank.ordinary()).toHaveLength(1);
    s3OrderId = r.orders[0]!.id;

    await createSupplierPayments({ submitId: id, invoiceIds: [inv.D!], actor }, { config: CONFIG, fetchImpl: bank.fetchImpl });
    await refreshSupplierPaymentStates({ ids: [s3OrderId], actor }, { config: CONFIG, fetchImpl: bank.fetchImpl });
    expect(bank.ordinary()).toHaveLength(1);
    // Still blocks its invoice until a person decides.
    await expect(
      createSupplierPayments({ submitId: sid(), invoiceIds: [inv.D!], actor }, { config: CONFIG, fetchImpl: bank.fetchImpl }),
    ).rejects.toBeInstanceOf(SupplierPaymentError);
    expect(bank.ordinary()).toHaveLength(1);
  });

  it("«Отметить отменённой» (local, no bank call) frees the invoice", async () => {
    const bank = fakeBank();
    await cancelSupplierPaymentLocally(s3OrderId, actor);
    expect((await prisma.supplierPaymentOrder.findUniqueOrThrow({ where: { id: s3OrderId } })).status).toBe("canceled");
    expect(bank.posts).toHaveLength(0);
    // A sent order cannot be cancelled locally (it is cancelled in maib business).
    await expect(cancelSupplierPaymentLocally(s1OrderId, actor)).rejects.toMatchObject({ code: "not_cancelable" });
  });

  it("states: RequiresConfirmation → waiting_signature; Succeeded → succeeded; one unknown id → asked one by one", async () => {
    // A second, unknown instruction in the same refresh makes the batch 404.
    const ghost = await prisma.supplierPaymentOrder.findUniqueOrThrow({ where: { id: s1OrderId }, include: { invoices: true } });
    const ghostBatch = await prisma.supplierPaymentBatch.create({ data: { submitId: sid() } });
    const ghostOrder = await prisma.supplierPaymentOrder.create({
      data: {
        batchId: ghostBatch.id,
        supplierIdno: S2,
        beneficiaryName: "IT PLATA DOI SRL",
        fiscalCode: S2,
        iban: IBAN2,
        bic: "VICBMD2X",
        amount: new Prisma.Decimal("1.00"),
        purpose: "test",
        paymentDate: ghost.paymentDate,
        documentNumber: `9${stamp}`.slice(0, 12),
        status: "sent",
        instructionId: `ghost-${RUN}`,
        sentAt: new Date(Date.now() - 3_600_000),
      },
    });

    let bank = fakeBank({ [s1Instruction]: "RequiresConfirmation" });
    const r1 = await refreshSupplierPaymentStates({ ids: [s1OrderId, ghostOrder.id], actor }, { config: CONFIG, fetchImpl: bank.fetchImpl });
    expect(r1.checked).toBe(2);
    expect(bank.posts.filter((p) => p.path === STATE)).toHaveLength(3); // batch (404) + 2 single
    expect(bank.ordinary()).toHaveLength(0);
    expect((await prisma.supplierPaymentOrder.findUniqueOrThrow({ where: { id: s1OrderId } })).status).toBe("waiting_signature");
    // Unknown to the bank an hour after sending → failed (the bank dropped it after its checks).
    expect((await prisma.supplierPaymentOrder.findUniqueOrThrow({ where: { id: ghostOrder.id } })).status).toBe("failed");

    bank = fakeBank({ [s1Instruction]: "Succeeded" });
    await refreshSupplierPaymentStates({ ids: [s1OrderId], actor }, { config: CONFIG, fetchImpl: bank.fetchImpl });
    const done = await prisma.supplierPaymentOrder.findUniqueOrThrow({ where: { id: s1OrderId } });
    expect(done.status).toBe("succeeded");
    expect(done.bankStatus).toBe("Succeeded");
    const statusLog = await prisma.reconciliationAuditLog.findMany({ where: { action: "supplier_payment_status", entityId: s1OrderId } });
    expect(statusLog.map((l) => (l.details as Record<string, unknown>).status)).toEqual(expect.arrayContaining(["waiting_signature", "succeeded"]));
  });

  it("the outgoing statement row links the order's invoices (confirmed) and frees them from «в платёжке»", async () => {
    const order = await prisma.supplierPaymentOrder.findUniqueOrThrow({ where: { id: s1OrderId } });
    const st = await prisma.bankStatement.create({ data: { fileName: `it-pay-${RUN}.csv`, rowCount: 1 } });
    statementIds.push(st.id);
    const tx = await prisma.bankTransaction.create({
      data: {
        statementId: st.id,
        bookingDate: order.paymentDate,
        direction: "DEBIT",
        amount: new Prisma.Decimal("1500.50"),
        counterpartyIdno: S1,
        counterpartyIban: IBAN1,
        counterpartyName: "IT PLATA UNU SRL",
        documentNumber: order.documentNumber,
        purpose: order.purpose,
        txTypeCode: "1",
        dedupeKey: `it-pay-${RUN}-${randomUUID()}`,
      },
    });
    const bank = fakeBank();
    const r = await refreshSupplierPaymentStates({ ids: [s1OrderId], actor }, { config: CONFIG, fetchImpl: bank.fetchImpl });
    expect(r.linked).toBe(1);
    expect(bank.ordinary()).toHaveLength(0);
    const linked = await prisma.supplierPaymentOrder.findUniqueOrThrow({ where: { id: s1OrderId } });
    expect(linked.linkedTransactionId).toBe(tx.id);
    const allocs = await prisma.supplierPaymentAllocation.findMany({ where: { bankTransactionId: tx.id }, orderBy: { amount: "desc" } });
    expect(allocs.map((a) => [a.purchaseInvoiceId, Number(a.amount), a.status])).toEqual([
      [inv.A!, 1000, "confirmed"],
      [inv.B!, 500.5, "confirmed"],
    ]);
    // One journal entry for the match, none of the per-invoice «Связал вручную».
    expect(await prisma.reconciliationAuditLog.count({ where: { action: "manual_allocate", counterpartyIdno: S1, at: { gte: startedAt } } })).toBe(0);
    const matchLog = await prisma.reconciliationAuditLog.findMany({ where: { action: "supplier_payment_status", entityId: s1OrderId } });
    expect(matchLog.some((l) => (l.details as Record<string, unknown>).linked === true)).toBe(true);
  });

  it("an answer that cannot be saved (id clash) → send_unknown with the id kept; the next order is still posted once", async () => {
    const posts: string[] = [];
    const fetchImpl = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith("/connect/token")) return new Response(JSON.stringify({ access_token: "t", expires_in: 3600 }), { status: 200 });
      posts.push(u);
      return new Response(`<root><INSTRUCTION_ID>${s1Instruction}</INSTRUCTION_ID></root>`, { status: 200 });
    }) as typeof fetch;
    const r = await createSupplierPayments({ submitId: sid(), invoiceIds: [inv.C!, inv.D!], actor }, { config: CONFIG, fetchImpl });
    expect(r.orders).toHaveLength(2);
    expect(posts.filter((p) => p.endsWith(ORDINARY))).toHaveLength(2);
    for (const o of r.orders) {
      expect(o.status).toBe("send_unknown");
      expect(o.error).toContain(s1Instruction);
    }
  });

  it("routes: accountant and studio admin cannot create / review / refresh; accountant reads the list", async () => {
    const body = { submitId: sid(), invoiceIds: [inv.C!] };
    for (const cookie of [accountantCookie, adminCookie]) {
      expect([401, 403]).toContain((await call("POST", "/api/admin/bookkeeping/supplier-payments", cookie, body)).status);
      expect([401, 403]).toContain((await call("POST", "/api/admin/bookkeeping/supplier-payments/review", cookie, body)).status);
      expect([401, 403]).toContain((await call("POST", "/api/admin/bookkeeping/supplier-payments/refresh", cookie, {})).status);
      expect([401, 403]).toContain((await call("POST", `/api/admin/bookkeeping/supplier-payments/${s3OrderId}/cancel`, cookie)).status);
      expect([401, 403]).toContain((await call("PUT", `/api/admin/bookkeeping/supplier-bank/${S2}`, cookie, { bic: "VICBMD2X" })).status);
    }
    expect((await call("GET", "/api/admin/bookkeeping/supplier-payments", accountantCookie)).status).toBe(200);
    expect((await call("GET", "/api/admin/bookkeeping/supplier-payments", adminCookie)).status).toBe(403);
    expect(await prisma.supplierPaymentBatch.count({ where: { submitId: body.submitId } })).toBe(0);
  });

  it("route: super admin on a server without MAIB keys → not_configured, nothing created", async () => {
    const body = { submitId: sid(), invoiceIds: [inv.C!] };
    const res = await call("POST", "/api/admin/bookkeeping/supplier-payments", superCookie, body);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe("not_configured");
    expect(await prisma.supplierPaymentBatch.count({ where: { submitId: body.submitId } })).toBe(0);
    const list = (await (await call("GET", "/api/admin/bookkeeping/supplier-payments", superCookie)).json()) as { orders: Array<{ idno: string; status: string }> };
    expect(list.orders.filter((o) => o.idno === S1).map((o) => o.status)).toEqual(["succeeded"]);
  });

  it("route: manual BIC (super admin) — validated, journaled", async () => {
    expect((await call("PUT", `/api/admin/bookkeeping/supplier-bank/${S2}`, superCookie, { bic: "XX" })).status).toBe(400);
    expect((await call("PUT", `/api/admin/bookkeeping/supplier-bank/${S2}`, superCookie, { bic: "vicbmd2x" })).status).toBe(200);
    expect((await prisma.supplierBankAccount.findUniqueOrThrow({ where: { supplierIdno: S2 } })).manualBic).toBe("VICBMD2X");
    expect(await prisma.reconciliationAuditLog.count({ where: { action: "supplier_bic_set", counterpartyIdno: S2 } })).toBe(1);
  });

  it("supplier with our advance: under «prepaid», paid by invoice in full with the warning; totals untouched", async () => {
    const st = await prisma.bankStatement.create({ data: { fileName: `it-pay-adv-${RUN}.csv`, rowCount: 1 } });
    statementIds.push(st.id);
    await prisma.bankTransaction.create({
      data: {
        statementId: st.id,
        bookingDate: new Date("2026-12-01T00:00:00.000Z"),
        direction: "DEBIT",
        amount: new Prisma.Decimal("1000.00"),
        counterpartyIdno: S4,
        counterpartyIban: IBAN4,
        counterpartyName: "IT PLATA PATRU SRL",
        documentNumber: "77",
        purpose: "Plata conform facturii pe hirtie",
        txTypeCode: "1",
        dedupeKey: `it-pay-adv-${RUN}-${randomUUID()}`,
      },
    });

    const payables = await loadPayables();
    expect(payables.suppliers.some((s) => s.idno === S4)).toBe(false);
    const pre = payables.prepaid.find((s) => s.idno === S4)!;
    expect(pre.advance).toBe(200);
    expect(pre.owed).toBe(0);
    expect(pre.invoices.map((i) => [i.id, i.toPay, i.due])).toEqual([[inv.E!, 800, false]]);
    expect(pre.bank?.iban).toBe(IBAN4);

    // «по балансу» from the browser is ignored: the amount is the invoice.
    const review = await buildPaymentReview([inv.E!], [{ idno: S4, amountMode: "balance" }], { config: CONFIG });
    const row = review.plan.rows[0]!;
    expect(row.prepaid).toBe(true);
    expect(row.amount).toBe(800);
    expect(row.amountMode).toBe("invoices");
    expect(row.warnings).toContainEqual({ code: "prepaid", blocking: false, advance: 200 });
    expect(review.plan.blocked).toBe(false);

    const bank = fakeBank();
    const created = await createSupplierPayments(
      { submitId: sid(), invoiceIds: [inv.E!], choices: [{ idno: S4, amount: 1 } as never], actor },
      { config: CONFIG, fetchImpl: bank.fetchImpl },
    );
    expect(created.orders).toHaveLength(1);
    expect(created.orders[0]).toMatchObject({ idno: S4, amount: 800, status: "sent" });
    expect(bank.ordinary()).toHaveLength(1);
    expect(bank.ordinary()[0]!.body).toContain("<TRANSACTION_AMOUNT>800.00</TRANSACTION_AMOUNT>");
    expect(bank.ordinary()[0]!.body).toContain(`<DESTINATION_ACCOUNT_NUMBER>${IBAN4}</DESTINATION_ACCOUNT_NUMBER>`);

    // In an active order now: not selectable again, a second order is refused before any POST.
    const after = await loadPayables();
    expect(after.prepaid.find((s) => s.idno === S4)!.invoices[0]!.order?.orderId).toBe(created.orders[0]!.id);
    await expect(
      createSupplierPayments({ submitId: sid(), invoiceIds: [inv.E!], actor }, { config: CONFIG, fetchImpl: bank.fetchImpl }),
    ).rejects.toMatchObject({ code: "blocked" });
    expect(bank.ordinary()).toHaveLength(1);
  });

  it("supplier in our debt: an invoice closed by an unlinked payment is listed as «covered» and paid by invoices", async () => {
    const st = await prisma.bankStatement.create({ data: { fileName: `it-pay-cov-${RUN}.csv`, rowCount: 1 } });
    statementIds.push(st.id);
    await prisma.bankTransaction.create({
      data: {
        statementId: st.id,
        bookingDate: new Date("2026-12-02T00:00:00.000Z"),
        direction: "DEBIT",
        amount: new Prisma.Decimal("1000.00"),
        counterpartyIdno: S5,
        counterpartyIban: IBAN5,
        counterpartyName: "IT PLATA CINCI SRL",
        documentNumber: "78",
        purpose: "Plata conform facturii pe hirtie",
        txTypeCode: "1",
        dedupeKey: `it-pay-cov-${RUN}-${randomUUID()}`,
      },
    });

    const payables = await loadPayables();
    const s5 = payables.suppliers.find((s) => s.idno === S5)!;
    expect(s5.owed).toBe(500);
    expect(s5.invoices.map((i) => [i.id, i.toPay, i.left, Boolean(i.coveredByAdvance), i.due])).toEqual([
      [inv.F!, 0, 600, true, false],
      [inv.G!, 500, 900, false, false],
    ]);
    expect(payables.prepaid.some((s) => s.idno === S5)).toBe(false);

    // Normal invoice alone: as before («по балансу» 500).
    const normal = (await buildPaymentReview([inv.G!], undefined, { config: CONFIG })).plan.rows[0]!;
    expect(normal.covered).toBe(false);
    expect(normal.amount).toBe(500);
    // Both: one row «по фактурам» 1 500, «по балансу» from the browser ignored, warning with the advance.
    const review = await buildPaymentReview([inv.F!, inv.G!], [{ idno: S5, amountMode: "balance" }], { config: CONFIG });
    expect(review.plan.rows).toHaveLength(1);
    const row = review.plan.rows[0]!;
    expect(row.covered).toBe(true);
    expect(row.amountMode).toBe("invoices");
    expect(row.amount).toBe(1500);
    expect(row.warnings).toContainEqual({ code: "covered", blocking: false, advance: 1000, documents: [`EBT${stamp}F`] });
    expect(review.plan.blocked).toBe(false);

    const bank = fakeBank();
    const created = await createSupplierPayments(
      { submitId: sid(), invoiceIds: [inv.F!, inv.G!], choices: [{ idno: S5, amountMode: "balance", amount: 1 } as never], actor },
      { config: CONFIG, fetchImpl: bank.fetchImpl },
    );
    expect(created.orders).toHaveLength(1);
    expect(created.orders[0]).toMatchObject({ idno: S5, amount: 1500, status: "sent" });
    expect(bank.ordinary()).toHaveLength(1);
    expect(bank.ordinary()[0]!.body).toContain("<TRANSACTION_AMOUNT>1500.00</TRANSACTION_AMOUNT>");

    const after = await loadPayables();
    const s5After = after.suppliers.find((s) => s.idno === S5)!;
    expect(s5After.invoices.every((i) => i.order?.orderId === created.orders[0]!.id)).toBe(true);
    await expect(
      createSupplierPayments({ submitId: sid(), invoiceIds: [inv.F!], actor }, { config: CONFIG, fetchImpl: bank.fetchImpl }),
    ).rejects.toMatchObject({ code: "blocked" });
    expect(bank.ordinary()).toHaveLength(1);
  });

  it("an invoice our transfer already seems to pay: blocked unless «оплатить ещё раз» names it", async () => {
    const st = await prisma.bankStatement.create({ data: { fileName: `it-pay-seems-${RUN}.csv`, rowCount: 1 } });
    statementIds.push(st.id);
    await prisma.bankTransaction.create({
      data: {
        statementId: st.id,
        bookingDate: new Date("2026-12-06T00:00:00.000Z"),
        direction: "DEBIT",
        amount: new Prisma.Decimal("5000.00"),
        counterpartyIdno: S6,
        counterpartyIban: IBAN6,
        counterpartyName: "IT PLATA SASE SRL",
        documentNumber: "330",
        purpose: `Plata p/u marfa conform e-factura Nr.EBT${stamp}H din 05-12-2026`,
        txTypeCode: "1",
        dedupeKey: `it-pay-seems-${RUN}-${randomUUID()}`,
      },
    });

    const payables = await loadPayables();
    const s6 = payables.suppliers.find((s) => s.idno === S6)!;
    expect(s6.owed).toBe(700.03);
    const h = s6.invoices.find((i) => i.id === inv.H)!;
    expect(h.seemsPaid).toMatchObject({ paymentAmount: 5000, paymentDocument: "330" });
    expect(s6.invoices.find((i) => i.id === inv.I)!.seemsPaid).toBeUndefined();

    // Review and create refuse it without the explicit choice — even when the browser skips the UI.
    const review = await buildPaymentReview([inv.H!, inv.I!], undefined, { config: CONFIG });
    expect(review.plan.blocked).toBe(true);
    expect(review.plan.rows[0]!.warnings).toContainEqual({ code: "seems_paid", blocking: true, documents: [`EBT${stamp}H`] });
    const bank = fakeBank();
    await expect(
      createSupplierPayments({ submitId: sid(), invoiceIds: [inv.H!, inv.I!], actor }, { config: CONFIG, fetchImpl: bank.fetchImpl }),
    ).rejects.toMatchObject({ code: "blocked" });
    expect(bank.ordinary()).toHaveLength(0);
    // The review route reads `payAgain` too.
    const viaRoute = await call("POST", "/api/admin/bookkeeping/supplier-payments/review", superCookie, {
      invoiceIds: [inv.H!],
      payAgain: [inv.H!],
    });
    expect(viaRoute.status).toBe(200);
    const routeRow = ((await viaRoute.json()) as { plan: { rows: Array<{ warnings: Array<{ code: string }> }> } }).plan.rows[0]!;
    expect(routeRow.warnings.map((w) => w.code)).toContain("seems_paid_again");
    expect(routeRow.warnings.map((w) => w.code)).not.toContain("seems_paid");

    // Chosen on purpose: the order goes through, with a reminder and a journal entry.
    const created = await createSupplierPayments(
      { submitId: sid(), invoiceIds: [inv.H!, inv.I!], payAgain: [inv.H!], actor },
      { config: CONFIG, fetchImpl: bank.fetchImpl },
    );
    expect(created.orders).toHaveLength(1);
    expect(created.orders[0]).toMatchObject({ idno: S6, status: "sent" });
    expect(bank.ordinary()).toHaveLength(1);
    const log = await prisma.reconciliationAuditLog.findFirst({ where: { action: "supplier_pay_again", counterpartyIdno: S6 } });
    expect(log?.details).toMatchObject({ invoices: [`EBT${stamp}H`] });
  });
});
