/**
 * «Бумажная накладная» edits against the real test database and server:
 *  - B-5: PATCH is a partial update — only the amount sent → «оплачено наличными» stays;
 *  - B-2: in a maib payment order (not cancelled) → amount / VAT and cash / card refused (409,
 *    Russian message), other fields still editable; once the order is cancelled → free again;
 *  - B-9: with a confirmed payment link → never below the paid sum, amount fixed.
 * Test data: a fresh supplier IDNO, rows created through the API; orders / links straight in the DB.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { baseUrl, login, TEST_SUPERADMIN } from "./helpers";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);
const RUN = randomUUID().slice(0, 8);
const SUPPLIER = `78${Date.now().toString().slice(-11)}`;
const NUM = Date.now().toString().slice(-6);
/** 1×1 transparent PNG, uploaded once through «…/paper/photos» (only uploaded keys are accepted). */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
let PHOTO = "";

describe.skipIf(!shouldRun)("integration: paper invoice lock + partial PATCH", () => {
  let cookie = "";
  let statementId = "";
  let txId = "";
  let batchId = "";
  const startedAt = new Date();

  const call = (method: string, path: string, body?: unknown) =>
    fetch(`${baseUrl()}${path}`, {
      method,
      headers: { Cookie: cookie, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  /** Each row on its own month: the duplicate guard (same total within 10 days) stays out of the way. */
  const create = async (suffix: string, extra: Record<string, unknown> = {}) => {
    const res = await call("POST", "/api/admin/purchase-invoices/paper", {
      supplierIdno: SUPPLIER,
      supplierName: "IT LOCK SRL",
      number: `PLK${NUM}${suffix}`,
      issueDate: `2026-${String(8 + Number(suffix)).padStart(2, "0")}-15`,
      totalAmount: 4000,
      vatMode: "20",
      photoKeys: [PHOTO],
      ...extra,
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { invoice: { id: string } }).invoice.id;
  };
  const patch = async (id: string, body: unknown) => {
    const res = await call("PATCH", `/api/admin/purchase-invoices/paper/${id}`, body);
    return { status: res.status, body: (await res.json()) as { error?: string; message?: string; invoice?: Record<string, unknown> } };
  };

  beforeAll(async () => {
    cookie = (await login(TEST_SUPERADMIN.name, TEST_SUPERADMIN.password)).cookie;
    const pre = await call("POST", "/api/admin/purchase-invoices/paper/photos", {
      idno: SUPPLIER,
      fileName: `it-${RUN}.png`,
      contentType: "image/png",
      size: PNG.byteLength,
    });
    expect(pre.status).toBe(200);
    const up = (await pre.json()) as { uploadUrl: string; fileKey: string; contentType: string };
    const put = await fetch(up.uploadUrl, { method: "PUT", body: PNG, headers: { "Content-Type": up.contentType } });
    expect(put.ok).toBe(true);
    PHOTO = up.fileKey;
    const st = await prisma.bankStatement.create({ data: { fileName: `it-paper-lock-${RUN}.csv`, rowCount: 1 } });
    statementId = st.id;
    const tx = await prisma.bankTransaction.create({
      data: {
        statementId: st.id,
        bookingDate: new Date("2026-12-21T00:00:00.000Z"),
        direction: "DEBIT",
        amount: new Prisma.Decimal("2000.00"),
        counterpartyIdno: SUPPLIER,
        counterpartyName: "IT LOCK SRL",
        documentNumber: "611",
        purpose: "Plata partiala",
        txTypeCode: "1",
        dedupeKey: `it-paper-lock-${RUN}`,
      },
    });
    txId = tx.id;
    batchId = (await prisma.supplierPaymentBatch.create({ data: { submitId: `it-lock-${RUN}` } })).id;
  });

  afterAll(async () => {
    await prisma.supplierPaymentAllocation.deleteMany({ where: { bankTransactionId: txId } });
    await prisma.supplierPaymentBatch.deleteMany({ where: { id: batchId } });
    await prisma.purchaseInvoice.deleteMany({ where: { supplierIdno: SUPPLIER } });
    if (statementId) await prisma.bankStatement.delete({ where: { id: statementId } }).catch(() => {});
    await prisma.reconciliationAuditLog.deleteMany({ where: { counterpartyIdno: SUPPLIER, at: { gte: startedAt } } });
    await prisma.$disconnect();
  });

  it("B-5: PATCH with only the amount keeps «оплачено наличными»", async () => {
    const id = await create("1", { payment: { mode: "cash", source: "till" } });
    const r = await patch(id, { totalAmount: 2500 });
    expect(r.status).toBe(200);
    expect(r.body.invoice).toMatchObject({ paymentMode: "cash", cashSource: "till", totalAmount: 2500, vatAmount: 416.67 });
    const row = await prisma.purchaseInvoice.findUniqueOrThrow({ where: { id } });
    expect(row.cashPaidAt).not.toBeNull();
    const log = await prisma.reconciliationAuditLog.findFirst({ where: { entityId: id, action: "paper_invoice_update" }, orderBy: { at: "desc" } });
    const changed = (log!.details as { changed: Record<string, unknown> }).changed;
    expect(Object.keys(changed).sort()).toEqual(["totalAmount", "vatAmount"]);
    // A note alone changes nothing else either.
    const n = await patch(id, { note: "только комментарий" });
    expect(n.body.invoice).toMatchObject({ paymentMode: "cash", totalAmount: 2500, note: "только комментарий" });
  });

  it("B-2: in a maib order → amount / VAT and cash / card refused; other fields allowed; cancelled order frees it", async () => {
    const id = await create("2");
    const order = await prisma.supplierPaymentOrder.create({
      data: {
        batchId,
        supplierIdno: SUPPLIER,
        beneficiaryName: "IT LOCK SRL",
        fiscalCode: SUPPLIER,
        iban: "MD00IT0000000000000000",
        bic: "AGRNMD2X",
        amount: new Prisma.Decimal("4000.00"),
        purpose: `Plata pentru factura PLK${NUM}2`,
        paymentDate: new Date("2026-12-26T00:00:00Z"),
        documentNumber: `9${NUM}01`.slice(0, 12),
        status: "waiting_signature",
        invoices: { create: [{ purchaseInvoiceId: id, document: `PLK${NUM}2`, amount: new Prisma.Decimal("4000.00") }] },
      },
    });
    const get = await call("GET", `/api/admin/purchase-invoices/paper/${id}`);
    expect(((await get.json()) as { invoice: { lock: unknown } }).invoice.lock).toEqual({ orderNumber: order.documentNumber, allocated: 0 });

    const amount = await patch(id, { totalAmount: 2500 });
    expect(amount.status).toBe(409);
    expect(amount.body.error).toBe("locked_amount");
    expect(amount.body.message).toMatch(/сумму и НДС менять нельзя/);
    expect((await patch(id, { vatMode: "none" })).body.error).toBe("locked_amount");
    const cash = await patch(id, { payment: { mode: "cash" } });
    expect(cash.status).toBe(409);
    expect(cash.body.error).toBe("in_order_payment_mode");
    expect((await patch(id, { payment: { mode: "card" } })).body.error).toBe("in_order_payment_mode");
    // The form sends the same money + a note: allowed.
    const same = await patch(id, { totalAmount: 4000, vatMode: "20", note: "в платёжке", payment: { mode: "unpaid" } });
    expect(same.status).toBe(200);
    expect(same.body.invoice).toMatchObject({ totalAmount: 4000, note: "в платёжке", paymentMode: "unpaid" });
    expect((await prisma.purchaseInvoice.findUniqueOrThrow({ where: { id } })).cashPaidAt).toBeNull();

    await prisma.supplierPaymentOrder.update({ where: { id: order.id }, data: { status: "canceled" } });
    const freed = await patch(id, { totalAmount: 2400 });
    expect(freed.status).toBe(200);
    expect(freed.body.invoice).toMatchObject({ totalAmount: 2400, lock: null });
  });

  it("B-9: with a confirmed link → never below the paid sum, amount fixed, no cash", async () => {
    const id = await create("3");
    await prisma.supplierPaymentAllocation.create({
      data: { bankTransactionId: txId, purchaseInvoiceId: id, amount: new Prisma.Decimal("2000.00"), status: "confirmed", confidence: 100 },
    });
    const below = await patch(id, { totalAmount: 1500 });
    expect(below.status).toBe(409);
    expect(below.body.error).toBe("below_allocated");
    expect(below.body.message).toMatch(/меньше уже подтверждённой оплаты/);
    expect((await patch(id, { totalAmount: 4500 })).body.error).toBe("locked_amount");
    expect((await patch(id, { payment: { mode: "cash" } })).body.error).toBe("linked_payment_mode");
    expect((await patch(id, { note: "частично оплачена" })).status).toBe(200);
    expect(Number((await prisma.purchaseInvoice.findUniqueOrThrow({ where: { id } })).totalAmount)).toBe(4000);
  });
});
